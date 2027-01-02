import { productionMonth } from './accounts'
import { mobilityRate } from './laborPlan'
import { reviewCycle } from './rotation'
import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { dismiss } from './employment'
import { coldWorld } from './index'
import { settleEmployment } from './labor'
import type { Base } from './types'

function month(b: Base, day: number) {
  settleEmployment(b, 1, undefined, day)
  const l = b.labor!
  expect(l.force).toBe(l.employed + l.unemployed)
  const shops = Object.values(b.businesses!)
  expect(shops.reduce((n, x) => n + (x.workers ?? 0), 0)).toBe(l.employed)
  expect(shops.reduce((n, x) => n + (x.payroll ?? 0), 0)).toBeCloseTo(
    l.payroll,
    4,
  )
  return b.businesses!.浄水施設
}

it('carries fractional exits through a save and settles each date only once', () => {
  const b = coldWorld(1).bases.b0
  const x = month(b, 30)
  Object.assign(x, { workers: 2, exitRemainder: 0.99, rate: 0, state: '休止' })
  month(b, 60)
  expect(x.exitRemainder).toBeCloseTo(0.998)
  const saved = JSON.parse(JSON.stringify(b)) as Base
  b.blockade = 'f1'
  month(b, 60)
  b.blockade = undefined
  expect(x.exitRemainder).toBeCloseTo(0.998)
  month(b, 90)
  saved.blockade = 'f1'
  const restored = month(saved, 90)
  expect(restored.exitRemainder).toBeCloseTo(0.006)
  expect(restored.exitRemainder).toBe(x.exitRemainder)
  expect(restored.workers).toBe(x.workers)
})

it('keeps exhausted quotas, arrears and the salary calendar independent', () => {
  const b = coldWorld(0).bases.b0
  const x = month(b, 30)
  const plan = x.laborPlan!
  const hourly = plan.hourly
  expect(hourly).toBeGreaterThan(0)
  plan.remaining = 0
  x.workers = Math.floor(x.workers! / 2)
  month(b, 60)
  expect(x.hired).toBe(0)
  Object.assign(x, { arrears: x.payroll, delinquent: 3 })
  const debt = x.arrears
  month(b, 90)
  expect(x.quits).toBeGreaterThan(0)
  expect(x.arrears).toBe(debt)
  expect(x.hired).toBe(0)
  x.arrears = x.delinquent = 0
  month(b, 120)
  expect(plan.hiringDay).toBe(120)
  expect(plan.hourly).toBe(hourly)
  expect(plan.wageDay).toBe(30)
  month(b, 150)
  month(b, 180)
  month(b, 210)
  expect(plan.hiringDay).toBe(210)
  expect(plan.wageDay).toBe(210)
  dismiss(b, x)
  x.state = '閉鎖'
  month(b, 240)
  expect(x.laborPlan).toBeUndefined()
  expect(x.exitRemainder).toBe(0)
  x.state = '稼働'
  month(b, 270)
  expect(x.laborPlan?.hiringDay).toBe(270)
})

it('matches the live Wasm auction across a saved quarter and salary review', ({
  onTestFinished,
}) => {
  const b = coldWorld(3).bases.b0
  month(b, 30)
  const copy = JSON.parse(JSON.stringify(b)) as Base
  const wasm = testEngine()
  onTestFinished(() => setEngine(undefined))
  for (let day = 60; day <= 210; day += 30) {
    setEngine(undefined)
    month(b, day)
    setEngine(wasm)
    month(copy, day)
    expect(copy.labor).toEqual(b.labor)
    for (const [name, shop] of Object.entries(b.businesses!)) {
      const other = copy.businesses![name]
      expect(other.laborPlan).toEqual(shop.laborPlan)
      expect(other.exitRemainder).toBe(shop.exitRemainder)
      expect(other.laborPlan?.remaining ?? 0).toBeGreaterThanOrEqual(0)
    }
  }
})

