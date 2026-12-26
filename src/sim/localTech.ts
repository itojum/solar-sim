import { efficiencyGrade, matchingEfficiency } from '../data/efficiency'
import { baseline, techs } from './core'
import type { Base, Faction, TechSource } from './types'

type Levels = Faction['tech']
export type LocalKnowledge = { levels: Levels; progress: Levels }

export function localTech(b: Base, f: TechSource) {
  return b.local?.levels ?? f.tech
}
export function localFaction(b: Base, f: TechSource) {
  return b.local ? { tech: b.local.levels } : f
}

// Founding kits carry field equipment and training, not a complete industrial base.
export function equipColony(b: Base, source: Levels) {
  const levels = baseline(),
    progress = baseline()
  for (const t of techs) {
    progress[t] = 0
    const critical =
      t === 'life' ||
      t === 'energy' ||
      t === 'terraform' ||
      (b.unmanned && (t === 'automation' || t === 'mining'))
    levels[t] = critical
      ? Math.max(1, source[t] - 1)
      : t === 'weapons' || t === 'shipbuilding'
        ? 1
        : Math.min(t === 'automation' ? matchingEfficiency[2] : 2, source[t])
  }
  b.local = { levels, progress }
}

export function reviewLocal(b: Base, f: Faction) {
  if (b.kind !== 'colony' || b.status === 'abandoned') return
  if (!b.local) equipColony(b, f.tech)
  const { levels, progress } = b.local!
  if (b.blockade || b.damage >= 0.5 || !b.stock.energy || !b.stock.metal) return
  const a = b.academy
  const staff = b.unmanned
    ? 0.33
    : Math.min(
        1,
        ((a?.engineers ?? 0) + 2 * (a?.scientists ?? 0)) /
          Math.max(24, (a?.force ?? 0) * 0.13),
      )
  if (!staff) return
  const upkeep = (1 - b.damage) * (b.maintenancePaid ?? 1)
  const supplies = Math.min(
    1,
    (4 * b.stock.energy) / Math.max(0.001, b.reserves.energy),
    (4 * b.stock.metal) / Math.max(0.001, b.reserves.metal),
  )
  const training =
    (0.35 + 0.65 * staff) *
    (0.7 + 0.3 * (a?.education ?? 0)) *
    (0.6 + 0.4 * Math.min(1, (b.industry ?? 0) / 4))
  const speed =
    (training * upkeep * supplies) /
    (1 + Math.sqrt(Math.max(0, b.distance) / 900))
  for (const t of techs) {
    const gap = f.tech[t] - levels[t]
    if (gap <= 0) continue
    progress[t] +=
      (speed * (1 + 0.3 * (gap - 1))) /
      (t === 'automation' ? 3 * efficiencyGrade(levels[t]) : 4 + 4 * levels[t])
    if (progress[t] >= 1) {
      levels[t]++
      progress[t] = 0
    }
  }
}
