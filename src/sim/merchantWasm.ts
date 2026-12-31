import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import { retainContract } from './contractWork'
import { merchantLoan, settleEstate } from './credit'
import { payFunds } from './equity'
import { facilityName } from './factories'
import { payLocals, remit } from './invoices'
import { flows } from './merchantOffice'
import { numericRow } from './numericRows'
import { infrastructureShare } from './procurement'
import { incomeRate } from './tax'
import type { Base, World } from './types'

const header = 47
const goods = 40
const stride = 5
const fixed = header + goods * stride

// Only cargoes in flight have an ownership row. Repay imports in due order
// and keep claims on foreign ports separate until every debtor has closed.
function describe(w: World, b: Base) {
  const owner = w.factions[b.ownerId],
    bank = owner.bank
  const loan = bank && merchantLoan(bank, b.id)
  const claims = w.external?.debts[b.id]
  claims?.sort((a, b) => a.due - b.due)
  let mature = 0
  if (claims)
    while (mature < claims.length && claims[mature].due <= w.day) mature++
  const stock = b.enterpriseStock
  let count = 0
  if (stock?.loaded || stock?.landed)
    for (let i = 0; i < goods; i++)
      if (stock.loaded?.[i] || stock.landed?.[i] || stock.paid?.[i]) count++
  const size = fixed + 8 * count + (loan?.imports?.length ?? 0) + 2 * mature
  return { b, owner, bank, loan, claims, mature, stock, count, size }
}
type Port = ReturnType<typeof describe>
function write(
  { b, loan, claims, mature, stock: s, count }: Port,
  row: Float64Array,
) {
  const p = b.plant!,
    office = b.office,
    x = b.businesses?.商社,
    l = b.labor
  const a = p.warrant,
    h = b.infrastructure
  const handling =
    h && !h.settled && !b.unmanned && b.status !== 'abandoned'
      ? a && a.owner === b.ownerId
        ? 2
        : 1
      : 0
  row.set([
    -(p.ownSales ?? 0),
    b.merchants ?? 0,
    +!!office,
    +(!!x && jobFields.state(x) !== '閉鎖'),
    jobFields.payroll(x) ?? 0,
    x?.arrears ?? 0,
    x?.reserves ?? 0,
    jobFields.workers(x) ?? 0,
    x?.losses ?? 0,
    x?.delinquent ?? 0,
    office?.posts ?? 0,
    office?.current.sales ?? 0,
    office?.current.purchases ?? 0,
    office?.current.imports ?? 0,
    l?.payroll ?? 0,
    l?.paidWorkers ?? l?.employed ?? 0,
    b.incomeRate ?? incomeRate,
    l?.incomeTax ?? 0,
    x?.cost ?? 0,
    x?.profit ?? 0,
    office?.current.spaceFee ?? 0,
    +(!!b.plots && !b.unmanned && !!b.population),
    +!!loan,
    loan?.balance ?? 0,
    loan?.merchant ?? 0,
    loan?.missed ?? 0,
    0,
    handling,
    h?.capacity ?? 0,
    h?.demand ?? 0,
    h?.price ?? 0,
    a?.works ?? 0,
    a?.civil ?? 0,
    infrastructureShare,
    h?.publicCost ?? 0,
    h?.worksPaid ?? 0,
    count,
    loan?.imports?.length ?? 0,
    mature,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ])
  let k = header,
    j = fixed
  for (let i = 0; i < goods; i++) {
    row[k++] = p.used[i]
    row[k++] = p.spoiled?.[i] ?? 0
    row[k++] = p.unpaid?.[i] ?? 0
    row[k++] = p.salePrice?.[i] || p.price[i]
    row[k++] = s?.shipped[i] ?? 0
    if (!count || !s || !(s.loaded?.[i] || s.landed?.[i] || s.paid?.[i]))
      continue
    const name = facilityName(b, i)
    row[j] = i
    row[j + 1] = s.loaded?.[i] ?? 0
    row[j + 2] = s.landed?.[i] ?? 0
    row[j + 3] = s.paid?.[i] ?? 0
    row[j + 4] = s.aboard?.[i] ?? 0
    row[j + 5] = s.transit?.[i] ?? 0
    row[j + 6] = s.transitValue?.[i] ?? 0
    row[j + 7] = +(!!name && jobFields.state(b.businesses?.[name]) === '閉鎖')
    j += 8
  }
  if (loan?.imports) for (const draw of loan.imports) row[j++] = draw.amount
  for (let i = 0; i < mature; i++) {
    row[j++] = claims![i].balance
    row[j++] = claims![i].collected ?? 0
  }
}

