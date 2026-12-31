import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { merchantLoan } from './credit'
import { purchaseInput, commitPurchase } from './shippingCreditWasm'
import { engine } from '../wasm/engine'
import type { liveWorld } from '../wasm/live'
import type { Business } from './types'
import { relationKey } from './core'
import { available, fundImport, canImport, legacyInvoice } from './importFunds'
import type { Base, Faction, World } from './types'

type Funding = 'credit' | 'procurement' | 'gift' | 'loan'
type Offer = { kind: Funding; limit: number }
type Claim = {
  from: string
  seller: string
  buyer: string
  kind: 'credit' | 'loan'
  due: number
  balance: number
  collected?: number
}
type Pair = {
  seller: string
  buyer: string
  credit: number
  loan: number
  procurement: number
  gift: number
  repaid: number
  loss: number
  publicLoss: number
}

export type ExternalCredit = {
  // A single open item serves as both payable and receivable. Key by debtor
  // port; rows for the same supplier and maturity are combined at dispatch.
  debts: Record<string, Claim[]>
  pairs: Record<string, Pair>
  bills: Record<string, number>
  committed: Record<string, number>
}

function country(w: World, id: string) {
  let f = w.factions[id]
  while (f.mergedInto) f = w.factions[f.mergedInto]
  return f
}

function room(w: World, f: Faction) {
  const b = f.budget
  if (!b || b.stress || !(b.reserves > b.spending / 4)) return 0
  // The same appropriation covers every port and every form of relief.
  return Math.max(
    0,
    Math.min(
      b.reserves - b.spending / 4,
      b.revenue / 1200 - (w.external?.committed[f.id] ?? 0),
    ),
  )
}

// Called only on a shortfall, for accepted, same-period foreign surface
// deliveries. Never pledge goods already in transit or speculative resale lots.
export function externalOffer(
  w: World,
  from: Base,
  to: Base,
  item: number,
  price: number,
): Offer | undefined {
  if (engine?.world) {
    const rows: number[] = []
    appendOffer(rows, w, from, to, item, price)
    const r = engine.world.ledger(222, rows.length, (d) => d.set(rows))
    return readOffer(r)
  }
  if (
    from.ownerId === to.ownerId ||
    (to.merchants ?? 0) < 0 ||
    !canImport(w, to)
  )
    return
  const seller = w.factions[from.ownerId],
    buyer = w.factions[to.ownerId]
  const trust = w.relations[relationKey(seller.id, buyer.id)] ?? 0
  const owed = w.external?.debts[to.id]
  if (
    item === 3 &&
    to.population > 0 &&
    to.stock.food < (to.plant?.used[item] ?? 0)
  ) {
    const own = room(w, buyer)
    if (own > 0) return { kind: 'procurement', limit: own }
    const aid = trust >= 20 ? room(w, seller) : 0
    if (aid > 0) {
      if (trust >= 50 && to.stock.food < 0.25 * to.plant!.used[item])
        return { kind: 'gift', limit: aid }
      if (!owed?.some((d) => d.kind === 'loan'))
        return { kind: 'loan', limit: aid }
    }
  }
  const desk = from.businesses?.商社
  if (
    !desk ||
    jobFields.state(desk) === '閉鎖' ||
    desk.arrears ||
    trust < 0 ||
    (from.merchants ?? 0) < 0 ||
    (to.businesses?.商社?.arrears ?? 0) > 0 ||
    price < (from.plant?.salePrice?.[item] || from.plant?.price[item] || price)
  )
    return
  // Outstanding claims are nonnegative. Stop once they consume the
  // sales limit, keeping ledger order for all positive quotes.
  const capacity = (to.office?.last?.sales ?? 0) * 0.25
  if (!(capacity > 0)) return
  const collateral = available(from) * 0.2
  if (!(collateral > 0)) return
  let outstanding = 0
  if (owed)
    for (const d of owed) {
      outstanding += d.balance
      if (outstanding >= capacity) return
    }
  const limit = Math.min(collateral, capacity - outstanding)
  if (limit > 0) return { kind: 'credit', limit }
}

