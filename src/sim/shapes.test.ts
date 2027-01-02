// @ts-expect-error The app project has no Node.js types.
import { setFlagsFromString } from 'node:v8'
import { expect, it } from 'vitest'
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

// Reads V8 itself: equal key lists can still hide separate internal layouts.
function inspectV8() {
  setFlagsFromString('--allow-natives-syntax')
  return {
    fast: new Function('x', 'return %HasFastProperties(x)') as (
      x: object,
    ) => boolean,
    same: new Function('a', 'b', 'return %HaveSameMap(a, b)') as (
      a: object,
      b: object,
    ) => boolean,
  }
}

it('shares fast V8 layouts among site records in new and reloaded worlds', () => {
  const v8 = inspectV8()
  const w = createWorld(3)
  for (let day = 0; day < 120; day++) step(w)
  const saved = JSON.parse(JSON.stringify(w)) as World
  // Contracts as a save keeps them: plain balances in the middle of the row.
  const bank = Object.values(saved.factions).find((f) => f.bank)!.bank!
  const terms = { base: 'b0', name: '農業', balance: 1, principal: 1, rate: 0 }
  bank.book.push({ ...terms, missed: 0, stake: 0, age: 0 })
  const copy = JSON.parse(JSON.stringify(saved)) as World
  layOutWorld(copy)
  const loans = Object.values(copy.factions).flatMap((f) => f.bank?.book ?? [])
  expect(loans.every((x) => v8.fast(x))).toBe(true)
  expect(bank.book.at(-1)!.balance).toBe(1)
  expect(JSON.stringify(copy) === JSON.stringify(saved)).toBe(true)
  for (let day = 0; day < 60; day++) step(copy)
  for (const world of [w, copy]) {
    const sites = Object.values(world.bases)
    const groups = [
      sites,
      sites.flatMap((b) => b.academy ?? []),
      sites.flatMap((b) => b.households ?? []),
      sites.flatMap((b) => b.households?.groups ?? []),
    ]
    for (const rows of groups) {
      // V8 may leave a few rows on the layout before its last migration.
      const kinds: object[] = []
      for (const x of rows)
        if (!kinds.some((k) => v8.same(k, x))) kinds.push(x)
      expect(rows.length).toBeGreaterThan(10)
      expect(rows.filter((x) => !v8.fast(x))).toHaveLength(0)
      expect(kinds.length).toBeLessThanOrEqual(3)
    }
  }
})

it('leaves figures absent from older resident records undefined', () => {
  const w = createWorld(3)
  for (let day = 0; day < 30; day++) step(w)
  const copy = JSON.parse(JSON.stringify(w)) as World
  const h = copy.bases.b0.households!
  Object.assign(h, { legacy: 1 })
  Object.assign(h.groups[0], { legacy: 2 })
  Reflect.deleteProperty(h, 'basicScale')
  Reflect.deleteProperty(h.groups[0], 'essential')
  Reflect.deleteProperty(copy.bases.b0.academy!, 'uptime')
  const text = JSON.stringify(copy)
  layOutWorld(copy)
  const site = copy.bases.b0
  expect(site.households!.basicScale).toBeUndefined()
  expect(site.households!.groups[0].essential).toBeUndefined()
  expect(site.academy!.uptime).toBeUndefined()
  expect(JSON.stringify(copy) === text).toBe(true)
})

it('restores the ledgers keyed by names and IDs as hash tables', () => {
  const v8 = inspectV8()
  const w = createWorld(3)
  for (let day = 0; day < 120; day++) step(w)
  const text = JSON.stringify(w)
  const copy = JSON.parse(text) as World
  copy.bases.b0.plots = {}
  copy.bases.b1.methodHistory = undefined
  const before = JSON.stringify(copy)
  const { bases, companies } = copy
  const shops = copy.bases.b0.businesses
  layOutWorld(copy)
  expect(copy.bases).toBe(bases)
  expect(copy.companies).toBe(companies)
  expect(copy.bases.b0.businesses).toBe(shops)
  const ledgers: object[] = [copy.bases, copy.ships, copy.relations]
  for (const b of Object.values(copy.bases))
    ledgers.push(b.businesses!, b.equipment!, b.plots!)
  expect(ledgers.filter((x) => v8.fast(x))).toHaveLength(0)
  expect(JSON.stringify(copy) === before).toBe(true)
})
