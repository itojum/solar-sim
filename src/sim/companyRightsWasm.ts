import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import type { Base, Business, World } from './types'
import type { Company, BranchRight } from './companies'
import { allowed, note } from './companies'
import type { Bank } from './credit'
import type { Lot, Workshop } from './plots'
import { newLot } from './plotRecords'
import { numericRow } from './numericRows'
import { founder } from './entry'
import { valuesOf } from './companyValues'
import { registerIdentity } from './companyNames'

type Live = ReturnType<typeof liveWorld>
export const lotWidth = 12
export function writeLot(d: Float64Array, k: number, l: Lot, owner: number) {
  d[k] = owner
  d[k + 1] = l.units
  d[k + 2] = l.weight ?? NaN
  d[k + 3] = Number(!!l.stopped)
  d[k + 4] = Number(!!l.operating)
  d[k + 5] = l.equipment?.lines ?? 0
  d[k + 6] = l.equipment?.value ?? 0
  d[k + 7] = l.employer?.reserves ?? NaN
  d[k + 8] = l.result
  d[k + 9] = l.employer?.arrears ?? NaN
  d[k + 10] = 0
  d[k + 11] = 0
}
export function blankLot(d: Float64Array, k: number) {
  d.fill(0, k, k + lotWidth)
  d[k] = -3
  d[k + 2] = d[k + 7] = d[k + 9] = NaN
}
function lots(d: Float64Array, k: number, p: Workshop, owner: string) {
  for (const l of p.lots) {
    writeLot(d, k, l, !l.owner ? -1 : l.owner === owner ? 0 : -2)
    k += lotWidth
  }
  blankLot(d, k)
}
export function postLot(l: Lot, d: Float64Array, k: number) {
  l.units = d[k + 1]
  if (!Number.isNaN(d[k + 2])) l.weight = d[k + 2]
  else if (l.weight !== undefined) l.weight = undefined
  if (l.employer) l.employer.reserves = d[k + 7]
}
function applyLots(d: Float64Array, k: number, p: Workshop, owner: string) {
  const count = p.lots.length
  for (let i = count; i >= 0; i--) {
    const at = k + i * lotWidth
    if (d[at] === -3) {
      if (i < count) p.lots.splice(i, 1)
      continue
    }
    if (i === count) p.lots.push(newLot(d[at] === -1 ? '' : owner, 0))
    postLot(p.lots[i], d, at)
  }
}
function funds(d: Float64Array, k: number, x?: Business) {
  d[k] = x?.reserves ?? 0
  d[k + 1] = x?.capacity ?? 0
  d[k + 2] = jobFields.payroll(x) ?? 0
  d[k + 3] = x?.customerFunds ?? 0
  d[k + 4] = x?.merchantDue ?? 0
  d[k + 5] = x?.advanced ?? 0
  d[k + 6] = x?.float ?? 0
  d[k + 7] = Number(
    !!(x?.arrears || x?.wageClaim || x?.subsidy || jobFields.state(x) === '閉鎖'),
  )
}

export function purchase(
  live: Live,
  w: World,
  b: Base,
  name: string,
  units: number,
  firm?: Company,
) {
  const p = b.plots?.[name],
    x = b.businesses?.[name]
  if (!p || !x || p.last !== w.day || p.pledged || !Number.isSafeInteger(units))
    return
  if (!firm && (!founder(p) || !w.factions[b.ownerId]?.budget)) return
  const f: Company = firm ?? {
    id: 'co' + (w.nextCompany ?? 0),
    country: b.ownerId,
    home: b.id,
    specialty: name,
    cash: 0,
    capital: 0,
    invested: 0,
    received: 0,
    fees: 0,
    purchases: 0,
    branches: [],
    history: [],
    founded: w.day,
  }
  const r = f.branches.find((t) => t.base === b.id && t.name === name)
  const d = live.ledger(178, 32 + (p.lots.length + 1) * lotWidth, (rows) => {
    rows.set([
      Number(!firm),
      units,
      p.book,
      p.streak,
      Number(!f.closed && allowed(w, f, b)),
      x.profit,
      p.sharedBridge ?? 0,
      p.item,
      f.cash,
      f.invested,
      f.purchases,
      r?.cost ?? 0,
      p.installed ?? 1,
      p.active,
      0,
      0,
    ])
    funds(rows, 16, x)
    funds(rows, 24, p.lots[0]?.employer)
    lots(rows, 32, p, f.id)
  })
  if (!d[15]) return
  f.cash = d[8]
  f.invested = d[9]
  f.purchases = d[10]
  x.reserves = d[16]
  p.active = d[13]
  applyLots(d, 32, p, f.id)
  if (r) r.cost = d[11]
  else f.branches.push({ base: b.id, name, cost: d[11], losses: 0 })
  if (!firm) {
    f.capital = d[14]
    valuesOf(w.seed, f)
    registerIdentity(w, f)
  }
  note(w, f, b, name + 'の' + units + '区画を取得')
  if (!firm) {
    p.track = undefined
    ;(w.companies ??= {})[f.id] = f
    w.nextCompany = (w.nextCompany ?? 0) + 1
  }
  return f
}
export function takeStake(
  live: Live,
  w: World,
  f: Company,
  target: Company,
  price: number,
) {
  const b = w.bases[target.home]
  if (
    !b ||
    f === target ||
    target.closed ||
    target.stake ||
    f.stake?.holder === target.id ||
    !allowed(w, f, b) ||
    f.closed ||
    f.overdue ||
    f.defaulted ||
    !f.branches.length ||
    f.branches.some((r) => r.losses)
  )
    return false
  const d = live.ledger(180, 9, (rows) =>
    rows.set([
      f.cash,
      f.capital,
      f.debt ?? 0,
      price,
      f.invested,
      f.minorities ?? 0,
      target.cash,
      0,
      0,
    ]),
  )
  if (!d[8]) return false
  f.cash = d[0]
  f.invested = d[4]
  f.minorities = d[5]
  target.cash = d[6]
  target.stake = { holder: f.id, paid: d[3], dividends: 0 }
  note(
    w,
    f,
    b,
    (target.identity?.name ?? target.specialty + '社') + 'に少数出資',
  )
  return true
}

