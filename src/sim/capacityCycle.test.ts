import { it, expect } from 'vitest'
import { createWorld } from './index'
import { reviewCapacity } from './industry'
import { layOutWorld } from './shapes'
import { refresh } from './economy'
import { monthlyMaintenance } from './facilities'

it('reduces recurring costs, preserves parked capacity and limits restarts to remaining equipment', () => {
  const w = createWorld(168),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  const before = b.industry!
  b.population = before * 100
  b.maintenancePaid = 0
  b.utilization = 0
  b.plant!.inquiries = Array(40).fill(0)
  const bill = monthlyMaintenance(b, f).fuel
  expect(reviewCapacity(b)).toBe(true)
  expect(b.industry).toBeCloseTo(before * 0.96)
  refresh(b, f)
  expect(monthlyMaintenance(b, f).fuel).toBeLessThan(bill)
  const copy = JSON.parse(JSON.stringify(w))
  layOutWorld(copy)
  expect(copy.bases.b0.standbyIndustry).toBe(b.standbyIndustry)
  const saved = b.industry!
  b.maintenancePaid = 1
  delete b.repairs
  b.utilization = 0.9
  b.stock.energy = 10
  expect(reviewCapacity(b)).toBe(true)
  expect(b.industry).toBeGreaterThan(saved)
  expect(b.industry).toBeLessThan(before)
})
it('spares busy or export-dependent lines and leaves unmanned production alone', () => {
  const b = createWorld(168).bases.b0
  b.population /= 10
  b.maintenancePaid = 0
  b.utilization = 0.8
  expect(reviewCapacity(b)).toBe(false)
  b.utilization = 0
  b.plant!.inquiries = Array(40).fill(1e12)
  expect(reviewCapacity(b)).toBe(false)
  b.unmanned = true
  b.plant!.inquiries.fill(0)
  expect(reviewCapacity(b)).toBe(false)
})

it('mothballs unused city capacity before insolvency and preserves restart headroom', () => {
  const b = createWorld(168).bases.b0
  const local = b.industry! / 3
  b.population = local * 1000
  b.maintenancePaid = 1
  b.damage = 0
  delete b.repairs
  b.plant!.inquiries = Array(40).fill(0)
  b.utilization = 0.35
  expect(reviewCapacity(b)).toBe(false)
  b.utilization = 0.34
  for (let i = 0; i < 20; i++) reviewCapacity(b)
  expect(b.industry).toBeCloseTo(2 * local)
  b.maintenancePaid = 0.8
  for (let i = 0; i < 20; i++) reviewCapacity(b)
  expect(b.industry).toBeCloseTo(1.5 * local)
  b.maintenancePaid = 1
  expect(reviewCapacity(b)).toBe(false)
})
