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
  return (
    onDuty(b, day, cycle) || needsEmergencyReview(b, day)
  )
}

export function needsEmergencyReview(b: Base, day: number) {
  return (
    day - b.founded < 360 ||
    !!b.blockade ||
    b.damage >= 0.25 ||
    (b.kind === 'colony' && b.status !== 'stable') ||
    lifeReserves(b) < 0.22 ||
    (b.cycles?.oxygenCoverage ?? 1) < 0.95
  )
}
