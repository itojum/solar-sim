import { it, expect } from 'vitest'
import { planPilot, type PilotOrder } from './pilotOrder'
import type { Port } from './portQuotes'

function setup() {
  const to = {
    plant: { price: Array(40).fill(2), stock: Array(40).fill(0) },
  } as Port
  const order: PilotOrder = {
    product: 24,
    margin: 12,
    inputs: [
      [9, 2],
      [18, 1],
    ],
  }
  const pending = new Float64Array(40)
  const quotes = new Map([
    [9, { quantity: 2, landed: 2 }],
    [18, { quantity: 1, landed: 3 }],
  ])
  return { to, order, pending, quotes }
}

it('compares a replacement with delay and cancellation without duplicating inbound cargo', () => {
  const { to, order, pending, quotes } = setup()
  expect(planPilot(to, order, 30, pending, quotes, 7)).toEqual([9, 18])
  pending[9] = 2
  quotes.delete(9)
  const saved = JSON.parse(JSON.stringify(order))
  expect(planPilot(to, saved, 60, pending, quotes, 3)).toEqual([18])
  pending[18] = 1
  expect(planPilot(to, saved, 90, pending, quotes, 3)).toBeUndefined()
  expect(saved.status).toBe('inbound')
  pending[18] = 0
  quotes.set(18, { quantity: 1, landed: 7 })
  expect(planPilot(to, saved, 120, pending, quotes, 7)).toBeUndefined()
  expect(saved.status).toBe('waiting')
  expect(planPilot(to, saved, 150, pending, quotes, 7)).toEqual([18])
  expect(planPilot(to, saved, 390, pending, quotes, 7)).toBeUndefined()
  expect(saved.status).toBe('cancelled')
  expect(pending[9]).toBe(2)
})
it('defers an incomplete or unaffordable lot and closes a supplied one', () => {
  const { to, order, pending, quotes } = setup()
  expect(planPilot(to, order, 0, pending, quotes, 6)).toBeUndefined()
  quotes.delete(18)
  expect(planPilot(to, order, 30, pending, quotes, 7)).toBeUndefined()
  to.plant.stock[9] = 2
  to.plant.stock[18] = 1
  expect(planPilot(to, order, 60, pending, quotes, 7)).toBeUndefined()
  expect(order.status).toBe('ready')
})
