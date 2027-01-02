import { expect, it } from 'vitest'
import { setEngine } from '../wasm/engine'
import { testEngine } from '../test/wasm'
import { coldWorld, START_DAY } from './index'
import { settleEmployment } from './labor'
import { layOutBase } from './shapes'
import { economyTier, methodPeriod, reviewEmployment } from './smallEconomy'
import type { Base } from './types'

it('keeps the previous tier through temporary population dips and through a save', () => {
  let b = { kind: 'colony', id: 'b0' } as Base
  for (const [population, tier] of [
    [15000, 'outpost'], [20000, 'colony'], [16000, 'colony'],
    [15999, 'outpost'], [19000, 'outpost'], [100000, 'city'],
    [80000, 'city'], [79999, 'colony'], [15000, 'outpost'],
  ] as const) {
    b.population = population
    b.economyTier = economyTier(b)
    expect(b.economyTier).toBe(tier)
    b = layOutBase(JSON.parse(JSON.stringify(b)))
    expect(b.economyTier).toBe(tier)
  }
  b.unmanned = true
  expect(economyTier(b)).toBe('mine')
})

it('staggers normal matching and reopens on changes, shocks and missing history', () => {
  for (const [population, expected] of [[15000, 2], [30000, 3], [100000, 6]]) {
    const b = { id: 'b2', kind: 'colony', population, labor: {} } as Base
    expect(reviewEmployment(b, START_DAY, 0)).toBe(true)
    let count = 0
    for (let i = 1; i <= 6; i++) {
      const day = START_DAY + 30 * i
      b.labor!.settledDay = day - 30
      if (reviewEmployment(b, day, 0)) count++
      expect(reviewEmployment(b, day, 16)).toBe(true)
    }
    expect(count).toBe(expected)
    expect(methodPeriod(b)).toBe(population < 20000 ? 6 : 3)
    b.labor!.emergencyReasons = 16
    expect(methodPeriod(b)).toBe(3)
  }
})

it('renews actual payroll and fractional exits in TS and Wasm without writing off debts', ({ onTestFinished }) => {
  const b = coldWorld(0).bases.b0
  b.kind = 'colony'
  b.status = 'stable'
  b.founded = START_DAY - 600
  b.population = 19000
  b.damage = 0
  Object.assign(b.stock, b.reserves)
  settleEmployment(b, 1, undefined, START_DAY)
  const x = Object.values(b.businesses!).find(s => (s.workers ?? 0) > 5)!
  x.arrears = 1
  x.exitRemainder = 0.99
  const prior = x.workers!
  const copy = structuredClone(b)
  const live = testEngine()
  onTestFinished(() => setEngine(undefined))
  for (const site of [b, copy]) {
    setEngine(site === b ? undefined : live)
    const labor = site.labor!
    settleEmployment(site, 1, undefined, START_DAY + 30)
    expect(site.labor).toBe(labor)
    const jobs = Object.values(site.businesses!)
    expect(jobs.reduce((n, s) => n + (s.workers ?? 0), 0)).toBe(labor.employed)
    expect(jobs.reduce((n, s) => n + (s.payroll ?? 0), 0)).toBeCloseTo(labor.payroll)
    expect(jobs.some(s => s.hired)).toBe(false)
    expect(labor.force).toBe(labor.employed + labor.unemployed)
  }
  expect(x.workers).toBe(prior - Math.floor(prior * 0.004 + 0.99))
  expect(x.arrears).toBe(1)
  expect(copy.labor).toEqual(b.labor)
})

it('ignores missing life support on a mine but responds to lost power', () => {
  const b = coldWorld(0).bases.b0
  b.unmanned = true
  b.damage = 0
  b.stock.energy = b.reserves.energy = 100
  b.stock.food = b.stock.water = 0
  b.economyTier = economyTier(b)
  b.labor = { settledDay: START_DAY, emergencyReasons: 16 } as Base['labor']
  expect(reviewEmployment(b, START_DAY + 30, 16)).toBe(false)
  expect(methodPeriod(b)).toBe(6)
  b.stock.energy = 0
  expect(reviewEmployment(b, START_DAY + 30, 16)).toBe(true)
  expect(methodPeriod(b)).toBe(3)
})
