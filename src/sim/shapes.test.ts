import { expect, it } from 'vitest'
import { baseIndex } from './baseIndex'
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
    machines = new Set<string>()
  for (const b of Object.values(w.bases)) {
    sites.add(Object.keys(b).join())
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
  }
}

it('keeps one layout per record type through closings and a reload', () => {
  const w = createWorld(3)
  const expected = { sites: 1, plants: 1, firms: 1, machines: 1 }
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
