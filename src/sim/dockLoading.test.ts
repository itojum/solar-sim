import { expect, it } from 'vitest'
import { commerce } from './commerce'
import { found } from './economy'
import { createWorld, relationKey, resources } from './index'
import { berths } from './lines'
import { products } from './products'

it('loads a rejected dock order on the remaining regular departure', () => {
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
  commerce(w)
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
