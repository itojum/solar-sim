import { it, expect } from 'vitest'
import { createWorld, START_DAY } from './index'
import { onDuty, reviewCycle, reviewNow, reviewProduction } from './rotation'
import { renewShifts } from './labor'

it('rotates ordinary reviews with a maximum wait of six periods', () => {
  const b = createWorld(2026).bases.b0
  for (const n of [12, 13, 24, 25, 60, 72, 120]) {
    const cycle = reviewCycle(n)
    expect(cycle).toBe(Math.min(6, Math.ceil(n / 12)))
    const sites = Array.from({ length: n }, (_, i) => ({ ...b, id: 'b' + i }))
    const seen = []
    for (let m = 0; m < cycle; m++) {
      const selected = sites.filter((site) =>
        onDuty(site, START_DAY + 30 * m, cycle),
      )
      expect(selected.length).toBeLessThanOrEqual(Math.ceil(n / cycle))
      seen.push(...selected)
    }
    expect(seen).toHaveLength(n)
    expect(new Set(seen).size).toBe(n)
  }
})

it('reopens reviews immediately on shortages and at new sites', () => {
  const b = createWorld(2026).bases.b0
  const day = START_DAY + 390
  Object.assign(b.stock, b.reserves)
  b.damage = 0
  expect(reviewNow(b, day, 3)).toBe(false)
  b.stock.water = 0
  expect(reviewNow(b, day, 3)).toBe(true)
  b.stock.water = b.reserves.water
  b.founded = day - 30
  expect(reviewNow(b, day, 3)).toBe(true)
})

it('pays current employees only and clears last period flows on renewal', () => {
  const b = createWorld(2026).bases.b0
  const l = b.labor!
  const shops = Object.values(b.businesses!)
  const x = shops.find((s) => s.workers)!
  x.state = '閉鎖'
  x.hired = 10
  x.reinvested = 15
  b.incomeRate = 0.11
  renewShifts(b, l.automation)
  expect(b.labor).toBe(l)
  expect(x.payroll).toBe(0)
  expect(x.hired).toBe(0)
  expect(x.reinvested).toBe(0)
  expect(l.payroll).toBeGreaterThan(0)
  expect(l.payroll).toBe(
    shops.reduce((sum, s) => sum + (s.workers ?? 0) * (s.wage ?? 0), 0),
  )
  expect(l.incomeTax).toBe(l.payroll * 0.11)
})

it('shares one quarterly review and responds to emergencies at any port', () => {
  const day = START_DAY + 720
  const b = createWorld(2026).bases.b0
  b.economyTier = 'city'
  b.founded = START_DAY
  b.criticalMonths = 0
  const other = { ...b, id: 'b4' }
  for (const sites of [[b], [b, other], [other, b]]) {
    expect([0, 30, 60, 90].map(t => reviewProduction(sites, day + t)))
      .toEqual([true, false, false, true])
  }
  other.blockade = 'f1'
  expect(reviewProduction([b, other], day + 30)).toBe(true)
  b.economyTier = 'outpost'
  expect(reviewProduction([b], day + 30)).toBe(true)
})
