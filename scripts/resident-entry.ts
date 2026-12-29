// Offline only. Measure exposure to the historic thresholds at each day end.
import { step } from '../src/sim/index'
import { layOutWorld } from '../src/sim/shapes'
import { upgradeResearchSave } from '../src/sim/researchSave'
import { lifeReserves } from '../src/sim/stability'
import { usableCapacity } from '../src/sim/habitat'
import type { Save } from '../src/worker/types'

import { auditLosses } from '../src/sim/shortageDeaths'

export function audit(save: Save, days: number) {
  return auditLosses(() => measure(save, days))
}
function measure(save: Save, days: number) {
  const w = save.world
  layOutWorld(w)
  upgradeResearchSave(w, save.version)
  type Exposure = { personDays: number; weightedAge: number; longest: number }
  const rows: Record<string, Record<string, Exposure>> = {}
  const runs = new Map<string, Record<string, number>>()
  for (let t = 1; t <= days; t++) {
    step(w)
    for (const b of Object.values(w.bases)) {
      if (b.unmanned || b.kind === 'station' || b.population <= 0) {
        runs.delete(b.id)
        continue
      }
      const group = (rows[b.kind] ??= {})
      let streak = runs.get(b.id)
      if (!streak) runs.set(b.id, (streak = {}))
      const mark = (name: string, condition: boolean) => {
        const age = (streak[name] = condition ? (streak[name] ?? 0) + 1 : 0)
        const e = (group[name] ??= {
          personDays: 0,
          weightedAge: 0,
          longest: 0,
        })
        if (!condition) return
        e.personDays += b.population
        e.weightedAge += b.population * age
        e.longest = Math.max(e.longest, age)
      }
      mark('total', true)
      mark('reserve', lifeReserves(b) < 0.2)
      mark('damage', b.damage >= 0.3)
      mark('maintenance', (b.maintenancePaid ?? 1) < 0.8)
      mark(
        'housing',
        usableCapacity(b, w.factions[b.ownerId]) -
          b.population -
          (b.visitors ?? 0) <
          1,
      )
      mark('unrest', b.unrest >= 65)
      mark('blockade', !!b.blockade)
      mark('oxygen', (b.cycles?.oxygenCoverage ?? 1) < 0.95)
      mark('noBirth', !b.demography?.dailyBirth)
    }
  }
  for (const group of Object.values(rows))
    for (const row of Object.values(group))
      if (row.personDays) row.weightedAge /= row.personDays
  return { days, rows }
}
