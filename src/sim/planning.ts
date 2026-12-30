import { updateTrend, type DemandHistory } from './demandHistory'
import { usage } from './households'
import { clamp, resources } from './core'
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
  history?: DemandHistory,
) {
  const trend = (p.useTrend ??= Array(p.price.length).fill(0))
  if (opening) return (trend[i] = baseline)
  const previous = trend[i] || baseline
  // A blockade or a transfer may have changed district membership.
  // Reuse by exact numeric inputs, never by the lead site's ID alone.
  const j = i - 5
  const ready = history && j >= 0 && history.previous[j] !== 0 &&
    history.previous[j] === previous && history.used[j] === p.used[i]
  trend[i] = ready ? history.next[j] : updateTrend(previous, p.used[i])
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
