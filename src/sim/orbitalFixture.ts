import { coldWorld } from './index'
import { fundSettlers } from './siteFixture'
import { resources } from './core'
import { buildOrbitalDepot, advanceOrbitalDepots } from './orbitalDepot'

export function orbitFixture(seed = 2026) {
  const w = coldWorld(seed),
    p = w.bases.b0,
    f = w.factions[p.ownerId]
  fundSettlers(f, p)
  Object.assign(f.tech, { life: 4, energy: 3, shipbuilding: 4 })
  for (const r of resources) p.stock[r] = 1e6
  const d = buildOrbitalDepot(w, p)!
  w.day = d.ready
  advanceOrbitalDepots(w)
  Object.assign(d.stock, { metal: 30, food: 5, water: 5, energy: 10 })
  f.budget!.reserves = 1e6
  return { w, p, d, f }
}
