import { expect, it } from 'vitest'
import { cooperative, productionShare, refreshCapacity, splitLot } from './plots'
import { adjustPower, modeCapacity, powerRatio, powerShare, reviewModes } from './operatorMode'

it('shares one physical order across operators with different energy costs', () => {
  const p = cooperative(15)
  splitLot(p, '', 'a', 2)
  splitLot(p, '', 'b', 2)
  const [coop, a, b] = p.lots
  a.result = -1
  b.result = 2
  reviewModes(p, false)
  expect(p.lots.map(l => l.method)).toEqual(['標準', '省電力', '標準'])
  expect(modeCapacity(p)).toBeCloseTo(0.96)
  expect(productionShare(p, a)).toBeCloseTo(1.6 / 9.6)
  expect(powerRatio(p)).toBeCloseTo((8 + 1.6 * 0.85) / 9.6)
  const original: [number, number][] = [[2, 10], [5, 3]]
  const recipe = adjustPower(original, powerRatio(p))
  expect(recipe[0][1]).toBeCloseTo(9.75)
  expect(original[0][1]).toBe(10)
  expect(recipe[1][1]).toBe(3)
  expect(p.lots.reduce((sum, l) => sum + productionShare(p, l) * powerShare(p, l), 0)).toBeCloseTo(1)
  expect(powerRatio(JSON.parse(JSON.stringify(p)))).toBe(powerRatio(p))
  a.stopped = true
  refreshCapacity(p)
  expect(modeCapacity(p)).toBeCloseTo(0.8)
  expect(powerRatio(p)).toBe(1)
  coop.result = -1
  reviewModes(p, true)
  expect(coop.method).toBe('省電力')
  splitLot(p, 'a', '', 2)
  splitLot(p, 'b', '', 2)
  reviewModes(p, true)
  expect(coop.method).toBeUndefined()
  expect(modeCapacity(p)).toBe(1)
})
