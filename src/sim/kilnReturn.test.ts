import { expect, it } from 'vitest'
import { createWorld } from './index'
import { chooseBuildMethod } from './products'

it('keeps a working kiln when cheap sintering would breach the power reserve, and can return to steel', () => {
  const w = createWorld(168)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  const p = b.plant!
  b.equipment = undefined
  f.tech.terraform = 1
  b.buildMethod = 0
  p.price.fill(1)
  p.price[33] = 15
  p.price[15] = 12
  p.price[2] = 0.1
  p.made.fill(0)
  p.stock.fill(1000)
  p.stock[33] = 0
  p.target[33] = 100
  p.useTrend![33] = 100
  const free = [0, 1000, 200, 0, 0]
  chooseBuildMethod(b, f, free)
  expect(b.buildMethod).toBe(0)
  free[2] = 5000
  chooseBuildMethod(b, f, free)
  expect(b.buildMethod).toBe(1)
  free[2] = 200
  chooseBuildMethod(b, f, free)
  expect(b.buildMethod).toBe(0)
  expect(free[2]).toBe(200)
  p.stock[15] = 0
  free[2] = 0
  chooseBuildMethod(b, f, free)
  expect(b.buildMethod).toBe(0)
})
