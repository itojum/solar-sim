import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { GroundAuction } from './groundAuction'
import { poolLots } from './groundPool'
import type { Depot, Region, Request, Quote, Supply } from './ground'
import { localFreight, relativeGrade } from './portQuotes'

it('selects ground pairs during pooling and rechecks linked buyers after a flight', ({
  onTestFinished,
}) => {
  const engine = testEngine()
  setEngine(engine)
  onTestFinished(() => setEngine(undefined))
  const item = 15
  function group(...ids: string[]) {
    const region: Region = {
      sites: [],
      inventory: 0,
      need: 0,
      shared: [],
      value: 0,
    }
    for (const id of ids) {
      const site = {
        region,
        b: {
          id,
          ownerId: ids[0],
          merchants: 0,
          plant: { quality: Array(40).fill(1), stock: Array(40).fill(40) },
        },
        domesticDays: 3,
        foreignDays: 8,
        emergency: false,
        received: 40,
        sent: 40,
        manualRoom: 0,
        closed: false,
      } as unknown as Depot
      region.sites.push(site)
    }
    return region
  }
  const buyers = group('a', 'b'),
    producer = group('c')
  const seller = producer.sites[0]
  seller.b.plant.quality![item] = 1.44
  seller.offer = {
    depot: seller,
    quantity: 0,
    left: 8,
    preference: 1,
    ask: 10,
    use: 0,
    keep: 0,
  }
  for (const d of buyers.sites)
    d.order = {
      depot: d,
      quantity: 0,
      left: 3,
      budget: 0,
      bid: 15,
      start: 0,
      next: 0,
      end: 0,
      cash: NaN,
      fundsAt: -1,
    }
  buyers.sites[1].order!.budget = 15
  const orders: Request[] = []
  const quotes: Quote[] = []
  function add(
    supply: Supply,
    order: Request,
    days: number,
    grade: number,
    freight: number,
  ) {
    expect(supply).toBe(seller.offer)
    expect(grade).toBe(relativeGrade(seller.b, order.depot.b, item))
    expect(freight).toBe(
      localFreight(seller.b, order.depot.b, item, supply.ask),
    )
    expect(days).toBe(8)
    quotes.push({
      supply,
      order,
      days,
      grade,
      freight,
      duty: 0,
      assessed: 11,
      price: 11,
      landed: 11,
      unit: 11,
      net: 11 - freight,
    })
  }
  expect(poolLots([buyers, producer], item, orders, true, add)).toBe(true)
  expect(orders).toHaveLength(1)
  expect(quotes).toHaveLength(1)
  const order = orders[0]
  order.end = 1
  order.nextLot!.left = 0
  order.quantity = 3
  const auction = new GroundAuction(['a', 'b', 'c'])
  expect(auction.round(1, orders, quotes, [], item, () => 0, true)).toEqual({
    count: 0,
    next: 0,
  })
  expect(engine.world!.counts[240]).toBe(1)
  expect(engine.world!.counts[62]).toBe(1)
})

it('continues a sole repeat bid past depleted offers without another ranking', () => {
  const auction = new GroundAuction(['a'])
  const order = { start: 1, next: 1, end: 5, quantity: 4 } as Request
  const offers = [1, 1, 0, 2, 0].map(quantity => ({ supply: { quantity } }) as Quote)
  const bids: Quote[] = []
  const retry = () => auction.round(1, [order], offers, bids, 15, () => 0)
  expect(retry()).toEqual({ count: 1, next: 1 })
  expect(bids[0]).toBe(offers[3])
  expect(order.next).toBe(3)
  expect(retry()).toEqual({ count: 0, next: 0 })
  expect(order.next).toBe(4)
})
