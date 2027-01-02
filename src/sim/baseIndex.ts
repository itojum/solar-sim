import type { Base, World } from './types'

// Only membership is cached. Population, blockade and status are read live.
// Replacing the table on load gives the restored world its own index.
type Index = {
  all: Base[]
  byId: Map<string, Base>
  byOwner: Map<string, Base[]>
  byBody: Map<string, Base[]>
  byRegion: Map<string, Base[]>
}
const indexes = new WeakMap<World['bases'], Index>()

// Country and body identifiers are generated separately (f0, earth, ...).
export function regionKey(ownerId: string, bodyId: string) {
  return ownerId + '/' + bodyId
}

export function onSurface(b: Base) {
  return b.kind !== 'station' && !b.ring
}

export function invalidateBases(w: World) {
  indexes.delete(w.bases)
}

export function baseIndex(w: World): Index {
  const cached = indexes.get(w.bases)
  if (cached) return cached
  const all: Base[] = []
  const byId = new Map<string, Base>()
  const byOwner = new Map<string, Base[]>()
  const byBody = new Map<string, Base[]>()
  const byRegion = new Map<string, Base[]>()
  for (const id of Object.keys(w.bases)) {
    const b = w.bases[id]
    all.push(b)
    byId.set(id, b)
    const key = regionKey(b.ownerId, b.bodyId)
    const region = byRegion.get(key)
    if (region) region.push(b)
    else byRegion.set(key, [b])
    const homes = byOwner.get(b.ownerId)
    if (homes) homes.push(b)
    else byOwner.set(b.ownerId, [b])
    const sites = byBody.get(b.bodyId)
    if (sites) sites.push(b)
    else byBody.set(b.bodyId, [b])
  }
  const index = { all, byId, byOwner, byBody, byRegion }
  indexes.set(w.bases, index)
  return index
}

export function productionAreas(w: World) {
  const groups: Base[][] = []
  for (const region of baseIndex(w).byRegion.values()) {
    const connected: Base[] = []
    for (const b of region) {
      if (b.status === 'abandoned') continue
      // Remote mines have no residents and supply their host by cargo ship.
      if (
        !onSurface(b) ||
        b.unmanned ||
        b.blockade ||
        b.status === 'evacuating' ||
        !b.population ||
        b.damage >= 1
      )
        groups.push([b])
      else connected.push(b)
    }
    if (connected.length) groups.push(connected)
  }
  return groups
}
