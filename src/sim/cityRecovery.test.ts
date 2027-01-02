import { expect, it } from 'vitest'
import { createWorld } from './index'
import { reviewCapacity } from './industry'
import { economy, refresh } from './economy'
import {
  monthlyMaintenance,
  operateFacilities,
  repairSites,
  repairUnits,
} from './facilities'
import { material } from './materialId'
import { layOutWorld } from './shapes'

function destroyed() {
  const w = createWorld(168)
  const b = w.bases.b0,
    f = w.factions[b.ownerId]
  b.damage = 1
  b.population = b.industry! * 10
  b.maintenancePaid = 0
  b.utilization = 0
  b.plant!.inquiries = Array(40).fill(1e12)
  const initial = b.industry!
  expect(reviewCapacity(b)).toBe(true)
  expect(b.industry).toBeCloseTo(initial * 0.8)
  refresh(b, f)
  b.stock.energy = 0
  b.stock.water = b.reserves.water
  b.stock.fuel = b.reserves.fuel
  b.plant!.stock[material] = repairUnits(b, f)
  return { w, b, f }
}

it('isolates surplus districts despite unshippable inquiries and retains local capacity', () => {
  const { w, b, f } = destroyed()
  const initial = monthlyMaintenance(b, f).fuel
  for (let i = 0; i < 25; i++) reviewCapacity(b)
  refresh(b, f)
  expect(b.industry).toBeCloseTo((1.5 * b.population) / 1000)
  expect(monthlyMaintenance(b, f).fuel).toBeLessThan(initial)
  const copy = JSON.parse(JSON.stringify(w))
  layOutWorld(copy)
  expect(copy.bases.b0.standbyIndustry).toBe(b.standbyIndustry)
})

it('spends real fuel, water and material to reconnect a district without producing grid power', () => {
  const { w, b, f } = destroyed()
  const before = { ...b.stock }
  const bill = monthlyMaintenance(b, f)
  b.standbyIndustry = bill.energy
  const meter = b.meter!.used[4]
  operateFacilities(w, b, f, false)
  expect(b.maintenancePaid).toBe(1)
  expect(before.fuel - b.stock.fuel).toBeCloseTo(bill.fuel + bill.energy / 3.4)
  expect(b.meter!.used[4] - meter).toBeCloseTo(before.fuel - b.stock.fuel)
  expect(before.water - b.stock.water).toBeCloseTo(bill.water)
  expect(b.stock.energy).toBe(0)
  expect(b.damage).toBe(1)
  repairSites(b, f)
  expect(b.plant!.stock[material]).toBeCloseTo(0)
  expect(b.damage).toBeCloseTo(0.97)
})

it('respects transport reserves, staff, blockade, spare equipment and materials', () => {
  const { w, b, f } = destroyed()
  for (const reason of ['fuel', 'labor', 'blockade', 'idle', 'material']) {
    const c = structuredClone(b)
    if (reason === 'fuel') c.stock.fuel = c.reserves.fuel * 0.1
    if (reason === 'labor') c.labor!.force = 0
    if (reason === 'blockade') c.blockade = f.id
    if (reason === 'idle') c.standbyIndustry = 0
    if (reason === 'material') c.plant!.stock[material] = 0
    operateFacilities(w, c, f, false)
    repairSites(c, f)
    expect(c.damage).toBe(1)
    if (reason !== 'material') expect(c.maintenancePaid).toBe(0)
  }
})

it('keeps energy and propellant above reduced city storage targets until actually drawn down', () => {
  const { w, b } = destroyed()
  b.stock.energy = 3 * b.reserves.energy
  b.stock.fuel = 3 * b.reserves.fuel
  economy(b, w.day)
  expect(b.stock.energy).toBeGreaterThan(2 * b.reserves.energy)
  expect(b.stock.fuel).toBeGreaterThan(2 * b.reserves.fuel)
})

it('limits the whole job to the power actually available on islanded circuits', () => {
  const { w, b, f } = destroyed()
  const due = monthlyMaintenance(b, f)
  b.stock.energy = due.energy / 4
  b.standbyIndustry = due.energy / 24
  const fuel = b.stock.fuel
  operateFacilities(w, b, f, false)
  expect(b.maintenancePaid).toBeCloseTo(0.5)
  expect(b.stock.energy).toBeCloseTo(0)
  expect(fuel - b.stock.fuel).toBeCloseTo(due.fuel / 2 + due.energy / 4 / 3.4)
})

it('keeps repairing a small islanded city across 75% damage until the job is done', () => {
  const { w, b, f } = destroyed()
  b.population = 500
  b.industry = 1
  b.capacity = 750
  b.damage = 0.76
  refresh(b, f)
  const bill = monthlyMaintenance(b, f)
  b.stock.energy = 0
  b.stock.fuel = b.reserves.fuel + 30 * (bill.fuel + bill.energy / 3.4)
  b.stock.water = 30 * bill.water
  b.plant!.stock[material] = 30 * repairUnits(b, f)
  for (let month = 1; month <= 26; month++) {
    const fuel = b.stock.fuel
    const materialStock = b.plant!.stock[material]
    operateFacilities(w, b, f, false)
    repairSites(b, f)
    expect(b.stock.energy).toBe(0)
    expect(b.stock.fuel).toBeLessThan(fuel)
    expect(b.plant!.stock[material]).toBeLessThan(materialStock)
    expect(b.damage).toBeCloseTo(Math.max(0, 0.76 - 0.03 * month))
  }
})
