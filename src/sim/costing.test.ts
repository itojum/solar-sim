import { expect, it } from 'vitest'
import { coldWorld, relationKey } from './index'
import { bookSale, initializePlant } from './accounts'
import {
  costBreakdown,
  quoteProductionCost,
  mixProduction,
  receiveCost,
  updateProductionCost,
} from './costing'
import { manufacture, processRecipe, products } from './products'
import { tariff } from './tariff'
import { updateMarkets } from './market'

function setup() {
  const w = coldWorld(28711),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  return { w, b, f, p: b.plant! }
}

it('weights a purchase including customs without charging the buyer freight twice', () => {
  const { w, b, p } = setup()
  const from = w.bases.b1
  const item = 21
  w.relations[relationKey(from.ownerId, b.ownerId)] = 40
  const rate = tariff(w, from.ownerId, b.ownerId, item)
  expect(rate).toBeGreaterThan(0)
  p.stock[item] = 100
  p.unitCost![item] = 15
  bookSale(w, from, b, item, 25, 20, 550, from.ownerId, 50, 25)
  expect(p.unitCost![item]).toBeCloseTo((75 * 15 + 500 * (1 + rate)) / 100)
  expect(p.embeddedFreight![item]).toBeCloseTo(0.75)
  expect(p.stockFreight![item]).toBeCloseTo(0.5)
  expect(w.unposted!.at(-1)?.profit).toEqual(-50)
  const first = p.unitCost![item]
  p.stock[item] = 40
  p.stock[item] += 10
  receiveCost(b, item, 10, 300, 21, 9)
  expect(p.unitCost![item]).toBeCloseTo((40 * first + 300) / 50)
  expect(p.embeddedFreight![item]).toBeCloseTo((0.75 * 40 + 30) / 50)
})

it('carries energy and upstream freight through silicon, chips, electronics and a robot', () => {
  const { b, p, f } = setup()
  const before = costBreakdown(b, f, 26)
  b.stock.energy = 20
  receiveCost(b, 2, 20, 50, 10, 8)
  // Buyers pay the posted price, whatever the lot once cost its owner.
  p.price[2] = 50
  for (const i of [8, 21, 24, 26]) {
    const breakdown = costBreakdown(b, f, i)
    const {
      materials,
      energy,
      labor,
      maintenance,
      depreciation,
      loss,
      processing,
      total,
    } = breakdown
    expect(total).toBeCloseTo(
      materials +
        energy +
        labor +
        maintenance +
        depreciation +
        loss +
        processing,
    )
    expect(energy).toBeGreaterThan(0)
    expect(breakdown.freight).toBeGreaterThan(0)
    updateProductionCost(b, f, i)
    mixProduction(p, i, 0, 10)
    expect(p.unitCost![i]).toBeCloseTo(total)
    expect(p.embeddedFreight![i]).toBeCloseTo(breakdown.freight)
  }
  expect(p.productionCost![26]).toBeGreaterThan(before.total)
  const expected = products[26].recipe.reduce(
    (n, [i, qty]) => n + p.embeddedFreight![i] * qty,
    0,
  )
  expect(p.embeddedFreight![26]).toBeCloseTo(expected)
  expect(expected).toBeGreaterThan(1.5 * p.embeddedFreight![2])
})

it('reduces or idles an unprofitable line and allows a restart at a better price', () => {
  const { b, f, p } = setup()
  const i = 28
  p.price[i] = 0.01
  const stock = p.stock[i]
  manufacture(b, f, p, false)
  expect(p.halted![i]).toBe(true)
  expect(p.made[i]).toBe(0)
  expect(p.stock[i]).toBeLessThan(stock)
  p.price[i] = p.productionCost![i] * 1.5
  manufacture(b, f, p, false)
  expect(p.halted![i]).toBe(false)
  expect(p.made[i]).toBeGreaterThan(0)
})

