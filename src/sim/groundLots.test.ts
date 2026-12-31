import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { START_DAY } from './core'
import { freeStock, type Depot, type Region } from './ground'
import { groundLots } from './groundLots'
import { OrderBook } from './orderBook'
import type { Port } from './portQuotes'
import { products } from './products'
import { merchantOffer, released } from './resale'
import type { World } from './types'

function market() {
  const w = {
    day: START_DAY + 12,
    resale: { seller: { 13: { quantity: 10, received: 0, fresh: 1 } } },
  } as unknown as World
  const region: Region = {
    sites: [],
    need: 0,
    value: 0,
    inventory: 0,
    shared: [],
  }
  const orders = new OrderBook()
  const row = (n = 0) => products.map(() => n)
  function site(id: string) {
    const b = {
      id,
      stock: {},
      reserves: {},
      plant: {
        stock: row(),
        price: row(7),
        made: row(),
        target: row(),
        used: row(),
        inputs: row(),
        inquiries: row(),
      },
    } as unknown as Port
    const d = {
      b,
      region,
      row: orders.at(b),
      available: id === 'seller',
      share: 0.25,
      bids: row(8),
      flow: { ordered: row() },
      processing: row(),
    } as unknown as Depot
    region.sites.push(d)
    return d
  }
  const seller = site('seller'),
    buyer = site('buyer')
  const demand = new Uint8Array(products.length)
  for (const i of [13, 15, 16, 17]) {
    demand[i] = 1
    buyer.flow.ordered[i] = 20
    const p = seller.b.plant
    p.stock[i] = 15
    p.target[i] = i === 13 ? 0 : 16
    p.inputs[i] = 12
    p.inquiries![i] = 2
    seller.processing![i] = 27
    buyer.b.plant.inputs[i] = 3
    buyer.b.plant.target[i] = 6
    buyer.processing![i] = 38
  }
  buyer.allocated = []
  buyer.allocated[15] = 0
  return { w, region, buyer, seller, markets: [{ book: [region], demand }] }
}

it('prepares one catalogue including merchant lots, regional goals and zero allocations', ({
  onTestFinished,
}) => {
  const { w, region, buyer, seller, markets } = market()
  const reference = [13, 15, 16, 17].map((i) =>
    released(
      w,
      seller.b,
      i,
      Math.max(merchantOffer(w, seller.b, i), freeStock(seller.b, i)),
    ),
  )
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const activate = groundLots(w, markets)
  for (const [j, i] of [13, 15, 16, 17].entries()) {
    activate(i)
    expect(seller.offer?.columns.left[seller.offer.id]).toBe(reference[j])
    expect(seller.offer?.keep).toBe(Math.min(12, reference[j]))
    expect(buyer.order?.columns.budget[buyer.order.id]).toBe(i === 15 ? 0 : 40)
    expect(region.need).toBe(i === 13 ? 3 : 13)
    expect(region.value).toBe(38)
  }
  activate(18)
  expect(seller.offer).toBeUndefined()
  expect(buyer.order).toBeUndefined()
  expect(region.need).toBe(0)
  expect(e.world!.counts[254]).toBe(1)
})

it('revisits only later goods affected by earlier flights or receipts', ({
  onTestFinished,
}) => {
  const { w, seller, markets } = market()
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const activate = groundLots(w, markets)
  activate(13)
  seller.b.plant.stock[15] = 7
  activate(15)
  expect(seller.offer?.columns.left[seller.offer.id]).toBe(7)
  w.unposted = [
    { day: w.day, item: 16, to: 'seller', quantity: 5 },
  ] as World['unposted']
  activate(16)
  expect(seller.offer?.columns.left[seller.offer.id]).toBe(10)
  activate(17)
  expect(seller.offer?.columns.left[seller.offer.id]).toBe(15)
  expect(e.world!.counts[254]).toBe(3)
})
