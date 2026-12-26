import { expect, it } from 'vitest'
import { createWorld, intervene } from './index'

it('keeps food above target and refills depleted stores after an upgrade', () => {
  const w = createWorld(2026),
    b = w.bases.b0
  const amount = b.reserves.food * 1.5
  b.stock.food = amount
  const farm = b.facilities[3].level
  const discover = () =>
    intervene(w, { kind: 'discovery', resource: 'food', target: b.id })
  discover()
  expect(b.stock.food).toBe(amount)
  expect(b.facilities[3].level).toBe(farm + 1)
  b.stock.food = 0
  b.reserves.food = 1
  discover()
  expect(b.stock.food).toBeGreaterThan(1)
  expect(b.stock.food).toBe(b.reserves.food)
})
