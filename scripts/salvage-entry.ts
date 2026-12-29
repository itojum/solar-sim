import { salvage } from '../src/sim/salvage'
import { empty } from '../src/sim/core'
import { layOutWorld } from '../src/sim/shapes'
import type { Save } from '../src/worker/types'
export function audit({ world: w }: Save) {
  layOutWorld(w)
  let hulls = 0
  const launches = []
  for (const b of Object.values(w.bases)) {
    if (b.status !== 'abandoned' || !b.parked?.length) continue
    hulls += b.parked.length
    const home = w.bases[w.factions[b.ownerId].capitalId]
    const estate = (b.estate ??= {
      day: b.abandonedAt ?? w.day,
      owner: b.ownerId,
      levels: b.facilities.map((x) => x.level),
      stores: empty(),
    })
    if (home) {
      const s = salvage(w, home, b, estate)
      if (s) launches.push(s.salvage)
    }
  }
  return { hulls, launches }
}