it('settles identical employment with one or six month investment rotations', () => {
  const small = coldWorld(2026)
  small.day += 30
  const large = structuredClone(small)
  productionMonth(small, reviewCycle(1))
  productionMonth(large, reviewCycle(72))
  for (const b of Object.values(small.bases)) {
    const other = large.bases[b.id]
    expect(other.labor).toEqual(b.labor)
    for (const [name, shop] of Object.entries(b.businesses ?? {})) {
      expect(other.businesses![name].exitRemainder).toBe(shop.exitRemainder)
      expect(other.businesses![name].laborPlan).toEqual(shop.laborPlan)
    }
  }
})

it('budgets twelve monthly rounds of voluntary moves as three four-month rounds', () => {
  for (const surplus of [0, 0.5, 1]) {
    const annual = mobilityRate(surplus, true) * 12
    expect(annual).toBeCloseTo(0.024 + 0.096 * surplus, 12)
    expect(annual).toBeCloseTo(mobilityRate(surplus, false) * 3, 12)
  }
})

it('replans once per new shock during settlement, even across a reload', () => {
  let b = coldWorld(1).bases.b0
  b.founded = 0
  b.damage = 0
  b.blockade = undefined
  Object.assign(b.stock, b.reserves)
  const close = (day: number) => month(b, day)
  const shop = close(30)
  const lost = Math.floor(shop.workers! / 2)
  shop.workers! -= lost
  b.labor!.employed -= lost
  b.labor!.unemployed += lost
  shop.laborPlan!.remaining = 0
  b.blockade = 'f1'
  const blocked = close(60)
  expect(blocked.laborPlan?.hiringDay).toBe(60)
  expect(blocked.hired).toBeGreaterThan(0)
  blocked.laborPlan!.remaining = 0
  b = JSON.parse(JSON.stringify(b)) as Base
  const ongoing = close(90)
  expect(ongoing.laborPlan?.hiringDay).toBe(60)
  expect(ongoing.hired).toBe(0)
  b.damage = 0.25
  expect(close(120).laborPlan?.hiringDay).toBe(120)
  b.damage = 0
  expect(close(150).laborPlan?.hiringDay).toBe(120)
  b.damage = 0.3
  const plan = close(180).laborPlan!
  expect(plan.hiringDay).toBe(180)
  expect(plan.wageDay).toBe(30)
})

it('accelerates the semiannual raise only for profitable vacancies without arrears', () => {
  const b = coldWorld(2026).bases.b0
  const shop = month(b, 30)
  Object.assign(shop, {
    wage: 0.01,
    openings: 2 * shop.workers!,
    profit: 100,
    earningsTrend: 100,
    revenue: 1000,
    reserves: 1e9,
    arrears: 0,
  })
  const original = shop.laborPlan!.hourly
  const behind = structuredClone(b)
  behind.businesses!.浄水施設.arrears = 1
  const early = month(structuredClone(b), 180)
  expect(early.laborPlan!.hourly).toBe(original)
  const ordinary = month(behind, 210)
  const raised = month(b, 210)
  expect(raised.laborPlan!.hourly).toBeGreaterThan(ordinary.laborPlan!.hourly)
})

it('matches full wage quotes for protected jobs with losses and overdue pay', ({ onTestFinished }) => {
  const b = coldWorld(2026).bases.b0
  const shop = month(b, 30)
  expect(shop.laborPlan!.hourly).toBeGreaterThan(0)
  shop.laborPlan!.hourly *= 2
  const live = testEngine()
  onTestFinished(() => setEngine(undefined))
  for (const [losses, delinquent] of [[0, 0], [3, 0], [0, 2]]) {
    const site = structuredClone(b)
    Object.assign(site.businesses!.浄水施設, { losses, delinquent })
    const copy = structuredClone(site)
    setEngine(undefined)
    const actual = month(site, 60)
    setEngine(live)
    const expected = month(copy, 60)
    expect(actual.hours).toBe(expected.hours)
    expect(actual.wage).toBe(expected.wage)
    expect(actual.payroll).toBe(expected.payroll)
    expect(site.labor).toEqual(copy.labor)
  }
})
