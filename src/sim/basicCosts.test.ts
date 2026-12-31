import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { basicName } from './basicCatalog'
import { basicCosts } from './basicCosts'
import { updateProductionCost } from './costing'
import { createWorld, step } from './index'
import type { Base, World } from './types'

function compare(w: World, sites: Base[]) {
  const live = testEngine().world!
  const { rows, post } = basicCosts(w, sites)
  const expected = structuredClone(sites.map((b) => b.plant!))
  for (const [j, p] of expected.entries()) {
    const b = { ...sites[j], plant: p }
    for (let i = 0; i < 5; i++) {
      const cost = updateProductionCost(b, w.factions[b.ownerId], i)
      if (p.made[i] > 0) (p.lastBasicCost ??= [0, 0, 0, 0, 0])[i] = cost
    }
  }
  post(
    live
      .ledger(245, 3 + rows.length, (d) => {
        d.set([0, 0, rows.length])
        d.set(rows, 3)
      })
      .subarray(3),
  )
  expect(live.counts[245]).toBe(1)
  for (const [j, b] of sites.entries()) {
    expect(b.plant!.productionCost).toEqual(expected[j].productionCost)
    expect(b.plant!.productionFreight).toEqual(expected[j].productionFreight)
    expect(b.plant!.lastBasicCost).toEqual(expected[j].lastBasicCost)
  }
}

it('matches the five TS cost reviews across all active sites in a single ledger', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const sites = Object.values(w.bases).filter(
    (b) => b.plant && b.status !== 'abandoned',
  )
  const b = w.bases.b0
  const p = b.plant!
  p.lastBasicCost = [10, 20, 30, 40, 50]
  Object.assign(p.made, [0, 11, 12, 0, 14])
  p.digging = [1, 1.25, 1, 1, 1]
  b.damage = 0.1
  b.maintenancePaid = 0.85
  const name = basicName(b, 1)!
  Object.assign(b.businesses![name], {
    payroll: 432.75,
    rate: 0.08,
    expansion: 0.5,
    pit: { units: 3, value: 120 },
  })
  b.equipment![name].tools = 5
  for (const i of [0, 2, 4, 20, 39]) {
    p.unitCost![i] = 2 + i
    p.embeddedFreight![i] = 1.1 + i
  }
  Object.assign(b.grid!, { fuel: 7, feed: 0, reactor: 10, solar: 40, firm: 2 })
  b.cycles = structuredClone(sites.find((site) => site.cycles)!.cycles)
  Object.assign(b.cycles!, {
    recoveredNutrients: 7,
    fertilizer: 1,
    farmWater: 0.25,
    fuelPower: 1.2,
  })
  const idle = structuredClone(b)
  idle.grid!.feed = 5
  idle.stock.energy = 0
  idle.plant!.lastBasicCost = undefined
  idle.plant!.made.fill(0)
  const old = structuredClone(idle)
  old.businesses = undefined
  old.plant!.unitCost = old.plant!.embeddedFreight = undefined
  old.plant!.stockFreight = [0.25, 0, 0.1, 0, 0.9]
  old.plant!.made[3] = 1
  compare(w, [...sites, idle, old])
  expect(p.lastBasicCost[0]).toBe(10)
  expect(idle.plant!.lastBasicCost).toBeUndefined()
  expect(old.plant!.lastBasicCost![3]).toBeGreaterThan(0)
})