it('recovers historical cost fields once and does not revalue inventory as prices move', () => {
  const { w, b, p } = setup()
  delete p.unitCost
  delete p.embeddedFreight
  delete p.productionCost
  delete p.productionFreight
  delete p.halted
  p.stockFreight = products.map(() => 0)
  p.stockFreight[21] = 0.4
  initializePlant(w, b)
  expect(p.embeddedFreight?.[21]).toBe(0.4)
  expect(p.productionCost).toHaveLength(40)
  const before = p.unitCost!.slice()
  p.price[21] *= 2
  initializePlant(w, b)
  expect(p.unitCost).toEqual(before)
  updateMarkets(w)
  const price = w.markets!.earth.prices.water
  b.stock.water += 1000
  receiveCost(b, 0, 1000, 2e6, 0)
  updateMarkets(w)
  expect(w.markets!.earth.prices.water).toBeGreaterThan(price)
})

it('retains the cost of upstream transport after posting the last leg separately', () => {
  const { b, f, p } = setup()
  const item = 24
  // One purchase includes upstream freight and another comparable domestic
  // shipment only pays the final leg. They share the same manufacturing recipe.
  const incoming = structuredClone(b)
  const qty = p.stock[item]
  receiveCost(b, item, qty, qty * 19, qty * 2, qty * 5)
  receiveCost(incoming, item, qty, qty * 14, qty * 2, 0)
  manufacture(b, f, p, false)
  manufacture(incoming, f, incoming.plant!, false)
  expect(p.freight![item]).toBeCloseTo(incoming.plant!.freight![item])
  expect(p.price[item]).toBeGreaterThan(incoming.plant!.price[item])
})

it('prices depleted ore once for both the catalogue and the active mine', () => {
  const { b, p, f } = setup()
  const i = 9
  p.digging = products.map(() => 1)
  const normal = costBreakdown(b, f, i)
  p.digging[i] = 2.37
  const quote = costBreakdown(b, f, i)
  expect(quote.energy).toBeGreaterThan(normal.energy)
  const line = {
    recipe: processRecipe(b, i),
    gear: b.equipment?.銅鉱山,
    shop: b.businesses?.銅鉱山,
  }
  expect(costBreakdown(b, f, i, line)).toEqual(quote)
  expect(updateProductionCost(b, f, i, line)).toBe(quote.total)
  expect(p.productionFreight![i]).toBe(quote.freight)
})

it('dilutes imports and freight by the same stock fraction, even in a legacy store', () => {
  const { p } = setup()
  const imports = { share: 0.2, net: 0.7 }
  p.deliveries = [imports]
  p.stockFreight![0] = 0.3
  mixProduction(p, 0, 1, 9)
  expect(imports.share).toBe(0.2 * 0.1)
  expect(imports.net).toBe(0.7 * 0.1)
  expect(p.stockFreight![0]).toBe(0.3 * 0.1)
  delete p.stockFreight
  mixProduction(p, 0, 0, 9)
  expect(imports).toEqual({ share: 0, net: 0 })
})

it('shares a survey across mines without mutating an earlier recipe', () => {
  const { b, p, w } = setup()
  const other = w.bases.b1
  p.digging = products.map(() => 1.25)
  other.plant!.digging = p.digging.slice()
  const first = processRecipe(b, 9)
  expect(processRecipe(other, 9)).toBe(first)
  p.digging[9] = 2
  expect(processRecipe(b, 9)[0][1]).toBe(products[9].recipe[0][1] * 2)
  expect(first[0][1]).toBe(products[9].recipe[0][1] * 1.25)
  expect(processRecipe(other, 9)).toEqual(first)
})

it('quotes a factory without overwriting actual production or freight costs', () => {
  const { b, p, f } = setup()
  const offer = { cost: 0 }
  const before = p.productionCost?.slice()
  const freight = p.productionFreight?.slice()
  for (let i = 15; i <= 26; i++) {
    const line = { recipe: processRecipe(b, i), gear: undefined, shop: undefined }
    quoteProductionCost(b, f, i, line, offer)
    expect(offer.cost).toBe(costBreakdown(b, f, i, line).total)
  }
  expect(p.productionCost).toEqual(before)
  expect(p.productionFreight).toEqual(freight)
})
