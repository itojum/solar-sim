import { relationKey } from './core'
import { baseIndex } from './baseIndex'
import { currentShops } from './workplaces'
import { marketAccess } from './tradeAccess'
import type { Base, Business, Faction, RecoveryShare, World } from './types'

// Pension funds and insurers hold cash for the national debt. Beyond a year
// of bond auctions they look for returns, and buy shares in local industry.
export function idleFunds(f: Faction) {
  const p = f.budget?.finance
  return p ? Math.max(0, p.cash - 0.15 * f.budget!.trend) : 0
}
// A fund buys abroad only where its country trades and is on good terms.
export function welcome(w: World, home: Faction, host: Faction) {
  const key = relationKey(home.id, host.id)
  // marketAccess already checks both directions of every foreign war.
  return (
    (w.relations[key] ?? 0) >= 20 &&
    marketAccess(w, home.id, host.id, key) !== '全面禁輸'
  )
}
// Keep three years of bond auctions liquid. Draw down idle endowment over
// twenty years, and distribute gains above the initial endowment faster.
export function pensions(f: Faction, years: number, claim = Infinity) {
  const p = f.budget?.finance
  if (!p) return 0
  const trend = f.budget!.trend
  const surplus = Math.max(0, p.cash - 0.45 * trend)
  const gains = Math.max(0, p.cash - 0.95 * trend)
  const paid = Math.min(claim, surplus, ((surplus + gains) * years) / 20)
  p.cash -= paid
  return paid
}
export const projectShare = 0.02
export type Holdings = Record<string, number>
// Shares in one project, sold first to the country's own funds and then to
// the friendly country with the most idle money. Each fund puts only a small
// part of its portfolio into a single holding in a month.
export function subscribe(
  w: World,
  f: Faction,
  wanted: number,
  holdings: Holdings | undefined,
) {
  let left = wanted,
    held = holdings
  const buy = (home: Faction) => {
    const amount = Math.min(left, projectShare * idleFunds(home))
    if (!(amount > 0)) return
    home.budget!.finance!.cash -= amount
    held ??= {}
    held[home.id] = (held[home.id] ?? 0) + amount
    left -= amount
  }
  if (!(wanted > 0)) return { paid: 0, held }
  buy(f)
  if (left > 1e-9 * wanted) {
    let best: Faction | undefined,
      most = 0
    for (const id in w.factions) {
      const other = w.factions[id]
      if (other === f || other.mergedInto) continue
      const idle = idleFunds(other)
      if (idle > most && welcome(w, other, f)) {
        most = idle
        best = other
      }
    }
    if (best) buy(best)
  }
  return { paid: wanted - left, held }
}
// Owners' own capital is measured by the working capital the firm targets.
export function outsideCapital(x: Business) {
  let held = 0
  for (const id in x.outside) held += x.outside[id]
  if (x.recoveryShares)
    for (const share of x.recoveryShares) held += share.amount
  return held
}
export function outsideShare(x: Business) {
  return fraction(x, outsideCapital(x))
}
function fraction(x: Business, held: number) {
  return held > 0 ? held / (held + 0.65 * (x.capacity ?? 0)) : 0
}

// During synchronous TS settlement each issuer's register is fixed.
// Keep its original numerator and denominator instead of queuing a copy
// of every investor. The final division still follows the register order.
type Distribution = { shares: RecoveryShare[]; outside: number; held: number }
let clearing: Map<RecoveryShare[], Distribution[]> | undefined

function materialize(due: RecoveryShare[]) {
  const rows = clearing?.get(due)
  if (!rows) return
  for (const { shares, outside, held } of rows)
    for (const { site, owner, amount } of shares)
      due.push({ site, owner, amount: (outside * amount) / held })
  clearing!.delete(due)
}

// Keep restored or unsettled receipts serializable outside this phase,
// including if a closing is interrupted before all ports have been paid.
export function withDividendClearing(run: () => void) {
  if (clearing) return run()
  const pending = new Map<RecoveryShare[], Distribution[]>()
  clearing = pending
  try {
    run()
  } finally {
    for (const due of pending.keys()) materialize(due)
    clearing = undefined
  }
}

// Reuse receipts only after the actual payout. The live list is always
// serializable and independent of both the principal and earlier payments.
type Pool = { free: RecoveryShare[] }
const spare = new WeakMap<Base, Pool>()
const issued = new WeakSet<RecoveryShare[]>()
function receipts(b: Base) {
  if (b.recoveryDividends) return b.recoveryDividends
  const due: RecoveryShare[] = []
  issued.add(due)
  return (b.recoveryDividends = due)
}

