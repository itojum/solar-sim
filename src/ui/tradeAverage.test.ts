import { expect, it } from 'vitest'
import { tradeAverage } from './tradeAverage'
it('averages consecutive settlements without bridging missing years', () => {
  const rows = Array.from({ length: 13 }, (_, i) => ({
    day: 30 * (i + 1),
    value: [i === 0 ? 120 : 0, 5, i === 0 ? 115 : -5],
  }))
  expect(tradeAverage(rows)).toEqual([
    { day: 360, value: [10, 5, 5] },
    { day: 390, value: [0, 5, -5] },
  ])
  rows.splice(4, 1)
  expect(tradeAverage(rows)).toEqual([])
})
