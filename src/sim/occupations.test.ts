import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import {
  closeOccupations,
  occupationSnapshot,
  schoolYear,
  workplace,
} from './occupations'
import { recruit } from './labor'
import { captureSkills } from './skillSnapshot'
import { exportOccupations } from './populationColumns'
import { settleAcademy } from './labs'
import { layOutWorld } from './shapes'

const sum = (a: ArrayLike<number>) => Array.from(a).reduce((n, k) => n + k, 0)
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

it('uses the same staffing, vacancies and training needs on bound and plain rows', () => {
  const w = createWorld(2026), b = w.bases.b0
  for (const name of ['情報通信', '農場']) {
    const shop = b.businesses![name]
    shop.workers = 150
    shop.openings = 310
    shop.trainedLimit = 120
    shop.specialists = 14
    shop.state = '稼働'
    b.equipment![name].levels.automation = 5
  }
  const plain = structuredClone(b)
  const input = captureSkills(w, [b], false).input
  expect(captureSkills(w, [b]).input).toEqual(input)
  for (const base of [plain, b]) {
    settleAcademy(base)
    closeOccupations(base)
  }
  expect(b.academy).toEqual(plain.academy)
  expect(exportOccupations(b.occupations!)).toEqual(plain.occupations)
  for (const name of ['情報通信', '農場'])
    expect(workplace(b, name)).toEqual(workplace(plain, name))
})
