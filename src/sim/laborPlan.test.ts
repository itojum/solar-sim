import { productionMonth } from './accounts'
import { reviewCycle } from './rotation'
import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { dismiss } from './employment'
import { coldWorld } from './index'
import { settleEmployment } from './labor'
import type { Base } from './types'

function month(b: Base, day: number, emergency = false) {
  settleEmployment(b, 1, undefined, day, emergency)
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
  month(b, 60, true)
  expect(x.exitRemainder).toBeCloseTo(0.998)
  month(b, 90)
  const restored = month(saved, 90, true)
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
