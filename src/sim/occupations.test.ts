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