function claim(
  w: World,
  r: BranchRight,
  id: string,
  lender: string | undefined,
  kind: 'operator' | 'branch',
) {
  if (!lender) return
  let f = w.factions[lender]
  while (f.mergedInto && !f.bank?.book.length) f = w.factions[f.mergedInto]
  const bank = f.bank!
  const loan = bank.book.find(
    (t) =>
      t[kind]?.owner === id &&
      !t[kind]!.closed &&
      t.base === r.base &&
      t[kind]!.activity === r.name,
  )
  if (loan) return { bank, loan, kind }
}
type Claim = {
  bank: Bank
  loan: Bank['book'][number]
  kind: 'operator' | 'branch'
}
function putLoan(d: Float64Array, k: number, c?: Claim) {
  d[k] = c?.bank.cash ?? 0
  d[k + 1] = c?.bank.loans ?? 0
  d[k + 2] = c?.loan.balance ?? NaN
}
function postLoan(d: Float64Array, k: number, c?: Claim) {
  if (!c) return
  c.bank.cash = d[k]
  c.bank.loans = d[k + 1]
  c.loan.balance = d[k + 2]
  c.loan[c.kind]!.closed = true
}
export function releaseMissingBranch(
  live: Live,
  w: World,
  f: Company,
  r: BranchRight,
) {
  const c = claim(w, r, f.id, r.finance?.lender, 'branch')
  const d = live.ledger(179, 46, (rows) => {
    rows.fill(0)
    rows[1] = r.working ?? 0
    rows[2] = r.finance?.held ?? 0
    putLoan(rows, 17, c)
  })
  postLoan(d, 17, c)
  return d[3]
}
export function leavePlot(
  live: Live,
  w: World,
  f: Company,
  index: number,
  b: Base,
  p: Workshop,
  l: Lot,
  proceeds: number,
) {
  const r = f.branches[index],
    x = b.businesses?.[r.name],
    a = p.accounts?.[f.id],
    stock = b.enterpriseStock,
    i = p.item
  const operator = claim(w, r, l.owner, l.operating?.lender, 'operator'),
    branch = claim(w, r, f.id, r.finance?.lender, 'branch')
  const e = l.employer,
    heir = p.item >= -1 ? p.lots.find((t) => !t.owner)?.employer : undefined
  const d = live.ledger(179, 46 + (p.lots.length + 1) * lotWidth, (rows) => {
    rows.set([
      proceeds,
      r.working ?? 0,
      r.finance?.held ?? 0,
      f.cash,
      f.received,
      p.sharedBridge ?? 0,
    ])
    funds(rows, 6, x)
    putLoan(rows, 14, operator)
    putLoan(rows, 17, branch)
    rows.set(
      [
        Number(!!operator && operator.bank === branch?.bank),
        jobFields.workers(e) ?? 0,
        e?.payroll ?? 0,
        e?.arrears ?? 0,
        e?.delinquent ?? 0,
        jobFields.workers(heir) ?? 0,
        heir?.payroll ?? 0,
        heir?.arrears ?? 0,
        heir?.delinquent ?? 0,
        Number(!x || !!e?.arrears || !!e?.wageClaim),
        p.installed ?? 1,
        0,
      ],
      20,
    )
    rows.set(
      [
        stock?.quantity[i] ?? 0,
        stock?.value[i] ?? 0,
        stock?.aboard?.[i] ?? 0,
        stock?.transit?.[i] ?? 0,
        stock?.transitValue?.[i] ?? 0,
        stock?.landed?.[i] ?? 0,
        stock?.paid?.[i] ?? 0,
        a?.stock ?? 0,
        a?.value ?? 0,
        a?.afloat ?? 0,
        a?.transit ?? 0,
        a?.arrived ?? 0,
        a?.cost ?? 0,
        a?.accepted ?? 0,
      ],
      32,
    )
    lots(rows, 46, p, f.id)
  })
  f.cash = d[3]
  f.received = d[4]
  if (x) x.reserves = d[6]
  postLoan(d, 14, operator)
  postLoan(d, 17, branch)
  if (e && heir) {
    jobFields.setWorkers(heir, d[25])
    heir.payroll = d[26]
    heir.arrears = d[27]
    if (e.arrears) heir.delinquent = d[28]
  }
  if (i >= 0 && a && stock) {
    stock.quantity[i] = d[32]
    stock.value[i] = d[33]
    if (a.afloat > 0 || a.arrived > 0) {
      ;(stock.aboard ??= numericRow(40))[i] = d[34]
      ;(stock.transit ??= numericRow(40))[i] = d[35]
      ;(stock.transitValue ??= numericRow(40))[i] = d[36]
    }
    if (a.arrived > 0) {
      ;(stock.landed ??= numericRow(40))[i] = d[37]
      ;(stock.paid ??= numericRow(40))[i] = d[38]
    }
    delete p.accounts![f.id]
    if (p.lots.length === 2) p.accounts = undefined
  }
  p.active = d[31]
  applyLots(d, 46, p, f.id)
  f.branches.splice(index, 1)
  note(w, f, b, r.name + 'から撤退し組合へ返還')
}
