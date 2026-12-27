import { usage } from './households'
import { START_DAY, clamp, resources } from './core'
import { miningDemand } from './mining'
import data from '../data/economy.json'
import type { Base } from './types'
import type { Plant } from './accounts'

// Month-to-month price inertia applies to the supplier's quote only. Each
// posting adds today's direct freight, even if the old freight was much higher.
export function localQuote(
  previous: number | undefined,
  quote: number,
  urgent: boolean,
) {
  if (previous == null || !(previous > 0)) return quote
  const rising = urgent && quote > previous
  const change = (quote - previous) * (rising ? 0.42 : 0.24)
  return (
    previous + clamp(change, previous * (rising ? 0.38 : 0.2), -previous * 0.16)
  )
}

// Consumption excludes deliveries to customers. Keep the moving estimate
// separate from firm orders so a cancelled contract leaves no phantom demand.
export function forecastUse(
  p: Plant,
  i: number,
  baseline: number,
  opening: boolean,
) {
  const trend = (p.useTrend ??= Array(p.price.length).fill(0))
  if (opening) return (trend[i] = baseline)
  const observed = Math.max(0, p.used[i])
  const previous = trend[i] || baseline
  trend[i] = previous + 0.32 * (observed - previous)
  // Stock-outs censor recorded consumption. Retain demand for unserved
  // households and damp temporary spikes in process and replacement orders.
  return 0.7 * baseline + 0.3 * clamp(trend[i], 2 * baseline, 0.5 * baseline)
}

export function basicDemand(b: Base, i: number, recipe: number) {
  const r = resources[i]
  const resident = b.unmanned
    ? miningDemand[r]
    : data.resources[r].demand *
      usage(b, i) *
      Math.max(0.02, (b.population + (b.visitors ?? 0) + 15 * b.growth) / 1000)
  return (
    30 * (resident + (b.industrialInputs?.[r] ?? 0)) +
    (b.maintenance?.[r] ?? 0) +
    recipe
  )
}

// The local component of a production target can stand for a quarter.
// Contract volumes, actual orders, prices and physical capacity still clear
// every month. Keep the plan on the first real site, never a pooled ledger.
export type ProductionSchedule = {
  owner: string
  members: string
  day: number
  local: number[]
  price: number[]
}

export function productionSchedule(sites: Base[], day: number) {
  const lead = sites[0]
  const members = sites.map((b) => b.id).join('|')
  let schedule = lead.productionSchedule
  const urgent = sites.some(
    (b) =>
      b.blockade ||
      b.damage >= 0.25 ||
      b.status === 'declining' ||
      b.status === 'evacuating' ||
      b.status === 'recovering' ||
      b.status === 'settling' ||
      day - b.founded < 360,
  )
  if (
    !schedule ||
    schedule.owner !== lead.ownerId ||
    schedule.members !== members ||
    day - schedule.day >= 90 ||
    urgent ||
    (day > schedule.day &&
      (Math.floor((day - START_DAY) / 30) + Number(lead.id.slice(1))) % 3 === 0)
  ) {
    schedule = lead.productionSchedule = {
      owner: lead.ownerId,
      members,
      day,
      local: [],
      price: [],
    }
  }
  return schedule
}

export function scheduledDemand(
  plan: ProductionSchedule,
  p: Plant,
  i: number,
  local: number,
) {
  const prior = plan.local[i],
    price = plan.price[i]
  if (
    prior === undefined ||
    Math.abs(local - prior) > 0.25 * prior ||
    Math.abs(p.price[i] - price) > 0.2 * price ||
    p.stock[i] < 0.25 * p.target[i] ||
    p.stock[i] > 2 * p.target[i] ||
    p.halted?.[i]
  ) {
    plan.price[i] = p.price[i]
    return (plan.local[i] = local)
  }
  return prior
}
