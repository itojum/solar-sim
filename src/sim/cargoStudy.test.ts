import { expect, it } from 'vitest'
import {
  Deliveries,
  stage,
  study,
  Vintages,
  WageSpells,
} from '../../scripts/cargoAudit'
import { createWorld, step } from './index'
import type { Agreement } from './agreements'
import type { Base, Business } from './types'
import { factoryFor } from './factories'

it('matches partial repayments and defaults to separate draws in FIFO order', () => {
  const v = new Vintages()
  const loan = {},
    other = {}
  v.draw(loan, 1, 'inquiry', 100)
  v.draw(other, 1, 'inquiry', 5)
  v.settle(loan, 40, false)
  v.draw(loan, 2, 'confirmed', 50)
  v.settle(loan, 80, false)
  v.settle(loan, 30, true)
  expect([...v.rows.values()]).toEqual([
    {
      period: 1,
      stage: 'inquiry',
      draws: 2,
      principal: 105,
      repaid: 100,
      writtenOff: 0,
      open: 5,
    },
    {
      period: 2,
      stage: 'confirmed',
      draws: 1,
      principal: 50,
      repaid: 20,
      writtenOff: 30,
      open: 0,
    },
  ])
  expect(() => v.settle(other, 6, false)).toThrow(/Unmatched/)
})

it('separates orders from inquiries and counts only producer-owned cargo', () => {
  const i = 9,
    name = factoryFor(i)!
  const b = {
    enterpriseStock: { aboard: { 9: 2 }, transit: { 9: 0 } },
  } as unknown as Base
  const payment = { waiting: true, ordered: 0, afloat: 0, price: 10, days: 60 }
  const plan = new Map([[i, payment]])
  expect(stage(b, name)).toBe('stock')
  expect(stage(b, name, plan)).toBe('inquiry')
  payment.ordered = 5
  payment.afloat = 100
  expect(stage(b, name, plan)).toBe('confirmed')
  b.enterpriseStock!.transit![i] = 1
  expect(stage(b, name, plan)).toBe('afloat')
})

it('measures delivered quantities only against resolved contracts across closings', () => {
  const orders = new Deliveries()
  const a = {
    item: 9,
    ordered: 20,
    delivered: 0,
    inTransit: 20,
    misses: 0,
  } as Agreement
  const b = {} as Base
  orders.observe(a, b, false)
  orders.observe(a, b, false)
  expect(orders.report()[0].fill).toBeNull()
  Object.assign(a, {
    ordered: 25,
    inTransit: 5,
    delivered: 15,
    misses: 1,
    reason: '封鎖中',
  })
  orders.observe(a, b, true)
  orders.observe(a, b, true)
  expect(orders.report()[0]).toMatchObject({
    ordered: 25,
    transit: 5,
    delivered: 15,
    fill: 0.75,
    short: 1,
    blocked: 1,
    missed: 1,
  })
})

it('distinguishes wages cleared from write-offs, exits and ongoing spells', () => {
  const spells = new WageSpells()
  const shops = Array.from({ length: 4 }, () => ({ arrears: 12 }) as Business)
  for (let n = 1; n <= 6; n++) {
    for (const x of shops) spells.observe(x, n)
    spells.close(n)
  }
  shops[0].arrears = 0
  shops[1].arrears = 0
  shops[1].writtenOffWages = 12
  spells.observe(shops[3], 7)
  spells.close(7)
  expect(spells.counts).toEqual({
    cleared: 1,
    writtenOff: 1,
    exited: 1,
    open: 1,
    periods: 25,
    max: 7,
    clearedPeriods: 6,
    sixPlus: 4,
  })
})

it('observes the same simulation without storing or changing its state', () => {
  const w = createWorld(0),
    plain = createWorld(0)
  const audit = study(w)
  // With national spot books the first cargo loan can fall in the second half.
  for (let day = 0; day < 360; day++) {
    audit.step()
    step(plain)
  }
  const report = audit.report()
  expect(report.periods).toBe(12)
  expect(report.stages.all.principal).toBeGreaterThan(0)
  for (const row of report.cohorts)
    expect(row.repaid + row.open + row.writtenOff).toBeCloseTo(row.principal, 2)
  expect(JSON.stringify(w) === JSON.stringify(plain)).toBe(true)
}, 60_000)
