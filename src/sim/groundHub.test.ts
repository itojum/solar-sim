import { expect, it } from 'vitest'
import type { Depot, Region, Request } from './ground'
import { bodyHub } from './groundHub'

function port(ownerId: string, price: number, amount = 10) {
  const d = {
    b: { ownerId }, sent: 100, received: 100, manualRoom: 0,
  } as Depot
  const lot = { id: 0, columns: { left: [amount] }, depot: d }
  if (price > 0) d.offer = { ...lot, ask: price } as unknown as Depot['offer']
  else d.order = { ...lot, bid: -price } as unknown as Depot['order']
  return d
}

function hub(...groups: Depot[][]) {
  return bodyHub(groups.map(sites => ({ sites }) as Region))!
}

it('combines regions by nation, preserves a rival offer and rotates spare ports', () => {
  const a = [4, 1, 3, 2].map(p => port('a', p))
  const b = port('b', 9)
  const clear = hub(a.slice(0, 2), a.slice(2), [b, port('c', -12)])
  expect(clear(1, 0, () => false)).toBe(true)
  expect(a.map(d => d.deferAsk)).toEqual([true, false, true, false])
  expect(b.deferAsk).toBe(false)
  clear(1, 1, () => false)
  expect(a.map(d => d.deferAsk)).toEqual([true, false, false, true])
  expect(a[3].offer!.columns.left[0]).toBe(10)
})

it('uses handling capacity and keeps relief and resale outside the ordinary bid limit', () => {
  const bids = [1, 2, 3, 4, 5, 6].map(p => port('a', -p))
  bids[0].manualRoom = 1
  bids[1].order!.resale = {} as Request['resale']
  bids[5].received = 1
  const clear = hub(bids, [port('b', 1, 50)])
  clear(1, 0, () => true)
  expect(bids.map(d => d.deferBid)).toEqual([false, false, true, false, false, false])
  expect(bids[2].order!.columns.left[0]).toBe(10)
  bids[5].order!.columns.left[0] = 0
  expect(clear(1, 0, () => true)).toBe(false)
  expect(bids.some(d => d.deferBid)).toBe(false)
})

it('leaves thin national books alone', () => {
  expect(hub([port('a', 1), port('a', 2)], [port('b', -3)])).toBeUndefined()
})
