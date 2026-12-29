import type { Base, World } from './types'
import { clamp } from './core'

type Memory = {
  since: number
  blockade: number
  interrupted: number
  arrivals: number
  adjustment: number
  reviews: number
  campaigns: number
  secessions: number
  largestChangeAfterMove: number
}

export type AutonomyStudy = { active: boolean; sites: Record<string, Memory> }

// One review per closing, before immigration and birth counts are cleared.
// Shortages do not increase grievances a second time. Only the fraction
// remembered beyond the present month affects readiness for self-rule.
export function localMemory(study: AutonomyStudy, b: Base) {
  if (
    b.kind !== 'colony' ||
    b.unmanned ||
    !b.population ||
    b.status === 'abandoned'
  )
    return
  const since = b.settledAt ?? b.founded
  const old = study.sites[b.id]
  const current =
    old && old.since === since
      ? old
      : (study.sites[b.id] = {
          since,
          blockade: 0,
          interrupted: 0,
          arrivals: 0,
          adjustment: 0,
          reviews: 0,
          campaigns: old?.campaigns ?? 0,
          secessions: old?.secessions ?? 0,
          largestChangeAfterMove: 0,
        })
  return current
}

export function observeLocal(study: AutonomyStudy, b: Base) {
  const current = localMemory(study, b)
  if (!current) return
  current.reviews++
  const arrivals = clamp((b.demography?.incoming ?? 0) / b.population, 1)
  const births = clamp((b.demography?.births ?? 0) / b.population, 1)
  const retain = (1 - clamp(births + arrivals, 1)) * (1 - 1 / 300)
  const before = current.adjustment
  current.interrupted =
    current.interrupted * retain + (1 - clamp(b.basicCoverage ?? 1, 1)) / 300
  current.blockade = current.blockade * retain + Number(!!b.blockade) / 300
  current.arrivals = current.arrivals * retain + arrivals
  // Repeated disruption rewards local self-reliance, and links to recent
  // homes make departure less attractive. No nationality/body coefficient.
  current.adjustment =
    6 * current.interrupted + 4 * current.blockade - 5 * current.arrivals
  if (arrivals)
    current.largestChangeAfterMove = Math.max(
      current.largestChangeAfterMove,
      Math.abs(before - current.adjustment),
    )
}

export function autonomyAdjustment(w: World, b: Base) {
  const study = w.autonomyStudy
  if (!study?.active) return 0
  const site = study.sites[b.id]
  return site && site.since === (b.settledAt ?? b.founded) ? site.adjustment : 0
}
