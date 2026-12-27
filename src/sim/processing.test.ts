import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { surveyExports } from './exports'
import { factoryFor } from './factories'
import { developFactories } from './industrialPolicy'
import { shortage, type Port } from './portQuotes'
import type { Ship } from './types'

const glass = 17,
  silica = 8,
  name = factoryFor(glass)!
const initial = createWorld(2026)
for (let i = 0; i < 30; i++) step(initial)
function market() {
  const w = structuredClone(initial)
  const [buyer, source, rival] = Object.values(w.bases) as Port[]
  for (const b of Object.values(w.bases) as Port[]) {
    const p = b.plant
    p.stock[glass] = p.target[glass] * 2
    p.made[silica] = 0
    p.made[glass] = 0
    if (b !== buyer && b !== source && b !== rival) b.blockade = 'f0'
  }
  source.bodyId = 'mars'
  source.plant.made[silica] = 1e9
  source.plant.stock[silica] = 1e9
  source.supplyOrders = undefined
  buyer.plant.stock[glass] = 0
  buyer.plant.price[glass] = 100
  buyer.plant.target[glass] = 1e6
  return { w, buyer, source, rival }
}

it('splits the actual shortage between processors without duplicating orders or changing inventories', () => {
  const { w, buyer, source, rival } = market()
  rival.bodyId = 'moon'
  rival.plant.made[silica] = 1e9
  // Both processors have idle lines, independent of the opening market's
  // contracts. Their combined capacity must cover the shortage under test.
  rival.supplyOrders = undefined
  for (const b of [source, rival])
    (b.plant.available ??= Array(40).fill(0))[glass] = 1e6
  const gap = shortage(buyer, glass)
  const before = source.plant.stock.slice()
  surveyExports(w)
  const a = source.plant.inquiries![glass],
    b = rival.plant.inquiries![glass]
  expect(a).toBeGreaterThan(0)
  expect(b).toBeGreaterThan(0)
  expect(a + b).toBeCloseTo(gap)
  expect(source.plant.stock).toEqual(before)
  expect(source.plant.netback![glass]).toBeLessThan(100)
  w.ships.test = {
    targetId: buyer.id,
    parcels: [{ contract: { item: glass, quantity: gap } }],
  } as unknown as Ship
  surveyExports(w)
  expect(source.plant.inquiries![glass]).toBe(0)
  expect(rival.plant.inquiries![glass]).toBe(0)
})
it('needs local extraction, a destination on another body and a profitable delivered price', () => {
  const { w, buyer, source } = market()
  const order = () => {
    surveyExports(w)
    return source.plant.inquiries?.[glass] ?? 0
  }
  expect(order()).toBeGreaterThan(0)
  source.plant.made[silica] = 0
  expect(order()).toBe(0)
  source.plant.made[silica] = 1e9
  source.bodyId = buyer.bodyId
  expect(order()).toBe(0)
  source.bodyId = 'mars'
  buyer.plant.price[glass] = 0.1
  expect(order()).toBe(0)
})
it('lets export margins support entry without stocking goods for a factory that does not exist', () => {
  const { w, buyer, source } = market()
  const p = source.plant
  source.factories = ['ケイ石鉱山']
  source.factoryProjects = []
  delete source.businesses![name]
  // Isolate entry from unrelated projects for the district.
  // Exclude competing mining investments as well as unrelated factories.
  p.price.fill(0.01, 5)
  p.target[glass] = p.used[glass] = p.stock[glass] = 0
  p.forecast![glass] = 0
  buyer.plant.target[glass] = 1e10
  buyer.plant.price[glass] = 1000
  surveyExports(w)
  expect(p.prospects?.[glass]?.volume).toBeGreaterThan(0)
  expect(p.inquiries?.[glass] ?? 0).toBe(0)
  // Only glass has an export opportunity in this comparison.
  p.prospects = { [glass]: p.prospects![glass] }
  const control = structuredClone(w)
  const other = control.bases[source.id]
  delete other.plant!.prospects
  developFactories(control, other, control.factions[other.ownerId])
  expect(other.factoryProjects?.some((j) => j.name === name)).toBe(false)
  developFactories(w, source, w.factions[source.ownerId])
  expect(source.factoryProjects?.[0]?.name).toBe(name)
  expect(source.factories).not.toContain(name)
  buyer.blockade = 'f1'
  surveyExports(w)
  expect(p.prospects?.[glass]).toBeUndefined()
})

it('lets every competitive processor bid at once without multiplying demand', () => {
  const { w, buyer, source } = market()
  const suppliers = Array.from({ length: 40 }, (_, index) => {
    const b = structuredClone(source)
    b.id = 'b' + (100 + index)
    w.bases[b.id] = b
    return b
  })
  source.blockade = 'f1'
  const gap = shortage(buyer, glass)
  const seen = new Set<string>()
  for (let month = 0; month < 32; month++) {
    surveyExports(w)
    const selected = suppliers.filter((b) => b.plant.inquiries?.[glass])
    expect(selected).toHaveLength(suppliers.length)
    const total = selected.reduce(
      (sum, b) => sum + b.plant.inquiries![glass],
      0,
    )
    expect(total).toBeCloseTo(gap)
    for (const b of selected) seen.add(b.id)
    w.day += 30
  }
  expect(seen.size).toBe(suppliers.length)
})
