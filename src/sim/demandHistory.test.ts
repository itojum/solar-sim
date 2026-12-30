import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { demandFor, estimateHistory, historyOf } from './demandHistory'
import { forecastUse } from './planning'
import { productionAreas } from './baseIndex'

it('plans from immutable prior use without committing current orders or consuming stock', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  const p = b.plant!
  const i = 28
  p.useTrend = Array(40).fill(100)
  p.used[i] = 150
  const history = historyOf([b])!
  const original = structuredClone(p)
  estimateHistory(history)
  expect(history.next[i - 5]).toBe(116)
  expect(p).toEqual(original)
  for (const baseline of [0, 60, 200]) {
    for (const use of [150, 0, 300]) {
      const a = structuredClone(p)
      a.used[i] = use
      const direct = structuredClone(a)
      expect(forecastUse(a, i, baseline, false, history))
        .toBe(forecastUse(direct, i, baseline, false))
      expect(a.useTrend).toEqual(direct.useTrend)
    }
  }
})

it('matches an unplanned closing when restored mid-period', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 29; i++) step(w)
  const copy = structuredClone(w)
  const first = productionAreas(w)[0][0]
  step(w)
  expect(demandFor(w, first)).toBeDefined()
  step(copy)
  expect(demandFor(copy, copy.bases[first.id])).toBeUndefined()
  expect(copy.rngState).toBe(w.rngState)
  expect(copy).toEqual(w)
})
