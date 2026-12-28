import type { Base } from './types'
import { resources } from './core'
import { minimumStock } from './regionalProduction'

// Re-tooling an existing line takes one shift-day. Quote only three closings
// of orders. Do not promise future imports or credit the same stock twice.
export const changeRate = 29 / 30
export function processReturn(
  b: Base,
  item: number,
  recipe: [number, number][],
  changing: boolean,
  grade = 1,
  resinPremium = 1,
  exposed?: number[],
  incumbent?: [number, number][],
) {
  const p = b.plant!
  const demand = Math.max(
    p.useTrend?.[item] ?? 0,
    p.target[item] - p.stock[item],
    p.made[item],
  )
  let volume = demand * (changing ? 2 + changeRate : 3)
  let cost = 0
  for (const [i, n] of recipe) {
    const r = resources[i]
    const free =
      i < 5
        ? (exposed?.[i] ??
          Math.max(0, b.stock[r] - minimumStock * b.reserves[r]))
        : p.stock[i]
    // A lost delivery cannot be replaced by a price signal. Use the last
    // run as a forecast for the two subsequent periods only.
    // Gross basic output includes consumption already committed to the
    // town. Never forecast more than the releasable batch each period.
    // The retiring line releases its own input share for the next run.
    let returned = 0
    if (incumbent)
      for (const [j, units] of incumbent)
        if (j === i) returned = units * p.made[item]
    const surplus = Math.max(0, p.made[i] - Math.max(0, p.used[i] - returned))
    const refill = i < 5 ? Math.min(free, surplus) : surplus
    volume = Math.min(volume, (free + 2 * refill) / n)
    cost += n * p.price[i] * (i === 18 ? resinPremium : 1)
  }
  return volume * (grade * p.price[item] - cost)
}
