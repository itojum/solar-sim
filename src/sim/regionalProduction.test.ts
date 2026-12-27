import { expect, it, vi } from 'vitest'
import { productionMonth } from './accounts'
import { invalidateBases, productionAreas } from './baseIndex'
import { resources } from './core'
import { coldWorld, createWorld, step } from './index'
import { factoryFor } from './factories'
import * as production from './products'
import * as households from './households'
import * as industry from './industrialPolicy'
import { openDistrict, distributeProduction } from './regionalProduction'
import { surfaceStores } from './region'

it('closes one factory and household book per market, with a separate station', () => {
  const w = createWorld(2026)
  const areas = productionAreas(w)
  expect(areas.filter((s) => s[0].kind === 'city')).toHaveLength(10)
  expect(areas.flat().filter((b) => b.kind === 'city')).toHaveLength(20)
  const manufacture = vi.spyOn(production, 'manufacture')
  const close = vi.spyOn(households, 'settleHouseholds')
  const review = vi.spyOn(industry, 'reviewFactories')
  try {
    productionMonth(w)
    expect(manufacture).toHaveBeenCalledTimes(areas.length)
    expect(close).toHaveBeenCalledTimes(areas.length)
    expect(review).toHaveBeenCalledTimes(areas.length)
    let lines = 0
    for (const sites of areas) {
      if (sites.length === 1) continue
      for (const b of sites) {
        const p = b.plant!
        expect(p.price).toEqual(sites[0].plant!.price)
        for (let i = 5; i < 40; i++) {
          if (p.made[i] > 0) {
            expect(b.factories).toContain(factoryFor(i))
            lines++
          }
          expect(p.stock[i]).toBeGreaterThanOrEqual(0)
        }
      }
    }
    expect(lines).toBeGreaterThan(0)
  } finally {
    vi.restoreAllMocks()
  }
})

it('charges a processor for another city’s raw material without duplicating output or using emergency reserves', () => {
  const w = coldWorld(2026)
  const [store, works] = surfaceStores(w, 'f0', 'earth')
  const sites = [store, works]
  for (const b of sites) {
    b.plant!.made.fill(0)
    b.plant!.used.fill(0)
    b.plant!.inputs.fill(0)
    b.plant!.stock.fill(0)
    b.plant!.inputLots = []
    for (const r of resources) b.stock[r] = b.reserves[r] = 0
    b.reserves.water = 100
  }
  store.stock.water = store.plant!.stock[0] = 20
  works.stock.water = works.plant!.stock[0] = 100
  store.plant!.stock[7] = 75
  const d = openDistrict(sites)
  const p = d.market.plant!
  p.stock[7] -= 25
  p.used[7] = p.inputs[7] = 25
  p.stock[0] -= 5
  p.used[0] = p.inputs[0] = 5
  p.inputLots = [15, 7, 25, 15, 0, 5]
  p.stock[15] = p.made[15] = 10
  d.capacity[15] = 10
  d.output[1][15] = 1
  p.plan = p.made.slice()
  p.available = p.made.slice()
  p.forecast = p.made.slice()
  p.salePrice = p.price.slice()
  distributeProduction(d)
  expect(store.stock.water).toBe(20)
  expect(works.stock.water).toBe(95)
  expect(store.plant!.stock[7]).toBe(50)
  expect(works.plant!.stock[7]).toBe(0)
  expect(works.plant!.inputs[7]).toBe(25)
  expect(store.plant!.inputs[7]).toBe(0)
  expect(store.plant!.made[15]).toBe(0)
  expect(works.plant!.made[15]).toBe(10)
  expect(store.plant!.price).not.toBe(works.plant!.price)
  expect(store.plant!.stock).not.toBe(works.plant!.stock)
})

it('regroups owners, isolates blockades and reproduces a closing across a save', () => {
  const w = coldWorld(2026)
  const a = w.bases.b0,
    b = w.bases.b19
  const group = () => productionAreas(w).find((s) => s.includes(a))!
  expect(group()).toEqual([a, b])
  b.blockade = 'war'
  expect(group()).toEqual([a])
  delete b.blockade
  b.ownerId = 'f1'
  invalidateBases(w)
  expect(group()).toEqual([a])
  expect(productionAreas(w).find((s) => s.includes(b))).toHaveLength(3)
  for (let i = 0; i < 29; i++) step(w)
  const copy = JSON.parse(JSON.stringify(w))
  for (let i = 0; i < 32; i++) {
    step(w)
    step(copy)
  }
  expect(JSON.parse(JSON.stringify(w))).toEqual(
    JSON.parse(JSON.stringify(copy)),
  )
})
