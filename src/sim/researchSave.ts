import { techs } from './core'
import { paths, stepsPerTier } from '../data/technology'
import type { World } from './types'
import { initializeAcademy } from './labs'
import { initializeMethods } from './methods'
import { migrateDocks } from './depot'
import { initKnowledge } from './technology'
export function upgradeResearchSave(w: World, version: 1 | 2 | 3 = 1) {
  if (version === 3 && w.researchSteps === stepsPerTier) return
  const oldSteps = version === 2 ? 4 : (w.researchSteps ?? 6)
  w.researchSteps = stepsPerTier
  for (const f of Object.values(w.factions)) {
    if (f.knowledge) {
      if (oldSteps !== stepsPerTier) {
        const k = f.knowledge
        for (const t of techs) {
          const done = k.count[t] - 1
          const levels = Math.floor(done / oldSteps),
            within = done % oldSteps
          k.count[t] = 1 + levels * stepsPerTier + within
          // Retain work on a pending design while new prerequisites are studied.
          if (t === f.project && within === oldSteps - 1) {
            const design = paths[t][(levels + 1) * stepsPerTier]
            k.partial[design.id] = Math.max(
              f.research,
              k.partial[design.id] ?? 0,
            )
            f.research = 0
          }
        }
        k.aid = undefined
      }
      continue
    }
    const k = initKnowledge(f)
    if (f.project && f.tech[f.project] < 5) {
      const parts = Math.min(3, Math.floor(f.research * 4))
      k.count[f.project] += parts
      f.research = f.research * 4 - parts
    }
  }
  if (version === 3) return
  for (const b of Object.values(w.bases)) {
    initializeAcademy(b)
    initializeMethods(b, w.factions[b.ownerId])
  }
  migrateDocks(w)
}
