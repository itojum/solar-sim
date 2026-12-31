import * as jobFields from './workplaceColumns'
import { companyBudget } from './companyCapital'
import type { Company } from './companies'
import { relationKey } from './core'
import { subscribe, type Holdings } from './equity'
import { marketAccess } from './tradeAccess'
import type { World } from './types'
import type { OrbitalDepot } from './orbitalDepot'

type Investor =
  | `company/${string}`
  | `estate/${string}`
  | `state/${string}`
  | `fund/${string}`
  | `merchant/${string}`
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
  if (kind === 'company' || kind === 'estate') {
    const firm = w.companies?.[id]
    if (!firm) return
    if (kind === 'estate' || firm.closed !== undefined)
      return {
        country: firm.country,
        cash: 0,
        add: (n: number) => (firm.orbitEstate = (firm.orbitEstate ?? 0) + n),
      }
    return {
      country: firm.country,
      cash: companyBudget(firm),
      add: (n: number) => {
        firm.cash += n
        if (n < 0) {
          firm.invested -= n
          firm.orbitPaid = (firm.orbitPaid ?? 0) - n
        } else if (n > 0) {
          firm.received += n
          firm.orbitReceived = (firm.orbitReceived ?? 0) + n
        }
      },
    }
  }
  const port = w.bases[id]
  const shop = port?.businesses?.商社
  const budget = w.factions[id]?.budget
  if (kind === 'merchant') {
    if (!shop || jobFields.state(shop) === '閉鎖' || port.status === 'abandoned') return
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

function allowed(w: World, d: OrbitalDepot, id: string, payout = false) {
  if (!w.factions[id] || !w.factions[d.governorId] || (d.retired && !payout))
    return false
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
    ([key, n]) =>
      n > 0 &&
      !key.startsWith('estate/') &&
      account(w, key as Investor)?.country === id,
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
    to.startsWith('estate/') ||
    from.startsWith('estate/') ||
    !Number.isFinite(units) ||
    units <= 0
  )
    return false
  const buyer = account(w, to),
    seller = account(w, from)
  const price = d.project
    ? (units / 100) *
      Math.max(
        0,
        d.project.reserves -
          (d.habitat?.arrears ?? 0) +
          Math.min(
            d.project.construction,
            12 * Math.max(0, d.colony?.lastMargin ?? 0),
          ),
      )
    : units
  if (
    !(price > 0) ||
    !buyer ||
    !seller ||
    !(buyer.cash >= price) ||
    !allowed(w, d, buyer.country) ||
    !allowed(w, d, seller.country)
  )
    return false
  const r = register(d)
  if (!(r.shares[from] >= units)) return false
  buyer.add(-price)
  seller.add(price)
  r.shares[from] -= units
  r.shares[to] = (r.shares[to] ?? 0) + units
  return true
}

// Use the same domestic/foreign fund selection as terrestrial projects.
export function syndicateOrbit(w: World, d: OrbitalDepot, wanted: number) {
  const host = w.factions[d.ownerId]
  if (
    d.project ||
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
  if (d.project) {
    const project = d.project
    project.reserves += amount
    amount = Math.max(
      0,
      project.reserves -
        (d.retired ? 0 : project.target) -
        (d.habitat?.arrears ?? 0),
    )
    project.reserves -= amount
    project.payouts += amount
  }
  if (!d.rights) {
    w.factions[d.ownerId].budget!.reserves += amount
    return
  }
  const r = d.rights
  for (const key in r.shares) {
    const due = (r.escrow[key] ?? 0) + (amount * r.shares[key]) / 100
    const recipient = account(w, key as Investor)
    if (recipient && allowed(w, d, recipient.country, true)) {
      recipient.add(due)
      delete r.escrow[key]
    } else if (due > 0) r.escrow[key] = due
  }
}

export type OrbitFunding = { reserve: number; companies: Holdings }

// Validate the entire subscription before touching any account or stores.
export function subscribeProject(
  w: World,
  d: OrbitalDepot,
  bill: number,
  plan: OrbitFunding,
) {
  const capital = bill + plan.reserve
  if (!Number.isFinite(capital) || !(bill > 0) || !(plan.reserve > 0))
    return false
  const shares: Holdings = {}
  let publicUnits = 100
  for (const [id, n] of Object.entries(plan.companies)) {
    if (!Number.isInteger(n) || n <= 0 || n > publicUnits || id.includes('/'))
      return false
    shares['company/' + id] = n
    publicUnits -= n
  }
  if (publicUnits === 100) return false
  if (publicUnits) shares['state/' + d.ownerId] = publicUnits
  const payments = []
  for (const [key, n] of Object.entries(shares)) {
    const payer = account(w, key as Investor),
      cost = (capital * n) / 100
    if (!payer || !(payer.cash >= cost) || !allowed(w, d, payer.country))
      return false
    payments.push({ payer, cost })
  }
  for (const { payer, cost } of payments) payer.add(-cost)
  const host = w.factions[d.ownerId]
  host.settlementBill = (host.settlementBill ?? 0) + (bill * publicUnits) / 100
  d.rights = { shares, escrow: {}, policy: 'open' }
  d.project = {
    construction: bill,
    reserves: plan.reserve,
    target: plan.reserve,
    payouts: 0,
  }
  return true
}

export function liquidateOrbitalShares(w: World, f: Company) {
  const from = `company/${f.id}` as const
  for (const d of Object.values(w.orbitalDepots ?? {})) {
    const shares = d.rights?.shares,
      n = shares?.[from]
    if (!shares || !n) continue
    const buyers = Object.keys(shares).filter(
      (k) => k.startsWith('company/') && shares[k] > 0,
    )
    buyers.push('state/' + d.ownerId)
    if (buyers.some((k) => sellOrbit(w, d, from, k as Investor, n))) continue
    shares[from] = 0
    shares['estate/' + f.id] = n
  }
}
