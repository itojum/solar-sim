import { expect, it } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { auctionAgreements, placeOrder, type Agreement } from './agreements'
import { freeStock, type Depot, type Request, type Supply } from './ground'
import { coldWorld, relationKey } from './index'
import { contractPrice, openingLot } from './monthlyGround'
import { portItem } from './monthlyPorts'
import { OrderBook } from './orderBook'
import { askPrice, localFreight, open } from './portQuotes'
import { tariff } from './tariff'

it('月内に未移動の地上在庫は港別の供出量・売値・運賃を共用し、受領・出荷した品目を外す', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026)
  const e = marketEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const plans = productionMonth(w)!.ports
  const ports = Object.values(w.bases).filter(open)
  const book = OrderBook.begin(w)
  book.startOpening(ports, plans)
  let checked = 0
  for (const b of ports) {
    const opening = plans.get(b)?.data
    if (!opening) continue
    const row = book.at(b)
    const depot = { b, opening, row } as Depot
    const other = ports.find(to => to.ownerId !== b.ownerId)!
    for (let i = 5; i < 40; i++) {
      const held = b.plant.stock[i]
      const k = openingLot(w, depot, i, held)
      if (!k || !(held > 0)) continue
      checked++
      const ask = askPrice(b, i, held)
      expect(opening[k + 17]).toBe(ask)
      expect(opening[k + 32]).toBe(localFreight(b, b, i, ask))
      expect(opening[k + 33]).toBe(localFreight(b, other, i, ask))
      expect(opening[k + 34]).toBe(ask + localFreight(b, b, i, ask))
      expect(opening[k + 35]).toBe(b.plant.target[i] > 0 ? freeStock(b, i, row, held) : 0)
      expect(openingLot(w, depot, i, held - 1)).toBe(0)
      row.arrivals = new Float64Array(40)
      row.arrivals[i] = 1
      expect(openingLot(w, depot, i, held)).toBe(0)
      row.arrivals = undefined
    }
  }
  expect(checked).toBeGreaterThan(0)
  book.finishOpening()
  expect(e.production.runs).toBe(1)
})

it('地上契約の見積もりは実際の品質・関税・価格と輸送日数が揃ったときだけ採用する', () => {
  const w = coldWorld(2026)
  const from = w.bases.b0, to = w.bases.b1
  const pair = relationKey(from.ownerId, to.ownerId)
  w.relations[pair] = 95
  const item = 15, at = 2, k = portItem(item)
  const source = new Float64Array(k + 36), target = new Float64Array(k + 36)
  source[k + 17] = 10
  target[k + 16] = 20
  source[k + 20] = from.plant!.quality?.[item] ?? 1
  target[k + 20] = to.plant!.quality?.[item] ?? 1
  source[k + 33] = localFreight(from, to, item, 10)
  const supply = {
    ask: 10, foreignFreight: source[k + 33], depot: { b: from, opening: source, foreignDays: 8 },
  } as Supply
  const order = {
    bid: 20, depot: { b: to, opening: target, foreignDays: 8, received: 100 },
  } as Request
  const terms = { unitPrice: 12 } as Agreement
  const duties = new Float64Array([tariff(w, from.ownerId, to.ownerId, item)])
  const data = new Float64Array(22)
  data.set([-5, 12, 12, 12 * (1 + duties[0])], at + 16)
  const price = () => contractPrice(w, { data, duties }, at, item, terms, supply, order)
  expect(price()).toMatchObject({ price: 12, unit: data[at + 19] })
  order.bid = 19
  expect(price()).toBeNull()
  order.bid = 20
  source[k + 20] += 1
  expect(price()).toBeNull()
  source[k + 20] = from.plant!.quality?.[item] ?? 1
  order.depot.foreignDays = 31
  expect(price()).toBeNull()
  order.depot.foreignDays = 8
  w.relations[pair] = -80
  expect(price()).toBeNull()
})

it('同日再計算と地上キューの再利用で前回の見積もり行を参照しない', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026)
  const a = w.bases.b0, b = w.bases.b1
  w.agreements = {}
  w.relations[relationKey(a.ownerId, b.ownerId)] = 95
  b.plant!.used[15] = 300
  const contract = placeOrder(w, a, b, 15, 20, 10)!
  contract.next = w.day
  const e = marketEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const review = productionMonth(w)!.agreements!.consume(w)!
  const queue = auctionAgreements(w, review)
  if (Array.isArray(queue)) throw new Error('地上の契約キューがない')
  const call = queue.items[15].find(c => c.agreement === contract)!
  expect(call.quoteAt).toBeGreaterThan(0)
  expect(review.quotes(w)!.data[call.quoteAt + 16]).toBeLessThan(0)
  productionMonth(w)
  expect(review.quotes(w)).toBeUndefined()
  auctionAgreements(w)
  expect(call.quoteAt).toBe(0)
  expect(e.production.runs).toBe(2)
})
