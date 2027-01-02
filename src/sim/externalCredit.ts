import * as branchFacts from './branchFacts'
import { relationKey } from './core'
import { available, fundImport, canImport } from './importFunds'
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
    desk.state === '閉鎖' ||
    desk.arrears ||
    trust < 0 ||
    (from.merchants ?? 0) < 0 ||
    (to.businesses?.商社?.arrears ?? 0) > 0 ||
    price < (from.plant?.salePrice?.[item] || from.plant?.price[item] || price)
  )
    return
  const collateral = available(from) * 0.2
  if (!(collateral > 0)) return
  const limit = Math.min(collateral, salesCredit(w, to))
  if (limit > 0) return { kind: 'credit', limit }
}

// Deferred payment the buyer's own sales can still carry, before asking
// any particular supplier. Outstanding claims are nonnegative. Stop once
// they consume the limit, keeping ledger order for all positive quotes.
export function salesCredit(w: World, to: Base) {
  const capacity = (to.office?.last?.sales ?? 0) * 0.25
  if (!(capacity > 0)) return 0
  let outstanding = 0
  const owed = w.external?.debts[to.id]
  if (owed)
    for (const d of owed) {
      outstanding += d.balance
      if (outstanding >= capacity) return 0
    }
  return capacity - outstanding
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
          creditor.businesses.商社.state !== '閉鎖'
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
          x.state !== '閉鎖' &&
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
