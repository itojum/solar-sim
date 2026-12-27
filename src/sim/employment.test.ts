import { resizeAcademy } from './labs'
import { it, expect } from 'vitest'
import { coldWorld, createWorld, step } from './index'
import { reconcileWorkforce, recruit, renewShifts } from './labor'
import { specialistShare, employmentProtected } from './employment'
import { reviewClosures } from './business'
import { laborEfficiency } from './staffingFactor'
it('keeps payroll, freezes hiring and reduces excess staff only through attrition in mature cities', () => {
  const b = coldWorld(2026).bases.b0
  recruit(b, 1)
  const x = b.businesses!.採掘場,
    before = x.workers!
  x.rate = 0
  x.state = '休止'
  reconcileWorkforce(b)
  expect(x.workers).toBe(before)
  expect(x.openings).toBe(0)
  recruit(b, 1)
  expect(x.workers).toBe(before - Math.floor(before * 0.012))
  expect(x.hired).toBe(0)
  expect(x.payroll).toBeGreaterThan(0)
  expect(laborEfficiency(b, '採掘場')).toBe(0)
  const count = x.workers!
  for (let i = 0; i < 12; i++) recruit(b, 1)
  expect(x.workers).toBeLessThan(count)
  expect(x.workers).toBeGreaterThan(0.8 * count)
  b.kind = 'colony'
  b.status = 'stable'
  b.academy!.education = 0.75
  expect(employmentProtected(b)).toBe(true)
  b.population = 100
  expect(employmentProtected(b)).toBe(false)
})
it('turns closure into immediate unemployment without clawing back earned wages or firing twice', () => {
  const w = createWorld(77),
    b = w.bases.b0
  // Enough engineers, so that no plant goes without specialists.
  b.academy!.engineers *= 2
  Object.assign(b.businesses!.造船所, { state: '稼働', rate: 1, losses: 0 })
  recruit(b, 1)
  const x = b.businesses!.造船所,
    l = b.labor!
  const n = x.workers!,
    unemployed = l.unemployed,
    pay = l.payroll
  expect(n).toBeGreaterThan(0)
  Object.assign(x, { state: '休止', reserves: 0, losses: 24 })
  w.hearings = { [w.day]: [{ baseId: b.id, name: '造船所' }] }
  reviewClosures(w)
  expect(x.state).toBe('閉鎖')
  expect(x.workers).toBe(0)
  expect(x.dismissed).toBe(n)
  expect(l.unemployed).toBe(unemployed + n)
  expect(l.payroll).toBe(pay)
  reconcileWorkforce(b)
  expect(l.unemployed).toBe(unemployed + n)
  // A month without recruitment must not erase the last closure.
  const saved = JSON.parse(JSON.stringify(b)) as typeof b
  renewShifts(saved, 1)
  expect(saved.businesses!.造船所.dismissed).toBe(n)
  expect(saved.businesses!.造船所.workers).toBe(0)
  recruit(saved, 1)
  expect(saved.businesses!.造船所.dismissed).toBe(n)
})
it('shares credentials across professional facilities and keeps general jobs accessible', () => {
  const w = createWorld(2026),
    b = w.bases.b0
  for (let i = 0; i < 90; i++) step(w)
  expect(specialistShare('医療')).toBeGreaterThan(0)
  expect(specialistShare('商業・生活支援')).toBe(0)
  let total = 0
  for (const [name, x] of Object.entries(b.businesses!))
    if (name !== '大学' && name !== '研究所') total += x.specialists ?? 0
  expect(total).toBeLessThanOrEqual(b.academy!.engineers)
  b.academy!.engineers = 0
  // No graduates from the previous close may replenish this empty pool.
  b.serviceMarket!['教育・職業訓練'].served = 0
  recruit(b, 1)
  expect(b.businesses!.医療.specialists).toBe(0)
  expect(b.businesses!.医療.hired).toBe(0)
  expect(b.businesses!.浄水施設.workers).toBeGreaterThan(0)
})

it('reconciles professional headcounts after population loss without cutting earned pay', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  for (let i = 0; i < 30; i++) step(w)
  const a = b.academy!
  const l = b.labor!
  const paid = l.payroll
  const school = b.businesses!.大学.specialists
  const total = () =>
    Object.entries(b.businesses!).reduce(
      (sum, [name, x]) =>
        sum + (['大学', '研究所'].includes(name) ? 0 : (x.specialists ?? 0)),
      0,
    )
  expect(total()).toBeGreaterThan(0)
  resizeAcademy(b, Math.floor(a.force / 10))
  expect(total()).toBe(a.engineers)
  expect(b.businesses!.大学.specialists).toBe(school)
  expect(l.payroll).toBe(paid)
})

it('loses workers and working time even between reviews, then lifts the strike on payment', () => {
  const b = coldWorld(42).bases.b0
  recruit(b, 1)
  const x = b.businesses!.浄水施設
  const prior = x.workers!,
    idle = b.labor!.unemployed
  Object.assign(x, { arrears: x.payroll, delinquent: 3 })
  renewShifts(b, 1)
  expect(x.quits).toBe(Math.floor(prior * 0.06))
  expect(x.workers).toBe(prior - x.quits!)
  expect(b.labor!.unemployed).toBe(idle + x.quits!)
  expect(x.payroll).toBeCloseTo(x.workers! * x.wage!)
  const struck = laborEfficiency(b, '浄水施設')
  x.arrears = x.delinquent = 0
  renewShifts(b, 1)
  expect(x.strike).toBe(0)
  expect(x.quits).toBe(0)
  expect(struck).toBeCloseTo(laborEfficiency(b, '浄水施設') * 0.6)
})
it('freezes recruitment even for a water shortage and releases persistent surplus staff', () => {
  const b = coldWorld(42).bases.b0
  recruit(b, 1)
  const x = b.businesses!.浄水施設
  b.stock.water = 0
  Object.assign(x, { arrears: x.payroll, delinquent: 3 })
  recruit(b, 1)
  expect(x.hired).toBe(0)
  expect(x.quits).toBeGreaterThan(0)
  expect(b.labor!.searching).toBeGreaterThanOrEqual(x.quits!)
  Object.assign(x, { rate: 0, state: '休止' })
  recruit(b, 1)
  expect(x.dismissed).toBeGreaterThan(0)
  expect(x.workers).toBeGreaterThan(0)
})
