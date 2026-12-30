import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { commerce } from './commerce'
import { found } from './economy'
import { createWorld, relationKey, resources } from './index'
import { berths } from './lines'
import { products } from './products'
import { shortlist } from './shortlist'
import { START_DAY } from './core'

// The first eight prices stay; the rest rotate in price order across wrap.
// A buyer on the same surface and its own outlet still consume their place.
it('matches the rotating shortlist and exclusions across a full cycle', () => {
  const engine = testEngine()
  const ranked = Array.from({ length: 23 }, (_, id) => ({
    id,
    ask: 10 + (id % 5),
  }))
  for (let month = 0; month < 15; month++) {
    const offset = 4 + 7 * ranked.length
    const data = engine.world!.ledger(211, offset + 30, (d) => {
      d.set([0, month, ranked.length, 1])
      for (const { id, ask } of ranked)
        d.set([id, id, id, id === 5 ? 1 : 0, 1, 0, ask], 4 + 7 * id)
      d.set([27, 27, 1, 1, 0, 4, 10, 100, 40, 7, -1, 14], offset)
    })
    const expected = shortlist(
      [...ranked].sort((a, b) => a.ask - b.ask),
      START_DAY + month * 30,
      'b27',
    )
      .filter((v) => v.id !== 5 && v.id !== 4 && v.ask < 14)
      .map((v) => v.id)
    expect(data[offset + 12]).toBe(33)
    expect(
      Array.from(data.subarray(offset + 14, offset + 14 + data[offset + 13])),
    ).toEqual(expected)
  }
})

it('loads a rejected dock order on the remaining regular departure in both engines', ({
  onTestFinished,
}) => {
  const w = createWorld(2026)
  const from = w.bases.b0,
    to = found(w, w.factions.f1, 'colony', 'moon', '月面都市', 20000)
  w.relations[relationKey(from.ownerId, to.ownerId)] = 90
  const line = (n: number) => products.map(() => n)
  for (const b of Object.values(w.bases)) {
    if (b !== from && b !== to) {
      b.blockade = 'f0'
      continue
    }
    b.merchants = 1e12
    const p = (b.plant = {
      price: products.map((p) => p.price),
      target: line(1000),
      stock: line(640),
      made: line(0),
      used: line(0),
      inputs: line(0),
      welfare: 1,
    })
    for (const [i, r] of resources.entries()) {
      p.target[i] = b.reserves[r]
      p.stock[i] = b.stock[r] = b.reserves[r] * 0.68
    }
  }
  to.facilities[5] = { type: '造船所', level: 1 }
  to.industry = 1000
  to.handling = { day: w.day, count: berths(to) - 1 }
  for (const i of [21, 34]) {
    from.plant!.stock[i] = 1050
    from.plant!.price[i] = products[i].price * 0.65
    to.plant!.stock[i] = 0
    to.plant!.price[i] = products[i].price * 2.5
  }
  to.plant!.price[21] = 500
  to.plant!.target[21] = 60
  to.plant!.target[34] = 0.1
  to.plant!.dockWait = { 34: w.day - 60 }
  const expected = structuredClone(w)
  commerce(expected)
  const engine = testEngine()
  setEngine(engine)
  onTestFinished(() => setEngine(undefined))
  commerce(w)
  for (const rule of [210, 211, 212, 213])
    expect(engine.world!.counts[rule]).toBe(1)
  expect(to.handling).toEqual(expected.bases[to.id].handling)
  const [ship] = Object.values(w.ships)
  expect(ship.contract?.item).toBe(21)
  expect(ship.parcels?.map((p) => p.contract.item)).toEqual([34])
  const reference = expected.ships[ship.id]
  expect(ship.contract?.quantity).toBe(reference.contract?.quantity)
  expect(ship.parcels?.[0].contract.quantity).toBe(
    reference.parcels?.[0].contract.quantity,
  )
  expect(from.plant!.stock.slice(5)).toEqual(
    expected.bases[from.id].plant!.stock.slice(5),
  )
})
