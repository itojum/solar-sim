import { stats } from '../sim/economy'
import type { World } from '../sim/types'

// A single traversal of bases in world order, retaining per-owner sums.
// Chunks bound the transport buffer, not the number of nations or cities.
export function nationStats(w: World) {
  const ids = Object.keys(w.factions).filter((id) => !w.factions[id].mergedInto)
  return Object.fromEntries(ids.map((id) => [id, stats(w, id)]))
}