// Commit only after the buyer's ordinary cash and bank tranche succeeds.
// All supplemental cash passes straight through bookSale, including duties.
export function financeDelivery(
  w: World,
  from: Base,
  to: Base,
  bill: number,
  cash: number,
  offer: Offer,
) {
  if (engine?.world)
    return postDelivery(engine.world, w, from, to, bill, cash, offer)
  const amount = bill - cash
  const kind = offer.kind
  const payer = w.factions[kind === 'procurement' ? to.ownerId : from.ownerId]
  if (
    !(amount > 0) ||
    amount > offer.limit + Number.EPSILON * bill * 2 ||
    amount >
      (kind === 'credit' ? available(from) : room(w, payer)) +
        Number.EPSILON * bill * 2 ||
    !fundImport(w, to, cash)
  )
    return false
  const ledger: ExternalCredit = (w.external ??= {
    debts: {},
    pairs: {},
    bills: {},
    committed: {},
  })
  const seller = from.ownerId,
    buyer = to.ownerId
  const pair = (ledger.pairs[seller + '|' + buyer] ??= {
    seller,
    buyer,
    credit: 0,
    procurement: 0,
    gift: 0,
    loan: 0,
    repaid: 0,
    loss: 0,
    publicLoss: 0,
  })
  pair[kind] += amount
  if (kind === 'credit') from.businesses!.商社.reserves -= amount
  else {
    payer.budget!.reserves -= amount
    ledger.committed[payer.id] = (ledger.committed[payer.id] ?? 0) + amount
    if (kind !== 'loan')
      ledger.bills[payer.id] = (ledger.bills[payer.id] ?? 0) + amount
  }
  if (kind === 'credit' || kind === 'loan') {
    const due = w.day + (kind === 'credit' ? 90 : 180)
    const rows = (ledger.debts[to.id] ??= [])
    const entry = rows.find(
      (d) =>
        d.from === from.id &&
        d.due === due &&
        d.kind === kind &&
        d.seller === seller &&
        d.buyer === buyer,
    )
    if (entry) entry.balance += amount
    else rows.push({ from: from.id, seller, buyer, kind, due, balance: amount })
  }
  to.merchants = (to.merchants ?? 0) + amount
  return true
}

// Pay wages and the secured bank first, then mature cross-border claims
// before dividend distribution. Collect here; credit sellers in a separate
// pass so that port iteration order cannot create same-day chains of payment.
export function collectExternal(w: World, b: Base) {
  const rows = w.external?.debts[b.id]
  if (!rows) return
  rows.sort((a, b) => a.due - b.due)
  for (const d of rows) {
    if (d.due > w.day) break
    const cash = Math.min(Math.max(0, b.merchants ?? 0), d.balance)
    const own = Math.min(available(b), d.balance - cash)
    if (own) b.businesses!.商社.reserves -= own
    if (cash) b.merchants! -= cash
    const paid = cash + own
    d.collected = (d.collected ?? 0) + paid
    d.balance = Math.max(0, d.balance - paid)
  }
}

export function closeExternal(w: World) {
  const ledger = w.external
  if (!ledger) return
  if (engine?.world) return settleCreditors(engine.world, w, ledger)
  for (const id in ledger.debts) {
    const port = w.bases[id]
    const rows = ledger.debts[id]
    let keep = 0
    for (const d of rows) {
      const paid = d.collected
      if (paid) {
        const creditor = w.bases[d.from]
        if (d.kind === 'loan') country(w, d.seller).budget!.reserves += paid
        else if (
          creditor?.businesses?.商社 &&
          creditor.status !== 'abandoned' &&
          creditor.ownerId === country(w, d.seller).id &&
          jobFields.state(creditor.businesses.商社) !== '閉鎖'
        )
          creditor.businesses.商社.reserves += paid
        else {
          const capital = w.bases[country(w, d.seller).capitalId]
          capital.dividends = (capital.dividends ?? 0) + paid
        }
        ledger.pairs[d.seller + '|' + d.buyer].repaid += paid
        d.collected = undefined
      }
      if (!d.balance) continue
      if (port && port.status !== 'abandoned' && w.day < d.due + 270) {
        rows[keep++] = d
        continue
      }
      const pair = ledger.pairs[d.seller + '|' + d.buyer]
      if (d.kind === 'loan') pair.publicLoss += d.balance
      else {
        pair.loss += d.balance
        // Already funded at delivery; write down the asset, never pay twice.
        const x = w.bases[d.from]?.businesses?.商社
        if (
          x &&
          jobFields.state(x) !== '閉鎖' &&
          w.bases[d.from].ownerId === country(w, d.seller).id
        ) {
          branchFacts.setCost(x, (branchFacts.cost(x) ?? 0) + d.balance)
          if (branchFacts.profit(x) >= 0 && branchFacts.profit(x) < d.balance)
            branchFacts.setLosses(x, branchFacts.losses(x) + 1)
          branchFacts.setProfit(x, branchFacts.profit(x) - d.balance)
        }
      }
    }
    rows.length = keep
    if (!keep) delete ledger.debts[id]
  }
}