function post(
  { b, owner, bank, loan, claims, mature, stock: s, count }: Port,
  r: Float64Array,
) {
  const p = b.plant!
  p.ownSales = 0
  let j = fixed
  if (s) {
    for (let i = 0; i < goods; i++)
      if (s.shipped[i]) {
        s.shipped[i] = 0
        if (s.direct) s.direct[i] = 0
      }
    for (let n = 0; n < count; n++, j += 8) {
      const i = r[j]
      if (r[j + 1] || r[j + 2]) {
        ;(s.aboard ??= numericRow(goods))[i] = r[j + 4]
        ;(s.transit ??= numericRow(goods))[i] = r[j + 5]
        ;(s.transitValue ??= numericRow(goods))[i] = r[j + 6]
        if (r[j + 1]) s.loaded![i] = 0
        if (r[j + 2]) s.landed![i] = 0
        s.shipped[i] = r[header + stride * i + 4]
      }
      if (s.paid?.[i]) s.paid[i] = 0
      if (r[j + 7] >= 0) {
        const name = facilityName(b, i)!
        settleEstate(b, owner, name, b.businesses![name], r[j + 7])
      }
    }
  }
  const x = b.businesses?.商社,
    l = b.labor,
    office = b.office
  if (office) {
    const flow = (office.last = office.current)
    office.current = flows()
    flow.sales = r[11]
    if (flow.spaceFee) flow.spaceFee = 0
    if (x && r[3]) {
      jobFields.setPay(x, 'disbursed', r[39])
      x.arrears = r[5]
      x.delinquent = r[9]
      if (l && r[39] !== r[4]) {
        l.payroll = r[14]
        l.incomeTax = r[17]
        if (!r[39]) l.paidWorkers = r[15]
      }
      flow.rent = r[40]
      payLocals(b, r[40])
      x.newHire = false
      x.revenue = r[11]
      x.losses = r[8]
      x.reason = '仕入れ・輸出入の契約と決済'
      x.method = '貿易事務'
    }
  }
  if (x) {
    x.reserves = r[6]
    if (r[3] && (office || r[42] > 0)) {
      x.cost = r[18]
      x.profit = r[19]
    }
  }
  if (loan && bank && r[22]) {
    loan.merchant = r[24]
    bank.cash += r[41]
    bank.loans -= r[41]
    loan.balance = r[23]
    if (!loan.balance) loan.imports = undefined
    if (loan.imports && r[41] > 0) {
      let keep = 0
      for (const [k, draw] of loan.imports.entries()) {
        draw.amount = r[j + k]
        if (draw.amount || keep) loan.imports[keep++] = draw
      }
      loan.imports.length = keep
    }
    if (r[26]) {
      if (b.merchantCredit?.owner !== b.ownerId)
        b.merchantCredit = { owner: b.ownerId, repaid: 0 }
      b.merchantCredit.repaid += r[26]
    }
    loan.missed = r[25]
  }
  j += r[37]
  const h = b.infrastructure
  if (h && r[27]) {
    h.settled = true
    if (r[27] === 2) {
      h.publicCost = r[34]
      h.publicUnits = h.publicCost / h.price
      p.warrant!.civil = r[32]
      p.publicOrders = (p.publicOrders ?? 0) + h.publicCost
    }
    h.privateCost = r[42]
    h.privateUnits = h.privateCost / h.price
    h.coverage = r[43]
    const revenue = h.publicCost + h.privateCost
    if (revenue) {
      const retained =
        retainContract(b, '建設', r[44]) + retainContract(b, '貨物輸送', r[45])
      b.dividends = (b.dividends ?? 0) + revenue - retained
    }
  }
  for (let i = 0; i < mature; i++) {
    claims![i].balance = r[j++]
    claims![i].collected = r[j++]
  }
  if (r[20]) {
    const retained = retainContract(b, '宇宙輸送', r[20])
    b.dividends = (b.dividends ?? 0) + r[20] - retained
  }
  payLocals(b, r[1])
  b.merchants = Math.min(0, r[1])
}

export function settlePorts(
  live: ReturnType<typeof liveWorld>,
  w: World,
  sites: Base[],
  review: (b: Base) => void,
  service?: (group: Base[]) => void,
) {
  const group: Base[] = []
  const credits = new Set<string>()
  function flush() {
    if (!group.length) return
    service?.(group)
    const ports: Port[] = []
    let words = 0
    for (const b of group) {
      review(b)
      const port = describe(w, b)
      ports.push(port)
      words += port.size
    }
    const data = live.ledger(166, words, (rows) => {
      let offset = 0
      for (const port of ports) {
        write(port, rows.subarray(offset, offset + port.size))
        offset += port.size
      }
    })
    let k = 0
    for (const port of ports) {
      post(port, data.subarray(k, k + port.size))
      payFunds(w, port.b)
      remit(w, port.b)
      k += port.size
    }
    group.length = 0
    credits.clear()
  }
  for (const b of sites) {
    // A stored-ore repayment must follow earlier credits at the same bank.
    if (b.oreLots)
      for (const key in b.oreLots)
        if (b.oreLots[Number(key)].borrowed) {
          flush()
          break
        }
    // Settle a pending transfer before the recipient computes service
    // dividends. Payments to an already closed site can wait for the batch.
    if (credits.has(b.id)) flush()
    group.push(b)
    if (b.unmanned) credits.add(w.factions[b.ownerId].capitalId)
    if (b.recoveryDividends)
      for (const d of b.recoveryDividends) credits.add(d.site)
    for (const name in b.businesses) {
      const x = b.businesses[name]
      if (x.recoveryShares)
        for (const d of x.recoveryShares) credits.add(d.site)
    }
  }
  flush()
}
