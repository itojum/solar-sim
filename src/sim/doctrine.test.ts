import { expect, it } from 'vitest'
import { axisKeys } from '../data/values'
import { completeValues } from './core'
import { openCourses, reviewCourse } from './doctrine'
import { createWorld, step } from './index'
import type { Values } from './types'

const names = (v: Values) => openCourses(v).map((x) => x.name)
const nation = (v: Values) => {
  const w = createWorld(7)
  for (let i = 0; i < 30; i++) step(w)
  const f = w.factions.f0
  f.values = v
  delete f.course
  return { w, f }
}
const middle = Object.fromEntries(axisKeys.map((k) => [k, 48])) as Values
const hawk = { ...middle, military: 90 }
const dove = { ...middle, military: 20, welfare: 80, caution: 80 }

it('opens options on both sides of each value', () => {
  expect(names(hawk)).toEqual(['均衡財政', '小さな政府', '軍備増強'])
  expect(names(dove)).toEqual(['均衡財政', '福祉国家', '軍縮', '国家備蓄'])
  const at = (k: keyof Values, v: number) => names({ ...middle, [k]: v })
  expect(at('welfare', 90)).toContain('福祉国家')
  expect(at('welfare', 90)).not.toContain('小さな政府')
  expect(at('caution', 10)).toContain('借入拡張')
  expect(at('caution', 90)).not.toContain('借入拡張')
  expect(at('science', 90)).toContain('技術立国')
  expect(at('science', 10)).not.toContain('技術立国')
  // The further from the line, the stronger the support.
  const support = (v: number) =>
    openCourses({ ...middle, military: v }).find((x) => x.name === '軍縮')!
      .support
  expect(support(15)).toBeGreaterThan(support(35))
})

it('gives an old save the missing values once and keeps the original four', () => {
  const w = createWorld(7)
  const legacy = () => {
    const x = structuredClone(w)
    for (const f of Object.values(x.factions)) {
      const { expansion, trade, military, autonomy } = f.values
      f.values = { expansion, trade, military, autonomy } as Values
    }
    completeValues(x)
    return x
  }
  const a = legacy()
  expect(legacy()).toEqual(a)
  expect(a.rngState).toBe(w.rngState)
  for (const id in a.factions) {
    const v = a.factions[id].values
    expect(v.military).toBe(w.factions[id].values.military)
    for (const k of axisKeys) {
      expect(v[k]).toBeGreaterThanOrEqual(15)
      expect(v[k]).toBeLessThanOrEqual(95)
    }
  }
  const once = structuredClone(a)
  completeValues(a)
  expect(a).toEqual(once)
})

it('lets the same nation choose any open course and never another', () => {
  const { w, f } = nation(dove)
  const seen = new Set<string>()
  for (let i = 0; i < 80; i++) {
    delete f.course
    reviewCourse(w, f)
    seen.add(f.course!.name)
  }
  expect([...seen].sort()).toEqual([...names(dove)].sort())
})

it('keeps a course for its term even when it performs badly', () => {
  const { w, f } = nation(hawk)
  reviewCourse(w, f)
  const { name, until } = f.course!
  expect(until - w.day).toBeGreaterThanOrEqual(4 * 365)
  expect(until - w.day).toBeLessThanOrEqual(10 * 366)
  const rng = w.rngState
  f.budget!.balance = -1e9
  w.day = Math.floor(until)
  reviewCourse(w, f)
  expect(f.course).toMatchObject({ name, until })
  expect(w.rngState).toBe(rng)
  w.day++
  reviewCourse(w, f)
  expect(f.course!.until).toBeGreaterThan(until)
})

it('drops a course that a revolution or the creditors rule out', () => {
  const { w, f } = nation({ ...middle, expansion: 90, caution: 15 })
  const borrow = () => {
    f.course = { name: '借入拡張', since: w.day, until: w.day + 3000 }
  }
  borrow()
  reviewCourse(w, f)
  expect(f.course!.name).toBe('借入拡張')
  f.budget!.stress = 1
  reviewCourse(w, f)
  expect(f.course!.name).not.toBe('借入拡張')
  f.budget!.stress = 0
  borrow()
  f.values = dove
  reviewCourse(w, f)
  expect(names(dove)).toContain(f.course!.name)
  expect(w.chronicle.at(-1)!.text).toContain('財政路線')
})

it('resumes a save identically and opens one from before courses', () => {
  const w = createWorld(3)
  for (let i = 0; i < 400; i++) step(w)
  const saved = structuredClone(w),
    old = structuredClone(w)
  for (const f of Object.values(old.factions)) delete f.course
  for (let i = 0; i < 400; i++) {
    step(w)
    step(saved)
    if (i < 60) step(old)
  }
  expect(saved).toEqual(w)
  for (const f of Object.values(old.factions))
    if (!f.mergedInto) expect(names(f.values)).toContain(f.course!.name)
})
