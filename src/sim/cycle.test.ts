import { expect, it } from 'vitest'
import { newCycle, observeCycle } from './cycle'
it('records thresholds once and waits for the original peak', () => {
  const c = newCycle()
  function sample(n: number, count = 12) {
    return Array.from({ length: count }, () => observeCycle(c, n)).filter(
      Boolean,
    )
  }
  expect(sample(100)).toEqual([])
  expect(sample(90)).toEqual(['不況'])
  expect(sample(70)).toEqual(['経済崩壊'])
  expect(sample(85, 80)).toEqual([])
  expect(sample(100)).toEqual(['景気回復'])
  expect(c.collapses).toBe(1)
})
it('never escalates a slow decline using a peak older than sixty periods', () => {
  const c = newCycle()
  for (let m = 0; m < 220; m++) observeCycle(c, 100 - m * 0.18)
  expect(c.level).toBe(1)
  expect(c.collapses).toBe(0)
})
