import { expect, it } from 'vitest'
import type { Depot, Region, Request, Supply } from './ground'
import { nationalMarket } from './nationalMarket'

function ports(ownerId: string, count: number, price: number, cargo = 10) {
  const sites = Array.from({ length: count }, () => {
    const depot = { b: { ownerId }, sent: 100, received: 100 } as Depot
    const lot = { depot, columns: { left: [cargo] }, id: 0 }
    if (price < 0) depot.order = { ...lot, bid: -price } as unknown as Request
    else depot.offer = { ...lot, ask: price } as unknown as Supply
    return depot
  })
  return { sites } as Region
}

const ordinary = () => false
const open = () => {}
const free = () => 0

it('uses all warehouses across regions without a port cross product', () => {
  const buyers = ports('a', 8, -12)
  const clear = nationalMarket([buyers, ports('b', 4, 3, 6), ports('b', 4, 4, 14)])!
  let calls = 0, amount = 0, routes = 0
  expect(clear(1, ordinary, () => { routes++; return 0 }, open, (s, o, limit) => {
    calls++
    s.columns.left[s.id] -= limit
    o.columns.left[o.id] -= limit
    amount += limit
    return true
  })).toBe(true)
  expect(routes).toBe(1)
  expect(amount).toBe(80)
  expect(calls).toBeLessThanOrEqual(15)
  expect(buyers.sites.every(p => p.order!.columns.left[0] === 0)).toBe(true)
})

it('reassigns unused demand after failed settlement, respecting duties and handling', () => {
  const buyers = ports('a', 8, -10)
  buyers.sites[0].received = 3
  const clear = nationalMarket([buyers, ports('b', 4, 1), ports('c', 4, 2, 20), ports('d', 4, 8)])!
  let settled = 0
  clear(1, ordinary, id => id === 'd' ? 1 : 0, open, (s, o, limit) => {
    const owner = s.depot.b.ownerId
    expect(owner).not.toBe('d')
    if (owner === 'b') return true
    s.columns.left[0] -= limit
    o.columns.left[0] -= limit
    o.depot.received -= limit
    settled += limit
    return true
  })
  expect(settled).toBe(73)
  expect(buyers.sites[0].order!.columns.left[0]).toBe(7)
})

it('leaves exceptional orders and thin markets untouched', () => {
  const buyers = ports('a', 8, -10)
  const clear = nationalMarket([buyers, ports('b', 8, 1)])!
  const fail = () => { throw Error('unexpected auction') }
  expect(clear(1, () => true, free, fail, fail)).toBe(false)
  buyers.sites[0].received = 0
  expect(clear(1, ordinary, free, fail, fail)).toBe(false)
})

it('preserves full price comparisons when each seller represents a different nation', () => {
  const clear = nationalMarket([ports('a', 8, -10), ...Array.from({ length: 8 }, (_, i) => ports(String(i), 1, 2))])!
  expect(clear(1, ordinary, free, open, () => true)).toBe(false)
})