// Suppliers, successor treasuries and local households can receive several
// payments. Send a single opening balance per account and post it once.
function settleCreditors(
  live: ReturnType<typeof liveWorld>,
  w: World,
  ledger: ExternalCredit,
) {
  const index = new Map<object, number>()
  const accounts: number[] = []
  const write: ((r: Float64Array, k: number) => void)[] = []
  function account(
    key: object,
    cash: number,
    receive: (value: number) => void,
    firm?: Business,
  ) {
    const prior = index.get(key)
    if (prior !== undefined) return prior
    const id = index.size
    index.set(key, id)
    accounts.push(
      cash,
      branchFacts.cost(firm) ?? 0,
      branchFacts.profit(firm) ?? 0,
      branchFacts.losses(firm) ?? 0,
      0,
    )
    write.push((r, k) => {
      if (r[k] !== cash) receive(r[k])
      if (firm && r[k + 4]) {
        branchFacts.setCost(firm, r[k + 1])
        branchFacts.setProfit(firm, r[k + 2])
        branchFacts.setLosses(firm, r[k + 3])
      }
    })
    return id
  }
  const totals = new Map<Pair, number>()
  const pairs: number[] = [],
    claims: number[] = []
  for (const id in ledger.debts) {
    const port = w.bases[id]
    for (const d of ledger.debts[id]) {
      const pair = ledger.pairs[d.seller + '|' + d.buyer]
      if (!totals.has(pair)) {
        totals.set(pair, totals.size)
        pairs.push(pair.repaid, pair.publicLoss, pair.loss)
      }
      let payee = -1,
        firm = -1
      if (
        d.collected ||
        (d.kind === 'credit' &&
          d.balance &&
          (!port || port.status === 'abandoned' || w.day >= d.due + 270))
      ) {
        const f = country(w, d.seller)
        if (d.kind === 'loan') {
          const budget = f.budget!
          payee = account(budget, budget.reserves, (v) => (budget.reserves = v))
        } else {
          const from = w.bases[d.from],
            x = from?.businesses?.商社
          if (x && jobFields.state(x) !== '閉鎖' && from.ownerId === f.id) {
            firm = account(x, x.reserves, (v) => (x.reserves = v), x)
            if (from.status !== 'abandoned') payee = firm
          }
          if (payee < 0 && d.collected) {
            const b = w.bases[f.capitalId]
            payee = account(b, b.dividends ?? 0, (v) => (b.dividends = v))
          }
        }
      }
      claims.push(
        totals.get(pair)!,
        payee,
        firm,
        +(d.kind === 'loan'),
        +(!!port && port.status !== 'abandoned'),
        d.due,
        d.balance,
        d.collected ?? 0,
        0,
      )
    }
  }
  const start = 3 + accounts.length + pairs.length
  const rows = live.ledger(167, start + claims.length, (r) => {
    r.set([w.day, index.size, totals.size])
    r.set(accounts, 3)
    r.set(pairs, 3 + accounts.length)
    r.set(claims, start)
  })
  for (const [i, apply] of write.entries()) apply(rows, 3 + 5 * i)
  for (const [pair, i] of totals) {
    const k = 3 + accounts.length + 3 * i
    pair.repaid = rows[k]
    pair.publicLoss = rows[k + 1]
    pair.loss = rows[k + 2]
  }
  let j = start
  for (const id in ledger.debts) {
    const book = ledger.debts[id]
    let keep = 0
    for (const d of book) {
      if (d.collected) d.collected = undefined
      if (rows[j + 8]) book[keep++] = d
      j += 9
    }
    book.length = keep
    if (!keep) delete ledger.debts[id]
  }
}

