import { baseIndex, onSurface } from './baseIndex'
import { START_DAY, resources } from './core'
import type { Base, Faction, World } from './types'

type Supply = {
  // Estimated production losses in input units as a share of orders.
  shortage: number[]
  restricted: boolean[]
  // Resource weights for the next twelve closings.
  priority: number[]
  heldValue: number
  relief: number
}

export type RegionalPolicy = {
  day: number
  byOwner: Record<string, Supply>
  settled?: number
}

// Metals, fuel, chips, medicine and ship components.
const strategic = [1, 4, 21, 28, 34, 35, 36]
function reserve(f: Faction, b: Base, i: number) {
  return (0.1 + 0.001 * f.values.caution) * b.plant!.target[i]
}
function stock(b: Base, i: number) {
  return i < 5 ? b.stock[resources[i]] : b.plant!.stock[i]
}

// The government decides across all of its territory. Inputs
// count only when their absence would actually curtail production.
export function reviewSupply(w: World) {
  const market = w.ground
  if (!market || market.day !== w.day - 30 || w.regionalPolicy?.day === w.day)
    return
  const prior = w.regionalPolicy
  const byOwner: Record<string, Supply> = {}
  const month = (w.day - START_DAY) / 30
  for (const [owner, homes] of baseIndex(w).byOwner) {
    const f = w.factions[owner]
    if (!f || f.mergedInto) continue
    const last = prior?.byOwner[owner]
    // One staggered calendar, so annual resource planning always follows
    // a fresh quarterly assessment. New countries get a plan immediately.
    const phase = month - (Number(owner.slice(1)) || 0)
    const quarterly = !last || phase % 3 === 0
    const ordered = new Float64Array(40)
    const curtailed = new Float64Array(40)
    const exports = new Float64Array(40)
    for (const b of homes) {
      const flow = market.flows[b.id]
      if (!flow || b.status === 'abandoned') continue
      for (let i = 0; i < flow.ordered.length; i++) {
        // A seller can run short on its own inputs after accepting a higher
        // export bid. That site may not have submitted a replacement order.
        ordered[i] += Math.max(flow.ordered[i], flow.curtailed[i])
        curtailed[i] += flow.curtailed[i]
        exports[i] += flow.exports[i]
      }
    }
    // Off-cycle: reuse the decision until the first serious interruption.
    // Never mutate the previous monthly record.
    let shortage = quarterly ? Array<number>(ordered.length) : last.shortage
    let restricted = quarterly ? Array<boolean>(ordered.length) : last.restricted
    let emergency = false
    for (let i = 0; i < ordered.length; i++) {
      const loss = ordered[i] > 0 ? Math.min(1, curtailed[i] / ordered[i]) : 0
      // A serious interruption is heard immediately. Less severe cases
      // await the normal quarter, including the lifting of a restriction.
      if (quarterly || loss >= 0.5) {
        if (!quarterly && shortage === last.shortage) {
          shortage = last.shortage.slice()
          restricted = last.restricted.slice()
        }
        if (i < resources.length && loss >= 0.5 && last && loss > last.priority[i])
          emergency = true
        shortage[i] = loss
        restricted[i] =
          loss >= (f.policy === '自由貿易' ? 0.4 : 0.25) &&
          (exports[i] >= 0.1 * curtailed[i] || !!last?.restricted[i])
      }
    }
    const priority =
      !last || phase % 12 === 0
        ? resources.map((_, i) =>
            Math.max(shortage[i], f.duties?.dependency[i] ?? 0),
          )
        : emergency
          ? last.priority.map((p, i) => shortage[i] >= 0.5 ? Math.max(p, shortage[i]) : p)
          : last.priority
    // A valuation at the opening of the auction, never a second store or
    // an estimate of actual sales lost. Contracts can still draw on it.
    let heldValue = 0
    for (const b of homes) {
      if (!b.plant || b.status === 'abandoned' || !onSurface(b)) continue
      for (const i of strategic) {
        if (shortage[i] >= 0.1) continue
        heldValue += b.plant.price[i] * Math.min(stock(b, i), reserve(f, b, i))
      }
    }
    byOwner[owner] = { shortage, restricted, priority, heldValue, relief: 0 }
  }
  w.regionalPolicy = { day: w.day, byOwner }
}

