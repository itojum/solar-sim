import { surfaceStores, onHand } from './region'
import { expect, it } from 'vitest'
import { baseIndex, regionKey } from './baseIndex'
import { createWorld, step } from './index'
import { found } from './economy'
import { secede } from './politics'

it('refreshes ordered membership on founding, independence and restore', () => {
  const w = createWorld(2026)
  const parent = w.factions.f0
  const before = baseIndex(w)
  const b = found(w, parent, 'colony', 'ganymede', '新港', 3500)
  expect(baseIndex(w)).not.toBe(before)
  expect(baseIndex(w).byId.get(b.id)).toBe(b)
  expect(baseIndex(w).byBody.get(b.bodyId)).toContain(b)
  expect(baseIndex(w).byOwner.get(parent.id)).toContain(b)
  b.status = 'stable'
  b.stability = 90
  b.identity = b.unrest = 90
  b.population = 100000
  b.status = 'stable'
  b.independence = { owner: parent.id, day: w.day - 30, months: 11 }
  secede(w, b, parent)
  expect(b.ownerId).not.toBe(parent.id)
  expect(surfaceStores(w, parent.id, b.bodyId)).not.toContain(b)
  expect(surfaceStores(w, b.ownerId, b.bodyId)).toEqual([b])
  expect(baseIndex(w).byOwner.get(parent.id)).not.toContain(b)
  expect(baseIndex(w).byOwner.get(b.ownerId)).toEqual([b])
  const copy = structuredClone(w)
  expect(baseIndex(copy).all).toEqual(Object.values(copy.bases))
  expect(baseIndex(copy).byId.get(b.id)).toBe(copy.bases[b.id])
  expect(baseIndex(copy).byId.get(b.id)).not.toBe(b)
  expect(baseIndex(copy).byOwner.get(b.ownerId)?.[0]).toBe(copy.bases[b.id])
  for (let i = 0; i < 31; i++) {
    step(w)
    step(copy)
  }
  expect(JSON.stringify(w)).toEqual(JSON.stringify(copy))
})

it('groups the physical shares once, excluding orbit and inactive sites', () => {
  const w = createWorld(2026)
  const raw = JSON.stringify(w)
  const regions = baseIndex(w).byRegion
  expect(regions.size).toBe(10)
  const a = w.bases.b0
  const sites = surfaceStores(w, a.ownerId, a.bodyId)
  expect(sites).toHaveLength(5)
  expect(onHand(sites, 0)).toBe(sites.reduce((n, b) => n + b.stock.water, 0))
  expect(JSON.stringify(w)).toBe(raw)
  const moon = found(w, w.factions[a.ownerId], 'colony', 'moon', '月', 400)
  const orbit = found(w, w.factions[a.ownerId], 'station', a.bodyId, '港', 400)
  expect(baseIndex(w).byRegion.get(regionKey(a.ownerId, a.bodyId))).toContain(
    orbit,
  )
  expect(surfaceStores(w, a.ownerId, a.bodyId)).toEqual(sites)
  expect(surfaceStores(w, a.ownerId, 'moon')).toEqual([moon])
  moon.status = 'abandoned'
  expect(surfaceStores(w, a.ownerId, 'moon')).toEqual([])
  moon.status = 'stable'
  expect(surfaceStores(w, a.ownerId, 'moon')).toEqual([moon])
})
