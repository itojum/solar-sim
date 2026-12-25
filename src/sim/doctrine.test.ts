import { expect, it } from 'vitest'
import { axisKeys } from '../data/values'
import { addPerson, completeValues, retire } from './core'
import { openCourses, reviewCourse, reviewGovernment } from './doctrine'
import { openRegimes, regimes, type RegimeName } from './government'
import { createWorld, intervene, step } from './index'
import type { Values } from './types'

const names = (v: Values) => openCourses(v).map((x) => x.name)
const nation = (v: Values) => {
  const w = createWorld(7)
  for (let i = 0; i < 30; i++) step(w)
  const f = w.factions.f0
  f.values = v
  f.government = { name: '民主制', since: w.day }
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
      delete f.government
    }
    completeValues(x)
    return x
  }
  const a = legacy()
  expect(legacy()).toEqual(a)
  expect(a.rngState).toBe(w.rngState)
  for (const id in a.factions) {
    const v = a.factions[id].values
    expect(openRegimes(v).map((x) => x.name)).toContain(
      a.factions[id].government!.name,
    )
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
  expect(until - w.day).toBeGreaterThanOrEqual(3 * 365)
  expect(until - w.day).toBeLessThanOrEqual(5 * 366)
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
    if (!f.mergedInto)
      expect(
        openCourses(f.values, f.government!.name).map((x) => x.name),
      ).toContain(f.course!.name)
})

it('offers every nation a form of rule that fits its character', () => {
  const rules = (v: Partial<Values>) =>
    openRegimes({ ...middle, ...v }).map((x) => x.name)
  expect(rules({ control: 15 })).toEqual(['民主制'])
  expect(rules({ control: 95, science: 90 })).toEqual(['一党制'])
  expect(rules({ control: 80, military: 90, science: 90 })).toEqual([
    '一党制',
    '軍事政権',
  ])
  for (let v = 0; v <= 100; v++)
    expect(rules({ control: v, science: 90 }).length).toBeGreaterThan(0)
})

it('changes the term and the options with the form of rule', () => {
  const { w, f } = nation(dove)
  const under = (name: RegimeName) => {
    f.government = { name, since: w.day }
    delete f.course
    reviewCourse(w, f)
    return (f.course!.until - w.day) / 365.2425
  }
  for (const name of ['民主制', '寡頭制', '一党制', '軍事政権'] as const) {
    const years = under(name)
    expect(years).toBeGreaterThanOrEqual(regimes[name].term[0] - 1e-9)
    expect(years).toBeLessThanOrEqual(regimes[name].term[1] + 1e-9)
  }
  const at = (v: Values, rule: RegimeName) =>
    openCourses(v, rule).map((x) => x.name)
  expect(at(dove, '民主制')).toContain('福祉国家')
  expect(at(dove, '寡頭制')).not.toContain('福祉国家')
  expect(at(dove, '軍事政権')).toContain('軍備増強')
  expect(at(dove, '軍事政権')).not.toContain('軍縮')
})

it('holds a royal course until the ruler dies', () => {
  const { w, f } = nation(dove)
  f.government = { name: '君主制', since: w.day }
  for (const id of w.activePeople) w.people[id].role = '発明家'
  const p = addPerson(w, f, '指導者')
  delete f.course
  reviewCourse(w, f)
  const reign = f.course!
  expect(reign).toMatchObject({ ruler: p.id })
  w.day += 7000
  reviewCourse(w, f)
  expect(f.course).toBe(reign)
  retire(w, p.id)
  reviewCourse(w, f)
  expect(f.course).not.toBe(reign)
  expect(f.course!.ruler).toBeUndefined()
})

it('topples a system only under lasting discontent or a coup', () => {
  const { w, f } = nation({ ...middle, control: 55, trade: 80 })
  const homes = Object.values(w.bases).filter((b) => b.ownerId === f.id)
  const before = f.government!
  const anger = (n: number, years: number) => {
    for (const b of homes) b.unrest = n
    before.since = w.day - years * 366
    const rng = w.rngState
    for (let i = 0; i < 600 && f.government === before; i++)
      reviewGovernment(w, f, homes)
    return w.rngState !== rng
  }
  expect(anger(35, 50)).toBe(false)
  expect(anger(95, 2)).toBe(false)
  anger(95, 50)
  expect(f.government!.name).not.toBe('民主制')
  expect(w.chronicle.some((e) => e.text.includes('の政体が'))).toBe(true)
  intervene(w, { kind: 'coup', target: f.id })
  expect(openRegimes(f.values).map((x) => x.name)).toContain(f.government!.name)
})
