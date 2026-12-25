import { expect, it } from 'vitest'
import { candidates } from './picking'
const mars = { id: 'mars', x: 100, y: 100, r: 0.01 }
const earth = { id: 'earth', x: 104, y: 103, r: 0.02 }
it('keeps a subpixel body clickable with mouse and touch', () => {
  expect(candidates([mars], 118, 100)).toEqual(['mars'])
  expect(candidates([mars], 123, 100, true)).toEqual(['mars'])
  expect(candidates([mars], 125, 100, true)).toEqual([])
})
it('returns overlapping bodies in nearest-first order', () => {
  expect(candidates([mars, earth], 104, 103)).toEqual(['earth', 'mars'])
  expect(candidates([mars, { ...earth, x: 116 }], 100, 100)).toEqual(['mars'])
})
it('matches the actual label rectangle without stealing clicks above it', () => {
  const label = { ...mars, y: 130, r: 40, labelHeight: 30 }
  expect(candidates([label, earth], 104, 103)).toEqual(['earth'])
  expect(candidates([label, earth], 138, 142)).toEqual(['mars'])
})
