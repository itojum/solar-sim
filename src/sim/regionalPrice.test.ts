import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { mixProduction, receiveCost } from './costing'
import { regionalPrice } from './regionalPrice'

it('prices scarcity and surplus against the last observed cost without an import history', () => {
  const p = coldWorld(0).bases.b0.plant!
  p.target[3] = 100
  p.price[3] = 0
  p.lastBasicCost = [0, 0, 0, 5, 0]
  p.stock[3] = 100
  const normal = regionalPrice(p, 3, 5)
  p.stock[3] = 50
  expect(regionalPrice(p, 3, 5)).toBeGreaterThan(normal)
  p.stock[3] = 150
  expect(regionalPrice(p, 3, 5)).toBeLessThan(normal)
  p.lastBasicCost[3] = 9
  p.stock[3] = 100
  expect(regionalPrice(p, 3, 5)).toBeGreaterThan(normal)
})

it('weights accepted invoices by stock and charges the final leg once across closings', () => {
  const b = coldWorld(0).bases.b0
  const p = b.plant!
  p.price[3] = 0
  p.target[3] = p.stock[3] = b.stock.food = 100
  receiveCost(b, 3, 50, 150, 50, 20)
  expect(regionalPrice(p, 3, 5)).toBeCloseTo(4)
  p.price[3] = 4
  p.freight = p.stockFreight!.slice()
  expect(regionalPrice(structuredClone(p), 3, 5)).toBeCloseTo(4)
  mixProduction(p, 3, 100, 100)
  expect(p.deliveries![3]).toEqual({ share: 0.25, net: 0.5 })
  expect(p.stockFreight![3]).toBeCloseTo(0.25)
  mixProduction(p, 3, 0, 10)
  expect(p.deliveries![3]!.share).toBe(0)
})

it('uses production cost for 50% of the local quote at target stock', () => {
  const p = coldWorld(0).bases.b0.plant!
  p.target[3] = p.stock[3] = 100
  p.price[3] = 0
  p.lastBasicCost = [0, 0, 0, 2, 0]
  expect(regionalPrice(p, 3, 10)).toBeCloseTo(6)
  p.lastBasicCost = undefined
  expect(regionalPrice(p, 3, 10)).toBeCloseTo(10)
})
