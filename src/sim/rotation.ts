import { START_DAY } from './core'
import { lifeReserves } from './stability'
import type { Base, Faction } from './types'

// Closings between updates of records that are shown but never read by the
// simulation. Cash, stock and payroll are still settled at every closing.
export const reviewMonths = {
  // The countries that made the goods in store.
  origins: 3,
}

// Closings between decisions that weigh a year of results or a market's
// general state. Settlements, production and work in progress stay monthly.
export const decisionMonths = 3

const months = (day: number) => Math.floor((day - START_DAY) / 30)

// Countries take turns. Serial faction IDs are never recycled, so a reload
// keeps every calendar. Returns the number of the turn, or undefined.
export function countryTurn(f: Faction, day: number, cycle = decisionMonths) {
  const at = months(day) + Number(f.id.slice(1))
  return at % cycle === 0 ? at / cycle : undefined
}

// Rival exporters share one shortage. Comparing them in different months
// would reserve it for whoever came first, so goods take turns instead.
export function goodsTurn(item: number, day: number, cycle = decisionMonths) {
  return (months(day) + item) % cycle === 0
}

// Serial base IDs are never recycled. Split ordinary reviews into cohorts of
// roughly 12, with at least two reviews a year even in very old worlds.
export function reviewCycle(count: number) {
  return Math.max(1, Math.min(6, Math.ceil(count / 12)))
}

export function onDuty(b: Base, day: number, cycle: number) {
  return (
    cycle === 1 ||
    (months(day) + Number(b.id.slice(1))) % cycle === 0
  )
}

// A new or distressed community cannot wait for the next scheduled review.
export function reviewNow(b: Base, day: number, cycle: number) {
  return onDuty(b, day, cycle) || emergencyReasons(b, day) !== 0
}

// Saved flags. A new blockade or disaster can start during another emergency.
export function emergencyReasons(b: Base, day: number) {
  return (
    (day - b.founded < 360 ? 1 : 0) |
    (b.blockade ? 2 : 0) |
    (b.damage >= 0.25 ? 4 : 0) |
    (b.kind === 'colony' && b.status !== 'stable' ? 8 : 0) |
    (lifeReserves(b) < 0.22 ? 16 : 0) |
    ((b.cycles?.oxygenCoverage ?? 1) < 0.95 ? 32 : 0)
  )
}
