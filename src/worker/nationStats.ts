import { engine } from '../wasm/engine'
import { techs } from '../sim/core'
import { availability, stats } from '../sim/economy'
import { localTech } from '../sim/localTech'
import type { World } from '../sim/types'

// A single traversal of bases in world order, retaining per-owner sums.
// Chunks bound the transport buffer, not the number of nations or cities.
export function nationStats(w: World) {
  const ids = Object.keys(w.factions).filter((id) => !w.factions[id].mergedInto)
  const live = engine?.world
  if (!live) return Object.fromEntries(ids.map((id) => [id, stats(w, id)]))
  const result: Record<string, number[]> = {}
  for (let start = 0; start < ids.length; start += 512) {
    const group = ids.slice(start, start + 512)
    const indices = new Map(group.map((id, i) => [id, i]))
    const width = group.length * 3
    const rows = [group.length, ...Array<number>(width).fill(0)]
    function flush() {
      const sums = live!.run(20, rows, width)
      rows.length = 1
      rows.push(...sums)
    }
    for (const key in w.bases) {
      const b = w.bases[key],
        index = indices.get(b.ownerId)
      if (index === undefined) continue
      if (rows.length + 8 > 4096) flush()
      const active = b.status !== 'abandoned' && b.status !== 'evacuating'
      rows.push(
        index,
        b.population,
        b.production,
        active ? localTech(b, w.factions[b.ownerId]).weapons : 0,
        +!!b.unmanned,
        active && !b.unmanned ? availability(b, 37) : 0,
        active && !b.unmanned ? availability(b, 38) : 0,
        b.facilities.length,
      )
    }
    for (const d of Object.values(w.orbitalDepots ?? {})) {
      const index = indices.get(d.ownerId)
      if (index === undefined) continue
      if (rows.length + 8 > 4096) flush()
      rows.push(index, d.habitat?.people ?? 0, 0, 0, 0, 0, 0, 0)
    }
    flush()
    for (const [index, id] of group.entries()) {
      const k = index * 3 + 1,
        f = w.factions[id]
      result[id] = [
        Math.round(rows[k]),
        Math.round(rows[k + 1]),
        techs.reduce((n, t) => n + f.tech[t], 0),
        Math.round(
          rows[k + 2] *
            (1 + f.values.military / 100 + 0.16 * (f.bonuses['提督'] || 0)),
        ),
      ]
    }
  }
  return result
}
