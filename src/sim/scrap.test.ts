import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { newHouseholds, openResidents } from './households'
import { reclaimDurables } from './scrap'
import { openDistrict } from './regionalProduction'
import { prepareRegionalHouseholds } from './regionalHouseholds'
import type { Base } from './types'

function stock(b: Base, units: number) {
  b.households = newHouseholds()
  for (const g of b.households.groups) g.durables = units / 4
  b.reserves.metal = b.reserves.energy = 1000
  b.stock.metal = 0
  b.stock.energy = 200
  const p = b.plant!
  p.stock[1] = 0
  p.stock[2] = 200
  p.inputs[2] = p.used[2] = 0
  p.inputLots = []
}

it('recovers only worn household stock once, without adding mine output or charging energy twice', () => {
  const b = coldWorld(2026).bases.b0
  stock(b, 960)
  const p = b.plant!
  const mined = p.made[1]
  const energyCost = p.unitCost![2]
  openResidents(b)
  const expected = 10 * 0.27 * 0.88 * 0.5
  expect(reclaimDurables(b)).toBeCloseTo(expected)
  expect(reclaimDurables(b)).toBe(0)
  expect(b.households!.recoveredMetal).toBeCloseTo(expected)
  expect(b.stock.metal).toBeCloseTo(expected)
  expect(p.stock[1]).toBe(b.stock.metal)
  expect(p.made[1]).toBe(mined)
  expect(p.used[2]).toBeCloseTo(expected * 0.4)
  expect(p.inputs[2]).toBe(p.used[2])
  expect(p.inputLots).toEqual([1, 2, p.used[2]])
  expect(b.stock.energy).toBeCloseTo(200 - expected * 0.4)
  expect(p.stock[2]).toBe(b.stock.energy)
  expect(p.unitCost![1]).toBeCloseTo(energyCost * 0.4)
  const saved = JSON.parse(JSON.stringify(b))
  expect(reclaimDurables(saved)).toBe(0)
  expect(saved.households.recoveredMetal).toBeCloseTo(expected)
  openResidents(saved)
  expect(reclaimDurables(saved)).toBeCloseTo((expected * 95) / 96)
})

it('clears the previous recovery even when power or worn goods run out', () => {
  const b = coldWorld(2026).bases.b0
  stock(b, 960)
  openResidents(b)
  reclaimDurables(b)
  expect(b.households!.recoveredMetal).toBeCloseTo(1.188)
  b.stock.energy = 100
  openResidents(b)
  reclaimDurables(b)
  expect(b.households!.recoveredMetal).toBe(0)
  b.stock.energy = 200
  openResidents(b)
  reclaimDurables(b)
  expect(b.households!.recoveredMetal).toBeGreaterThan(0)
  for (const g of b.households!.groups) g.durables = 0
  openResidents(b)
  reclaimDurables(b)
  expect(b.households!.recoveredMetal).toBe(0)
})

it('keeps scrap local when consumers place a shared regional order', () => {
  const w = coldWorld(2026)
  const a = w.bases.b0,
    b = w.bases.b19
  stock(a, 960)
  stock(b, 0)
  const { market } = openDistrict([a, b])
  prepareRegionalHouseholds(market, [a, b], w.factions[a.ownerId])
  expect(reclaimDurables(a)).toBeCloseTo(1.188)
  expect(reclaimDurables(b)).toBe(0)
  expect(reclaimDurables(market)).toBe(0)
})

it.each([
  [1000, 200, 0],
  [999.5, 200, 0.5],
  [0, 100, 0],
  [0, 100.2, 0.5],
])(
  'respects metal storage %i and emergency energy %f',
  (metal, energy, amount) => {
    const b = coldWorld(2026).bases.b0
    stock(b, 960)
    b.stock.metal = metal
    b.stock.energy = energy
    openResidents(b)
    expect(reclaimDurables(b)).toBeCloseTo(amount)
    expect(b.stock.energy).toBeCloseTo(energy - 0.4 * amount)
    expect(b.stock.metal).toBeCloseTo(metal + amount)
    b.stock.energy = 200
    b.stock.metal = 0
    expect(reclaimDurables(b)).toBe(0)
  },
)