// Mandatory strategic stores remain part of the supplier's physical stock.
// A minimum stock level overlaps any existing floor. Do not subtract it a
// second time, or apply it to a shipment already committed under a contract.
export function exportable(
  w: World,
  from: Base,
  to: Base,
  i: number,
  free: number,
) {
  const policy = w.regionalPolicy?.byOwner[from.ownerId]
  const p = from.plant
  if (!policy || !p || free <= 0) return free
  const foreign = from.ownerId !== to.ownerId
  if (foreign && policy.restricted[i]) return 0
  // Life support still takes precedence through the caller's free amount.
  if (
    (!foreign && policy.shortage[i] >= 0.1) ||
    !strategic.includes(i) ||
    !onSurface(from)
  )
    return free
  return Math.min(
    free,
    Math.max(0, stock(from, i) - reserve(w.factions[from.ownerId], from, i)),
  )
}

// The civil works warrant moves within the funded envelope. A shortage
// of building materials or equipment shifts orders toward the affected
// settlement, without giving it an independent appropriation.
export function worksWeight(w: World, b: Base) {
  const supply = w.regionalPolicy?.byOwner[b.ownerId]
  const flow = w.ground?.flows[b.id]
  if (!supply || !flow) return 1
  let pressure = 0
  for (const i of [22, 23, 25, 26, 27, 33]) {
    if (flow.unmet[i] > 0) pressure = Math.max(pressure, supply.shortage[i])
  }
  return 1 + 0.5 * pressure
}

// Pay domestic freight relief against accepted receipts once, after normal
// subsidy awards but before the budget closes. Prorate competing claims on
// the same unused national envelope, preserving the merchant's cash ledger.
export function settleRelief(w: World, hasFreight = true) {
  const policy = w.regionalPolicy
  if (!policy || policy.day !== w.day || policy.settled === w.day) return
  policy.settled = w.day
  if (!hasFreight) return
  const claims = new Map<Faction, { sum: number; claims: Map<Base, number> }>()
  for (const d of w.unposted ?? []) {
    if (d.seller !== d.buyer || d.from === d.to || !d.quantity || !d.freight)
      continue
    const b = w.bases[d.to]
    const f = w.factions[d.buyer]
    const pressure = policy.byOwner[d.buyer]?.shortage[d.item] ?? 0
    if (
      pressure < 0.1 ||
      b?.ownerId !== d.buyer ||
      b.status === 'abandoned' ||
      f?.budget?.stress ||
      !f?.subsidyBudget ||
      f.mergedInto
    )
      continue
    const amount = Math.min(d.freight, d.value * 0.05) * pressure
    if (!(amount > 0)) continue
    let pool = claims.get(f)
    if (!pool) {
      pool = { sum: 0, claims: new Map() }
      claims.set(f, pool)
    }
    pool.sum += amount
    pool.claims.set(b, (pool.claims.get(b) ?? 0) + amount)
  }
  for (const [f, pool] of claims) {
    const budget = f.subsidyBudget!
    const scale = Math.min(
      1,
      Math.max(0, budget.limit - budget.paid) / pool.sum,
    )
    budget.requested += pool.sum
    for (const [b, amount] of pool.claims) {
      const paid = Math.min(amount * scale, budget.limit - budget.paid)
      if (!(paid > 0)) continue
      budget.paid += paid
      const allocations = (budget.allocations ??= {})
      allocations.industry = (allocations.industry ?? 0) + paid
      b.subsidy = (b.subsidy ?? 0) + paid
      b.merchants = (b.merchants ?? 0) + paid
      policy.byOwner[f.id].relief += paid
    }
  }
}
