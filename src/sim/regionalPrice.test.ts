import { expect, it } from 'vitest'
import { createWorld } from './index'
import { regionalPrice } from './regionalPrice'

it('uses observed local costs, keeping the final transport leg out of the anchor', () => {
  const p = createWorld(0).bases.b0.plant!
  p.stock[3] = 100
  p.unitCost![3] = 7
  p.stockFreight = []
  p.stockFreight[3] = 2
  p.lastBasicCost = [0, 0, 0, 5, 0]
  expect(regionalPrice(p, 3, 11, 5, 1)).toBeCloseTo(12)
  p.lastBasicCost[3] = 2
  expect(regionalPrice(p, 3, 11, 5, 1)).toBeCloseTo(11.4)
  delete p.lastBasicCost
  expect(regionalPrice(p, 3, 11, 5, 1)).toBe(11)
})
