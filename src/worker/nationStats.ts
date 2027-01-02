import { stats } from '../sim/economy'
import type { World } from '../sim/types'

// National totals for every country that has not merged into another.
export function nationStats(w: World) {
  const ids = Object.keys(w.factions).filter((id) => !w.factions[id].mergedInto)
  return Object.fromEntries(ids.map((id) => [id, stats(w, id)]))
}
