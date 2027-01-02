import { START_DAY } from './core'
import { lifeReserves } from './stability'
import type { Base } from './types'

// Serial base IDs are never recycled. Split ordinary reviews into cohorts of
// roughly 12, with at least two reviews a year even in very old worlds.
export function reviewCycle(count: number) {
  return Math.max(1, Math.min(6, Math.ceil(count / 12)))
}

export function onDuty(b: Base, day: number, cycle: number) {
  return (
    cycle === 1 ||
    (Math.floor((day - START_DAY) / 30) + Number(b.id.slice(1))) % cycle === 0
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

// A district shares one plan. The oldest surviving serial sets its quarter,
// independent of the order in which the sites were collected.
export function reviewProduction(sites: Base[], day: number) {
  let lead = sites[0]
  if (sites.length === 1 && lead.economyTier !== 'city') return true
  for (const b of sites) {
    const reasons = b.labor?.settledDay === day ? b.labor.emergencyReasons : undefined
    if (b.criticalMonths || (reasons ?? emergencyReasons(b, day))) return true
    if (Number(b.id.slice(1)) < Number(lead.id.slice(1))) lead = b
  }
  return onDuty(lead, day, 3)
}
