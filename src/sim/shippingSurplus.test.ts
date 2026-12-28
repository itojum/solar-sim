import { expect, it } from 'vitest'
import { createWorld } from './index'
import { open, shippingSurplus, surplus } from './portQuotes'

function producer(i: number) {
  const b = createWorld(168).bases.b0
  if (!open(b)) throw new Error('missing port')
  const p = b.plant
  p.inquiries = Array(40).fill(0)
  p.netback = Array(40).fill(0)
  p.inquiries[i] = 10
  p.netback[i] = 20
  p.price[i] = 10
  p.unitCost = Array(40).fill(8)
  p.target[i] = 130
  p.stock[i] = 35
  p.used[i] = 20
  p.made[i] = 12
  b.supplyOrders = Array(40).fill(0)
  b.supplyOrders[i] = 7
  return b
}

it.each([9, 18])('releases %i only for profitable inquiries and protects local use and contracts', (i) => {
  const b = producer(i)
  const p = b.plant
  const offer = () => shippingSurplus(b, i, surplus(b, i))
  expect(surplus(b, i)).toBeLessThan(0)
  expect(offer()).toBe(8)
  p.stock[i] -= 8
  expect(offer()).toBe(0)
  p.stock[i] = 55
  expect(offer()).toBe(10)
  p.made[i] = 4
  expect(offer()).toBe(4)
  p.netback![i] = 12
  expect(offer()).toBeLessThanOrEqual(0)
  p.netback![i] = 20
  p.made[i] = 0
  expect(offer()).toBeLessThanOrEqual(0)
})

it('leaves strategic stores and regular offers unchanged', () => {
  const b = producer(13)
  expect(shippingSurplus(b, 13, -1)).toBe(-1)
  expect(shippingSurplus(producer(9), 9, 13)).toBe(13)
})
