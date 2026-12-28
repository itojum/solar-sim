import { createWorld, step } from '../src/sim/index'
import { layOutWorld } from '../src/sim/shapes'
import type { World } from '../src/sim/types'

export function trial(seed: number, mode: string) {
  const w = createWorld(seed)
  w.aidStudy = { active: mode === 'aid', countries: {}, pacts: {} }
  w.autonomyStudy = { active: mode === 'autonomy', sites: {} }
  w.returnStudy = { active: mode === 'return', byRegion: {}, warnings: {} }
  return w
}
export function restore(w: World) {
  layOutWorld(w)
  return w
}
export function advance(w: World, days: number) {
  for (let day = 0; day < days; day++) step(w)
}
export function report(w: World) {
  let offEarth = 0
  for (const b of Object.values(w.bases))
    if (b.bodyId !== 'earth') offEarth += b.population
  return {
    offEarth,
    aid: w.aidStudy?.countries,
    sites: w.autonomyStudy?.sites,
    regions: w.returnStudy?.byRegion,
  }
}
