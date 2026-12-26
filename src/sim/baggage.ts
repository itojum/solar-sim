import type { Base, Ship } from './types'

// Emigrants take their share of the household savings on board, less what
// they pay for the voyage. Call before the passengers leave the census.
// With able, they come only from these income groups, in equal proportion.
export function boardSavings(b: Base, s: Ship, fare = 0, able?: boolean[]) {
  const groups = b.households?.groups
  if (!groups || !b.population) return
  let people = b.population
  if (able)
    people = groups.reduce((n, g, i) => n + (able[i] ? g.population : 0), 0)
  const share = people > 0 ? Math.min(1, s.passengers / people) : 0
  const purse = groups.map((g, i) => (!able || able[i] ? g.savings * share : 0))
  const total = purse.reduce((n, x) => n + x, 0)
  if (!(total > 0)) return
  for (let i = 0; i < groups.length; i++)
    groups[i].savings = Math.max(0, groups[i].savings - purse[i])
  const kept = Math.max(0, 1 - fare / total)
  s.savings = purse.map((x) => x * kept)
}
// Paid in where the passengers disembark. After a wreck the heirs at the
// port of departure inherit.
export function landSavings(b: Base, s: Ship) {
  const purse = s.savings
  delete s.savings
  if (!purse) return
  const groups = b.households?.groups
  if (!groups) {
    // The first monthly closing hands this to the residents.
    b.dividends = (b.dividends ?? 0) + purse.reduce((n, x) => n + x, 0)
    return
  }
  for (let i = 0; i < groups.length; i++) groups[i].savings += purse[i]
}
