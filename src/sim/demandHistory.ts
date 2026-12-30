import { productionAreas } from './baseIndex'
import type { Base, World } from './types'

// Only processed goods keep their previous use through the next opening.
// Rows 0..4 are replaced by the accumulated daily meters before manufacture.
const first = 5
const size = 35
export type DemandHistory = {
  previous: Float64Array
  used: Float64Array
  next: Float64Array
}

export function historyOf(sites: readonly Base[]): DemandHistory | undefined {
  const previous = new Float64Array(size)
  const used = new Float64Array(size)
  for (const site of sites) {
    const plant = site.plant
    if (!plant) return
    for (let j = 0; j < size; j++) {
      previous[j] += plant.useTrend?.[j + first] ?? 0
      used[j] += plant.used[j + first]
    }
  }
  return { previous, used, next: new Float64Array(size) }
}

export function updateTrend(previous: number, used: number) {
  return previous + 0.32 * (Math.max(0, used) - previous)
}

// Pure calculation over a private numeric snapshot. No World, random
// generator, shared inventory, or current orders enter this operation.
export function estimateHistory({ previous, used, next }: DemandHistory) {
  for (let i = 0; i < size; i++)
    if (previous[i]) next[i] = updateTrend(previous[i], used[i])
}

type Plan = {
  day: number
  pending: [string, DemandHistory][]
  ready: Map<string, DemandHistory>
}
const plans = new WeakMap<World, Plan>()

export function planDemand(w: World, slot: number) {
  // Take a snapshot before day 1 events. Reconstruction after a mid-month
  // load is unnecessary: missing entries follow the ordinary calculation.
  if (slot === 1) {
    const pending: Plan['pending'] = []
    for (const sites of productionAreas(w)) {
      const history = historyOf(sites)
      if (history) pending.push([sites[0].id, history])
    }
    plans.set(w, { day: w.day + 29, pending, ready: new Map() })
  }
  const plan = plans.get(w)
  if (!plan || !plan.pending.length) return
  const count = Math.ceil(plan.pending.length / (30 - slot))
  for (let i = 0; i < count; i++) {
    const [id, history] = plan.pending.pop()!
    estimateHistory(history)
    plan.ready.set(id, history)
  }
}

export function demandFor(w: World, firstSite: Base) {
  const plan = plans.get(w)
  if (plan?.day === w.day) return plan.ready.get(firstSite.id)
}
