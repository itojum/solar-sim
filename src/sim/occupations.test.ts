import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import {
  closeOccupations,
  occupationSnapshot,
  schoolYear,
  workplace,
} from './occupations'
import { recruit } from './labor'
import { layOutWorld } from './shapes'

const sum = (a: number[]) => a.reduce((n, k) => n + k, 0)
it.each([2026, 0])(
  'balances people, qualifications, salaries and jobseekers after a change in demand (%i)',
  (seed) => {
    const w = createWorld(seed)
    const b = w.bases.b0
    for (let i = 0; i < 30; i++) step(w)
    closeOccupations(b)
    const l = b.labor!,
      o = b.occupations!
    expect(sum(o.employed)).toBe(l.employed)
    expect(sum(o.education)).toBe(l.force)
    expect(sum(o.seeking)).toBeLessThanOrEqual(l.unemployed)
    expect(sum(workplace(b, '農場'))).toBe(b.businesses!.農場.workers)
    expect(sum(occupationSnapshot(w).earth)).toBeGreaterThan(l.employed)
    const before = o.secondary
    schoolYear(b)
    expect(o.secondary).toBeGreaterThanOrEqual(before)
  },
)
it('keeps workers in their original jobs when migrating an older save and constrains skilled shifts', () => {
  const w = createWorld(2026),
    b = w.bases.b0
  const before = structuredClone(b.labor)
  delete b.occupations
  closeOccupations(b)
  expect(b.labor).toEqual(before)
  b.academy!.skilled = 0
  b.academy!.engineers = 0
  b.serviceMarket!['教育・職業訓練'].served = 0
  recruit(b, 1)
  closeOccupations(b)
  expect(sum(b.occupations!.mismatch)).toBeGreaterThan(0)
})
it('resumes before a quarterly training review with identical job totals', () => {
  const w = createWorld(0)
  for (let i = 0; i < 89; i++) step(w)
  const copy = JSON.parse(JSON.stringify(w))
  layOutWorld(copy)
  step(w)
  step(copy)
  expect(occupationSnapshot(w)).toEqual(occupationSnapshot(copy))
})

it('loses schooling through unserved entering cohorts, not on the whole workforce', () => {
  const b = createWorld(168).bases.b0
  closeOccupations(b)
  const o = b.occupations!
  const m = b.serviceMarket!['教育・職業訓練']
  m.need = 100
  m.served = 0
  o.secondary = 1
  o.primary = 0
  schoolYear(b)
  expect(o.secondary).toBeLessThan(1)
  expect(o.secondary).toBeGreaterThan(0.9)
  const before = o.secondary
  b.demography!.ages = Array(21).fill(0)
  b.demography!.ages[5] = 1
  schoolYear(b)
  expect(o.secondary).toBe(before)
})

it('counts only sustainable vacancies within the remaining hiring plan', () => {
  const b = createWorld(2026).bases.b0
  const x = b.businesses!.農場
  b.businesses = { 農場: x }
  Object.assign(x, {
    state: '稼働', workers: 90, openings: 150, wage: 10,
    reserves: 100000, profit: 150, earningsTrend: 109, arrears: 0,
    laborPlan: { remaining: 30, hourly: 0.25, wageDay: 0, hiringDay: 0 },
  })
  const count = () => {
    closeOccupations(b)
    return sum(b.occupations!.vacancies)
  }
  expect(count()).toBe(10)
  expect(b.labor!.vacancyRate).toBe(0.1)
  expect(b.occupations!.staffingGap).toBe(60)
  expect(b.occupations!.positions).toBe(150)
  x.profit = 50
  expect(count()).toBe(5)
  x.laborPlan!.remaining = 3
  expect(count()).toBe(3)
  x.arrears = 1
  expect(count()).toBe(0)
  x.arrears = 0
  x.profit = -1
  expect(count()).toBe(0)
  expect(x.openings).toBe(150)
  expect(x.reserves).toBe(100000)
  expect(x.laborPlan!.remaining).toBe(3)
})

it('migrates the old staffing signal without repeating jobseeker flows', () => {
  const w = createWorld(0)
  for (let i = 0; i < 30; i++) step(w)
  const restored = JSON.parse(JSON.stringify(w)) as typeof w
  const b = restored.bases.b0
  const l = b.labor!
  l.vacancyRate = l.staffingGapRate
  delete l.staffingGapRate
  const o = b.occupations!
  Reflect.deleteProperty(o, 'positions')
  Reflect.deleteProperty(o, 'staffingGap')
  o.vacancies.fill(0)
  layOutWorld(restored)
  expect(restored.bases.b0.labor).toEqual(w.bases.b0.labor)
  expect(restored.bases.b0.occupations).toEqual(w.bases.b0.occupations)
  for (let i = 0; i < 30; i++) {
    step(w)
    step(restored)
  }
  for (const f of Object.values(w.factions)) {
    expect(restored.factions[f.id].accounts?.gdp).toBe(f.accounts?.gdp)
    expect(restored.factions[f.id].accounts?.real).toBe(f.accounts?.real)
  }
})
