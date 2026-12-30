import { expect, it, vi } from 'vitest'
import { baseIndex } from './baseIndex'
import { newFaction } from './core'
import { found } from './economy'
import { createWorld, step } from './index'
import { award, releaseWarrants } from './procurement'
import { layOutWorld } from './shapes'
import { abandon, revive } from './stability'
import type { World } from './types'

function layouts(w: World) {
  const sites = new Set<string>(),
    plants = new Set<string>(),
    firms = new Set<string>(),
    machines = new Set<string>(),
    factions = new Set<string>(),
    knowledge = new Set<string>(),
    demographics = new Set<string>(),
    institutions = new Set<string>()
  for (const f of Object.values(w.factions)) {
    factions.add(Object.keys(f).join())
    if (f.knowledge) knowledge.add(Object.keys(f.knowledge).join())
  }
  for (const b of Object.values(w.bases)) {
    sites.add(Object.keys(b).join())
    if (b.demography) demographics.add(Object.keys(b.demography).join())
    if (b.institutions) institutions.add(Object.keys(b.institutions).join())
    if (b.plant) plants.add(Object.keys(b.plant).join())
    for (const x of Object.values(b.businesses ?? {}))
      firms.add(Object.keys(x).join())
    for (const x of Object.values(b.equipment ?? {}))
      machines.add(Object.keys(x).join())
  }
  return {
    sites: sites.size,
    plants: plants.size,
    firms: firms.size,
    machines: machines.size,
    factions: factions.size,
    knowledge: knowledge.size,
    demographics: demographics.size,
    institutions: institutions.size,
  }
}

it('keeps one layout per record type through closings and a reload', () => {
  const w = createWorld(3)
  const expected = {
    sites: 1,
    plants: 1,
    firms: 1,
    machines: 1,
    factions: 1,
    knowledge: 1,
    demographics: 1,
    institutions: 1,
  }
  for (let day = 0; day < 720; day++) step(w)
  expect(layouts(w)).toEqual(expected)

  const text = JSON.stringify(w)
  const copy = JSON.parse(text) as World
  expect(layouts(copy).firms).toBeGreaterThan(1)
  layOutWorld(copy)
  expect(layouts(copy)).toEqual(expected)
  expect(JSON.stringify(copy) === text).toBe(true)
  for (let day = 0; day < 90; day++) {
    step(w)
    step(copy)
  }
  expect(JSON.stringify(copy) === JSON.stringify(w)).toBe(true)
}, 60000)

it('preserves workplace book order and own keys across a save', async () => {
  // structuredClone in the shared test fixture discards null prototypes.
  const sim = await vi.importActual<typeof import('./index')>('./index')
  const w = sim.createWorld(3)
  for (let day = 0; day < 90; day++) sim.step(w)
  const b = w.bases.b0
  const fields = ['businesses', 'equipment', 'plots', 'methodHistory'] as const
  const before = fields.map(field => Object.keys(b[field] ?? {}))
  const copy = JSON.parse(JSON.stringify(w)) as World
  layOutWorld(copy)
  const restored = copy.bases.b0
  for (const [i, field] of fields.entries()) {
    const book = restored[field]
    if (!book) {
      expect(b[field]).toBeUndefined()
      continue
    }
    expect(Object.getPrototypeOf(b[field]!)).toBeNull()
    expect(Object.getPrototypeOf(book)).toBeNull()
    expect(Object.keys(book)).toEqual(before[i])
    expect(book['toString']).toBeUndefined()
  }
})

it('keeps the slots for cancelled orders, abandonment and resettlement', () => {
  const w = createWorld(3)
  const b = found(w, w.factions.f0, 'colony', 'mars', '試験港', 1000)
  const keys = Object.keys(w.bases.b0)
  award(b, 10, 10)
  releaseWarrants(w)
  expect(b.plant!.warrant).toBeUndefined()
  expect(Object.hasOwn(b.plant!, 'warrant')).toBe(true)
  expect(Object.keys(b)).toEqual(keys)
  abandon(w, b, '試験')
  expect(Object.keys(b)).toEqual(keys)
  revive(w, b)
  expect(Object.keys(b)).toEqual(keys)
})

it('keeps unknown fields and refreshes previously indexed references on load', () => {
  const w = createWorld(3)
  const b = Object.values(w.bases)[0]
  const name = Object.keys(b.businesses!)[0]
  Object.assign(b.businesses![name], { legacy: 5 })
  Object.assign(b, { legacy: 6 })
  Object.assign(b.plant!, { legacy: 7 })
  baseIndex(w)
  layOutWorld(w)
  const restored = w.bases[b.id]
  expect(baseIndex(w).byOwner.get(b.ownerId)?.[0]).toBe(restored)
  expect(baseIndex(w).byBody.get(b.bodyId)?.[0]).toBe(restored)
  expect(restored.businesses![name]).toHaveProperty('legacy', 5)
  expect(restored).toHaveProperty('legacy', 6)
  expect(restored.plant).toHaveProperty('legacy', 7)
})

it('preserves the parent region and faction layout after independence and reload', () => {
  const w = createWorld(2026)
  const parent = w.factions.f0
  const child = newFaction(w, '独立国', parent.capitalId, parent.color, parent)
  expect(parent.region).toBeDefined()
  expect(child.region).toBe(parent.region)
  expect(Object.keys(child)).toEqual(Object.keys(parent))
  const copy = JSON.parse(JSON.stringify(w)) as World
  layOutWorld(copy)
  const restored = copy.factions[child.id]
  expect(restored.parentId).toBe(parent.id)
  expect(restored.region).toBe(parent.region)
  expect(Object.keys(restored)).toEqual(Object.keys(child))
})

it('preserves legacy fields when restoring national and local records', () => {
  const w = createWorld(3)
  for (let day = 0; day < 30; day++) step(w)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  Object.assign(f, { legacy: 1 })
  Object.assign(f.knowledge!, { legacy: 2 })
  Object.assign(b.demography!, { legacy: 3 })
  Object.assign(b.institutions!, { legacy: 4 })
  const copy = JSON.parse(JSON.stringify(w)) as World
  layOutWorld(copy)
  const nation = copy.factions[f.id]
  const site = copy.bases[b.id]
  expect(nation).toHaveProperty('legacy', 1)
  expect(nation.knowledge).toHaveProperty('legacy', 2)
  expect(site.demography).toHaveProperty('legacy', 3)
  expect(site.institutions).toHaveProperty('legacy', 4)
  expect(JSON.stringify(copy) === JSON.stringify(w)).toBe(true)
})

it('restores household and school records without dropping older extension fields', () => {
  const w = createWorld(3)
  const b = w.bases.b0
  Object.assign(b.academy!, { former: 5 })
  Object.assign(b.households!, { former: 6 })
  Object.assign(b.households!.groups[0], { former: 7 })
  const copy = JSON.parse(JSON.stringify(w)) as World
  layOutWorld(copy)
  const site = copy.bases.b0
  expect(site.academy).toHaveProperty('former', 5)
  expect(site.households).toHaveProperty('former', 6)
  expect(site.households!.groups[0]).toHaveProperty('former', 7)
  expect(Object.keys(site.households!)).toEqual(Object.keys(b.households!))
})
