import { relationKey } from './core'
import { subscribe, type Holdings } from './equity'
import { marketAccess } from './tradeAccess'
import type { World } from './types'
import type { OrbitalDepot } from './orbitalDepot'

type Investor = `state/${string}` | `fund/${string}` | `merchant/${string}`
export type OrbitRights = {
  shares: Holdings
  policy: 'open' | 'members' | 'treaty'
  escrow: Holdings
}

// A unit is one internal cash unit at par. The initial 100 units are
// title to the existing platform, not an additional cash balance.
function register(d: OrbitalDepot): OrbitRights {
  return (d.rights ??= {
    shares: { ['state/' + d.ownerId]: 100 },
    policy: 'open',
    escrow: {},
  })
}

function account(w: World, key: Investor) {
  const [kind, id] = key.split('/')
  const port = w.bases[id]
  const shop = port?.businesses?.商社
  const budget = w.factions[id]?.budget
  if (kind === 'merchant') {
    if (!shop || shop.state === '閉鎖' || port.status === 'abandoned') return
    return {
      country: port.ownerId,
      cash: shop.reserves,
      add: (n: number) => (shop.reserves += n),
    }
  }
  if (!budget) return
  if (kind === 'state')
    return {
      country: id,
      cash: budget.reserves,
      add: (n: number) => (budget.reserves += n),
    }
  const fund = budget.finance
  if (fund)
    return {
      country: id,
      cash: fund.cash,
      add: (n: number) => (fund.cash += n),
    }
}

function allowed(w: World, d: OrbitalDepot, id: string) {
  if (!w.factions[id] || !w.factions[d.governorId] || d.retired) return false
  const access = marketAccess(w, id, d.governorId)
  return access !== '全面禁輸' && access !== '経済制裁'
}
export function orbitAccess(w: World, d: OrbitalDepot, id: string) {
  if (!allowed(w, d, id)) return false
  const r = d.rights
  if (!r || r.policy === 'open' || id === d.governorId) return true
  if (r.policy === 'treaty')
    return (w.treaties?.[relationKey(id, d.governorId)]?.level ?? 0) > 0
  return Object.entries(r.shares).some(
    ([key, n]) => n > 0 && account(w, key as Investor)?.country === id,
  )
}

export function changeGovernor(
  w: World,
  d: OrbitalDepot,
  id: string,
  policy: OrbitRights['policy'],
) {
  if (!w.factions[id] || d.retired || w.orbitalDepots?.[d.builderId] !== d)
    return false
  d.governorId = id
  register(d).policy = policy
  return true
}

export function sellOrbit(
  w: World,
  d: OrbitalDepot,
  from: Investor,
  to: Investor,
  units: number,
) {
  if (
    w.orbitalDepots?.[d.builderId] !== d ||
    from === to ||
    !Number.isFinite(units) ||
    units <= 0
  )
    return false
  const buyer = account(w, to),
    seller = account(w, from)
  if (
    !buyer ||
    !seller ||
    buyer.cash < units ||
    !allowed(w, d, buyer.country) ||
    !allowed(w, d, seller.country)
  )
    return false
  const r = register(d)
  if (!(r.shares[from] >= units)) return false
  buyer.add(-units)
  seller.add(units)
  r.shares[from] -= units
  r.shares[to] = (r.shares[to] ?? 0) + units
  return true
}

// Use the same domestic/foreign fund selection as terrestrial projects.
export function syndicateOrbit(w: World, d: OrbitalDepot, wanted: number) {
  const host = w.factions[d.ownerId]
  if (
    !host?.budget ||
    d.retired ||
    w.orbitalDepots?.[d.builderId] !== d ||
    d.governorId !== d.ownerId ||
    !(wanted > 0) ||
    !Number.isFinite(wanted)
  )
    return 0
  const r = register(d),
    key = 'state/' + host.id
  let sold = 0
  const { held } = subscribe(
    w,
    host,
    Math.min(wanted, r.shares[key] ?? 0),
    undefined,
  )
  for (const id in held) {
    const n = held[id]
    if (!allowed(w, d, id)) {
      w.factions[id].budget!.finance!.cash += n
      continue
    }
    r.shares['fund/' + id] = (r.shares['fund/' + id] ?? 0) + n
    sold += n
    r.shares[key] -= n
    host.budget.reserves += n
  }
  return sold
}

// A missing or sanctioned recipient keeps a claim instead of losing its share.
export function distributeOrbit(
  w: World,
  d: OrbitalDepot,
  amount: number,
  payer?: { reserves: number },
) {
  if (
    w.orbitalDepots?.[d.builderId] !== d ||
    !Number.isFinite(amount) ||
    amount < 0
  )
    return
  if (amount > 0) {
    if (!payer || payer.reserves < amount) return
    payer.reserves -= amount
  }
  if (!d.rights) {
    w.factions[d.ownerId].budget!.reserves += amount
    return
  }
  const r = d.rights
  for (const key in r.shares) {
    const due = (r.escrow[key] ?? 0) + (amount * r.shares[key]) / 100
    const recipient = account(w, key as Investor)
    if (recipient && allowed(w, d, recipient.country)) {
      recipient.add(due)
      delete r.escrow[key]
    } else if (due > 0) r.escrow[key] = due
  }
}
