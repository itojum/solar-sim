import { moons } from '../data/moons'
import { systemOf } from '../orbit/kepler'
import { localFaction } from './localTech'
import { transfer } from './logistics'
import { costForLeg } from './shipCosts'
import type { Base, Goods, World } from './types'

// A site follows its host body's ephemeris. Keep the host distinct from
// the planetary system used for the existing ring limit.
export function orbitalSite(bodyId: string) {
  if (
    bodyId !== 'earth' &&
    bodyId !== 'moon' &&
    bodyId !== 'mars' &&
    moons[bodyId]?.parent !== 'jupiter'
  )
    return
  return { bodyId, system: systemOf(bodyId) }
}

// One-way delivery to an unmanned platform. Quote only, without reserving
// stock or allocating a ship. Crew and life support are specific to rings.
export function orbitalDelivery(
  w: World,
  source: Base,
  bodyId: string,
  cargo: Goods,
) {
  const site = orbitalSite(bodyId)
  if (!site || source.status === 'abandoned' || source.blockade) return
  const f = w.factions[source.ownerId]
  const local = localFaction(source, f)
  for (const { tech } of [f, local])
    if (tech.shipbuilding < 4 || tech.energy < 3) return
  const route = transfer(w, source.bodyId, bodyId, local)
  if (!route) return
  const cost = costForLeg(local, route, 'cargo', {
    port: source,
    cargo,
  })
  return { site, route, cost }
}
