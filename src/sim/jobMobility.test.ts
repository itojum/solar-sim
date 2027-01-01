import { it, expect } from 'vitest'
import { coldWorld } from './index'
import { recruit } from './labor'
import { accounts } from './institutions'

function crowded() {
  const b = coldWorld(2026).bases.b0
  b.industry = b.population / 250
  recruit(b, 1)
  return b
}

it('moves retained employees to accepted offers, accounting for every head and payment', () => {
  const b = crowded()
  const shop = b.businesses!.浄水施設
  shop.wage! *= 2
  const prior = new Map(
    Object.values(b.businesses!).map((x) => [x, x.workers!]),
  )
  recruit(b, 1)
  expect(b.labor!.switches).toBeGreaterThan(0)
  let workers = 0,
    payroll = 0,
    specialist = 0,
    hired = 0
  for (const [name, x] of Object.entries(b.businesses!)) {
    expect(prior.get(x)! - x.departures! + x.hired!).toBe(x.workers)
    workers += x.workers!
    payroll += x.workers! * x.wage!
    hired += x.hired!
    if (name !== '大学' && name !== '研究所') specialist += x.specialists!
  }
  expect(specialist).toBeLessThanOrEqual(b.academy!.engineers)
  expect(hired).toBeGreaterThanOrEqual(b.labor!.switches!)
  expect(workers).toBe(b.labor!.employed)
  expect(workers + b.labor!.searching!).toBe(b.labor!.force)
  expect(b.labor!.searching).toBeGreaterThan(0)
  expect(payroll).toBeCloseTo(b.labor!.payroll, 4)
})

it('raises offers more for profitable employers in shortage and respects safety limits', () => {
  const b = crowded()
  const x = b.businesses!.浄水施設
  x.revenue = 100
  x.profit = 50
  b.labor!.unemployment = 0
  b.labor!.staffingGapRate = 0.3
  const other = structuredClone(b)
  other.businesses!.浄水施設.profit = -50
  recruit(b, 1)
  recruit(other, 1)
  expect(x.wage).toBeGreaterThan(other.businesses!.浄水施設.wage!)
  expect(x.hours).toBe(44)
  accounts(b).safety = true
  b.labor!.unemployment = 0
  b.labor!.staffingGapRate = 0.3
  recruit(b, 1)
  expect(x.hours).toBe(42)
  b.labor!.unemployment = 0.25
  recruit(b, 5)
  expect(x.hours).toBe(32)
})

it('never transfers unqualified employees to medical jobs even under acute shortages', () => {
  const b = crowded()
  b.academy!.engineers = 0
  b.serviceDemand = b.population * 0.1
  recruit(b, 1)
  const clinic = b.businesses!.医療
  clinic.wage! *= 5
  recruit(b, 1)
  expect(clinic.openings).toBeGreaterThan(0)
  expect(clinic.hired).toBe(0)
  expect(clinic.specialists).toBe(0)
})
