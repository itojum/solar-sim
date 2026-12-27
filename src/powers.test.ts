import { expect, it } from 'vitest'
import { cube, fourthPower, realPower, threeHalves } from './powers'

it('preserves boundaries for empty stocks, zero experience and unchanged ratios', () => {
  expect(realPower(0, 0)).toBe(1)
  expect(realPower(0, 0.35)).toBe(0)
  expect(realPower(1, -0.32)).toBe(1)
  expect(realPower(0.3, 1)).toBe(0.3)
  expect(realPower(0.3, -0.32)).toBe(1.4700130780508474)
})

it('keeps the power laws within floating point precision', () => {
  for (const x of [0.002, 0.3, 0.999, 1, 2, 550, 1e8]) {
    for (const y of [-0.32, 0.6, 0.86, 1.5]) {
      expect(Math.abs(realPower(x, y) / x ** y - 1)).toBeLessThan(1e-14)
    }
    expect(cube(x)).toBe(x * x * x)
    expect(fourthPower(x)).toBe(x * x * (x * x))
    expect(threeHalves(x)).toBe(x * Math.sqrt(x))
  }
})
