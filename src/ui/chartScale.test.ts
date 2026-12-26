import { expect, it } from 'vitest'
import {
  changeOver,
  coverage,
  dayLabels,
  dayTicks,
  squeezed,
  valueRange,
} from './chartScale'
import { YEAR } from '../sim/core'

it('starts at zero unless the closer view is chosen, and says when it does not', () => {
  const full = valueRange(82e8, 88e8, 240, false)
  expect(full.min).toBe(0)
  expect(full.cut).toBe(false)
  expect(full.max).toBeGreaterThanOrEqual(88e8)
  const near = valueRange(82e8, 88e8, 240, true)
  expect(near.min).toBeGreaterThan(0)
  expect(near.min).toBeLessThanOrEqual(82e8)
  expect(near.cut).toBe(true)
  // A signed series always keeps its zero line.
  expect(valueRange(-3, 5, 240, true).ticks).toContain(0)
  expect(valueRange(-3, 5, 240, true).cut).toBe(false)
  expect(squeezed(82, 88)).toBe(true)
  expect(squeezed(0, 88)).toBe(false)
})
it('always yields a short, increasing list of ticks', () => {
  for (const [low, high] of [
    [0, 0],
    [100, 100],
    [100, 100 + 1e-13],
    [1.3e14, 1.3e14 + 0.02],
    [-1e-250, 1e-250],
    [-7, -7],
    [3, 9e15],
    [Infinity, -Infinity],
  ])
    for (const zoom of [true, false]) {
      const { ticks, min, max } = valueRange(low, high, 240, zoom)
      expect(ticks.length).toBeGreaterThan(1)
      expect(ticks.length).toBeLessThan(12)
      expect(max).toBeGreaterThan(min)
      ticks.slice(1).forEach((t, i) => expect(t).toBeGreaterThan(ticks[i]))
    }
  expect(valueRange(0, 2, 240, false, true).ticks.every(Number.isInteger)).toBe(
    true,
  )
})
it('labels both ends of the time axis with a full date', () => {
  const ticks = dayTicks(9862, 9862 + 7 * YEAR, 900)
  const labels = dayLabels(ticks)
  expect(labels[0]).toMatch(/^\d{4}\.\d\d\.\d\d$/)
  expect(labels.at(-1)).toMatch(/^\d{4}\.\d\d\.\d\d$/)
  expect(labels.slice(1, -1).some((l) => l.endsWith('年'))).toBe(true)
})
it('reports a period the records do not fill', () => {
  expect(coverage(0, 3 * YEAR, 50).short).toContain('50年のうち記録は3年分')
  expect(coverage(0, 50 * YEAR, 50).short).toBeUndefined()
  expect(coverage(0, 3 * YEAR, 0).short).toBeUndefined()
})
it('measures change from the first to the last known value', () => {
  expect(changeOver([0, 30, 60], [null, 100, 110])).toMatchObject({
    delta: 10,
    from: 30,
  })
  // A rate across a sign change would mislead.
  expect(changeOver([0, 30], [-5, 5])?.rate).toBeUndefined()
  expect(changeOver([0], [1])).toBeUndefined()
})