// A regional firm settles through its first city. The city and market can
// draw on the same pool, but never on each other's outstanding receipts.
export function forwardDividends(market: Base, city: Base) {
  const pending = market.recoveryDividends
  if (!pending) return
  if (!city.recoveryDividends) city.recoveryDividends = pending
  else {
    const due = city.recoveryDividends
    // Restored payments precede distributions declared in this closing.
    if (pending.length) {
      materialize(due)
      for (let j = 0; j < pending.length; j++) due.push(pending[j])
      if (!issued.has(pending)) issued.delete(due)
    }
    const groups = clearing?.get(pending)
    if (groups) {
      const prior = clearing!.get(due)
      if (prior) for (const group of groups) prior.push(group)
      else clearing!.set(due, groups)
      clearing!.delete(pending)
    }
  }
  market.recoveryDividends = undefined
  let pool = spare.get(city)
  if (!pool) spare.set(city, (pool = { free: [] }))
  spare.set(market, pool)
}

// Split a dividend between the owners and each country's funds.
export function payOwners(b: Base, x: Business, dividend: number) {
  if (!x.outside && !x.recoveryShares) {
    b.dividends = (b.dividends ?? 0) + dividend
    return
  }
  const held = outsideCapital(x)
  const outside = dividend * fraction(x, held)
  b.dividends = (b.dividends ?? 0) + dividend - outside
  if (!(outside > 0)) return
  const shares = x.recoveryShares
  if (shares && clearing) {
    const due = (b.recoveryDividends ??= [])
    const group = { shares, outside, held }
    const groups = clearing.get(due)
    if (groups) groups.push(group)
    else clearing.set(due, [group])
  } else if (shares) {
    const due = receipts(b)
    const pool = spare.get(b)?.free
    for (let j = 0; j < shares.length; j++) {
      const { site, owner, amount } = shares[j]
      const payment = (outside * amount) / held
      const entry = pool?.pop()
      if (entry) {
        entry.site = site
        entry.owner = owner
        entry.amount = payment
        due.push(entry)
      } else due.push({ site, owner, amount: payment })
    }
  }
  if (!x.outside) return
  const due = (b.fundDividends ??= {})
  for (const id in x.outside)
    due[id] = (due[id] ?? 0) + (outside * x.outside[id]) / held
}
function creditRegister(
  sites: Map<string, Base>,
  b: Base,
  due: RecoveryShare[],
  outside = 0,
  held = 0,
) {
  // Subscriptions at one site are adjacent in the register. Resolve
  // their books once, retaining the exact payment order and rounding.
  let previous: string | undefined
  let recipient: Base | undefined
  let shops: ReturnType<typeof currentShops>
  for (let i = 0; i < due.length; i++) {
    const { site, owner, amount: principal } = due[i]
    const amount = held ? (outside * principal) / held : principal
    if (previous !== site) {
      const home = sites.get(site)
      recipient = home && home.status !== 'abandoned' ? home : undefined
      shops = currentShops(recipient?.businesses)
      previous = site
    }
    if (typeof owner === 'number') {
      const group = recipient?.households?.groups[owner]
      if (group) {
        group.savings += amount
        group.capitalIncome = (group.capitalIncome ?? 0) + amount
        continue
      }
    } else {
      const firm = shops ? shops.get(owner) : recipient?.businesses?.[owner]
      if (firm && firm.state !== '閉鎖') {
        firm.reserves += amount
        continue
      }
    }
    // On dissolution the original site's residents inherit the claim.
    const estate = recipient ?? b
    estate.dividends = (estate.dividends ?? 0) + amount
  }
}

export function payFunds(w: World, b: Base) {
  if (b.recoveryDividends) {
    const due = b.recoveryDividends
    const sites = baseIndex(w).byId
    if (due.length) creditRegister(sites, b, due)
    const groups = clearing?.get(due)
    if (groups) {
      for (const { shares, outside, held } of groups)
        creditRegister(sites, b, shares, outside, held)
      clearing!.delete(due)
    }
    b.recoveryDividends = undefined
    // Restored queues are external. For our own queues, keep at most one
    // settled batch and hand it back without a second scan of its entries.
    if (issued.delete(due)) {
      const pool = spare.get(b)
      if (pool) pool.free = due
      else spare.set(b, { free: due })
    }
  }
  if (!b.fundDividends) return
  for (const id in b.fundDividends) {
    let f = w.factions[id]
    while (f?.mergedInto) f = w.factions[f.mergedInto]
    const p = f?.budget?.finance
    if (p) p.cash += b.fundDividends[id]
    else b.dividends = (b.dividends ?? 0) + b.fundDividends[id]
  }
  b.fundDividends = undefined
}