const kinds = ['credit', 'procurement', 'gift', 'loan'] as const
function appendTreasury(data: number[], w: World, f: Faction) {
  const budget = f.budget
  data.push(
    budget?.reserves ?? 0,
    budget?.spending ?? 0,
    budget?.revenue ?? 0,
    w.external?.committed[f.id] ?? 0,
    +(!budget || !!budget.stress),
    w.external?.bills[f.id] ?? 0,
  )
}
function appendTerms(
  data: number[],
  w: World,
  from: Base,
  to: Base,
  item: number,
  price: number,
  ready: boolean,
) {
  const seller = w.factions[from.ownerId],
    buyer = w.factions[to.ownerId],
    x = from.businesses?.商社
  appendTreasury(data, w, seller)
  appendTreasury(data, w, buyer)
  data.push(
    +(seller === buyer),
    w.relations[relationKey(seller.id, buyer.id)] ?? 0,
    item,
    to.population,
    to.stock.food,
    to.plant?.used[item] ?? 0,
    from.merchants ?? 0,
    x?.reserves ?? 0,
    jobFields.payroll(x) ?? 0,
    x?.arrears ?? 0,
    +(!x || jobFields.state(x) === '閉鎖'),
    price,
    from.plant?.salePrice?.[item] || from.plant?.price[item] || price,
    to.office?.last?.sales ?? 0,
    to.merchants ?? 0,
    to.businesses?.商社?.arrears ?? 0,
    +ready,
    0,
    0,
  )
}
export function readOffer(data: Float64Array, start = 0): Offer | undefined {
  const kind = data[start + 29]
  return kind ? { kind: kinds[kind - 1], limit: data[start + 30] } : undefined
}
export function appendOffer(
  data: number[],
  w: World,
  from: Base,
  to: Base,
  item: number,
  price: number,
  index?: number,
) {
  const debts = w.external?.debts[to.id]
  if (index !== undefined) data.push(index, debts?.length ?? 0)
  appendTerms(data, w, from, to, item, price, index !== undefined || canImport(w, to))
  if (debts)
    for (const d of debts) data.push(d.due, d.balance, +(d.kind === 'loan'), 0)
}
function postDelivery(
  live: ReturnType<typeof liveWorld>,
  w: World,
  from: Base,
  to: Base,
  bill: number,
  cash: number,
  offer: Offer,
) {
  const seller = from.ownerId,
    buyer = to.ownerId,
    f = w.factions[buyer],
    old = f.bank && merchantLoan(f.bank, to.id),
    kind = offer.kind
  const key = seller + '|' + buyer
  const rows = purchaseInput(
    f,
    to,
    old,
    0,
    cash,
    w.day,
    w.day,
    legacyInvoice(w, to),
    w.external?.debts[to.id],
    (d) =>
      d.from === from.id &&
      d.kind === kind &&
      d.seller === seller &&
      d.buyer === buyer,
  )
  const k = rows.length
  appendTerms(rows, w, from, to, 0, 0, true)
  rows[k + 29] = kinds.indexOf(kind) + 1
  rows[k + 30] = offer.limit
  rows.push(bill, w.external?.pairs[key]?.[kind] ?? 0, 0, 0, -1)
  const r = live.ledger(223, rows.length, (d) => d.set(rows))
  if (!commitPurchase(f, to, old, r)) return false
  const ledger: ExternalCredit = (w.external ??= {
    debts: {},
    pairs: {},
    bills: {},
    committed: {},
  })
  const pair = (ledger.pairs[key] ??= {
    seller,
    buyer,
    credit: 0,
    procurement: 0,
    gift: 0,
    loan: 0,
    repaid: 0,
    loss: 0,
    publicLoss: 0,
  })
  pair[kind] = r[k + 32]
  if (kind === 'credit') from.businesses!.商社.reserves = r[k + 19]
  else {
    const payer = kind === 'procurement' ? buyer : seller,
      at = kind === 'procurement' ? k + 6 : k
    w.factions[payer].budget!.reserves = r[at]
    ledger.committed[payer] = r[at + 3]
    if (kind !== 'loan') ledger.bills[payer] = r[at + 5]
  }
  if (kind === 'credit' || kind === 'loan') {
    const book = (ledger.debts[to.id] ??= []),
      i = r[k + 35],
      due = r[k + 33],
      balance = r[k + 34]
    if (i < 0) book.push({ from: from.id, seller, buyer, kind, due, balance })
    else book[i].balance = balance
  }
  return true
}
