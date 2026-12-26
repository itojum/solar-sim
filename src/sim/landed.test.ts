import { it, expect } from 'vitest'
import { createWorld, relationKey } from './index'
import { productionMonth, bookSale } from './accounts'
import { recordFreight, diluteFreight } from './landed'
import { updateMarkets } from './market'
import { surfaceStores } from './region'
import { found } from './economy'

it('prices delivered basic goods at the next posting and never stacks freight twice', () => {
  const w = createWorld(2026)
  const b = found(w, w.factions.f0, 'colony', 'moon', '月面港', 4000)
  b.stock.water = 150
  updateMarkets(w)
  const local = w.markets!.moon.prices.water
  recordFreight(b, 0, 50, 45)
  expect(b.plant!.stockFreight![0]).toBeCloseTo(0.3)
  recordFreight(b, 0, 0, 5000)
  for (let i = 0; i < 2; i++) {
    updateMarkets(w)
    const m = w.markets!.moon
    expect(m.freight!.water).toBeCloseTo(45 / m.supply.water)
    expect(m.prices.water - local).toBeCloseTo(m.freight!.water)
  }
  diluteFreight(b.plant!.stockFreight!, 0, 150, 150)
  expect(b.plant!.stockFreight![0]).toBeCloseTo(0.15)
})
it('weights a manufactured shipment against existing stock and keeps tariffs separate', () => {
  const w = createWorld(2026)
  const b = w.bases.b1,
    p = b.plant!,
    i = 21
  w.relations[relationKey('f0', 'f1')] = 40
  const stores = surfaceStores(w, b.ownerId, b.bodyId)
  for (const site of stores) {
    site.plant!.stock[i] = site === b ? 4000 : 1000
    site.plant!.stockFreight![i] = 0
  }
  const qty = 0.25 * p.stock[i]
  bookSale(w, w.bases.b0, b, i, qty, 100, 80 * qty, 'f0', 12 * qty)
  expect(p.stockFreight![i]).toBeCloseTo(3)
  const plain = structuredClone(w)
  // Compare with identical goods at identical ex-freight cost.
  const control = plain.bases.b1.plant!
  control.stockFreight![i] = 0
  control.embeddedFreight![i] -= 3
  control.unitCost![i] -= 3
  productionMonth(w)
  productionMonth(plain)
  expect(p.freight![i]).toBeGreaterThan(0)
  expect(p.freight![i]).toBeLessThanOrEqual((12 * qty) / 5000)
  for (const site of stores)
    expect(site.plant!.price[i]).toBeCloseTo(p.price[i])
  expect(p.price[i] - plain.bases.b1.plant!.price[i]).toBeCloseTo(p.freight![i])
  expect(w.unposted!.at(-1)!.value).toBe(100 * qty)
})
