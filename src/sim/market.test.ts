import { expect, it } from 'vitest'
import { createWorld } from './index'
import { found } from './economy'
import { empty } from './core'
import { marketPrices, updateMarkets, tradeQuote, settleTrade } from './market'
import { launch, transfer, arrivals } from './logistics'
import { checkVoyages } from './voyage'
import { costForLeg } from './shipCosts'

function setup() {
  const w = createWorld(2026),
    f = w.factions.f0,
    home = w.bases.b0
  const target = found(w, f, 'colony', 'moon', '月面港', 20000)
  target.stock.water = 0
  updateMarkets(w)
  const route = transfer(w, 'earth', 'moon', f)!
  const cargo = { ...empty(), water: 100 }
  const cost = costForLeg(f, route, 'cargo', { cargo, port: home })
  const ship = launch(w, 'cargo', f, home, route, target.id, cost)
  ship.trade = true
  ship.cargo = cargo
  const q = (ship.quote = tradeQuote(
    w,
    home,
    route,
    'water',
    cargo.water,
    cost,
  ))
  return { w, f, target, route, ship, q, cost }
}

it('quotes identical freight and margins before attaching the origin mix', () => {
  const { w, route, q, cost } = setup()
  const preview = tradeQuote(w, w.bases.b0, route, 'water', 100, cost, false)
  expect(preview).toEqual({ ...q, origins: undefined })
})

it('reprices local scarcity and settles only accepted units at the new price', () => {
  const { w, f, target, route, ship, q } = setup()
  expect(q.net).toBeCloseTo(
    q.revenue -
      q.procurement -
      q.fuel -
      q.operations -
      q.wages -
      q.depreciation -
      q.insurance,
  )
  expect(f.tradeProfit ?? 0).toBe(0)
  target.stock.water = target.reserves.water - 40
  w.day = route.arrive
  updateMarkets(w)
  const spot = marketPrices(w, 'moon').water
  expect(spot).toBeLessThan(q.sellPrice)
  arrivals(w)
  const realized = 40 * spot - q.cost
  expect(f.tradeProfit).toBeCloseTo(realized)
  expect(w.transactions?.at(-1)).toMatchObject({
    quantity: 40,
    forecast: q.net,
    net: realized,
  })
  expect(w.flows['earth|moon'].water).toBe(40)
  settleTrade(w, ship, 100)
  expect(f.tradeProfit).toBeCloseTo(realized)
})

it.each(['full', 'embargo', 'lost'])(
  'books costs but no sale when the order is %s',
  (mode) => {
    const { w, f, target, route, ship, q } = setup()
    if (mode === 'full') target.stock.water = target.reserves.water
    if (mode === 'embargo') target.blockade = 'f1'
    w.day = route.arrive
    if (mode === 'lost') {
      ship.checkedLeg = route.from + '/' + route.to + '/' + route.depart
      ship.failureDay = w.day
      checkVoyages(w)
    }
    arrivals(w)
    expect(f.tradeProfit).toBeCloseTo(-q.cost)
    expect(w.transactions?.at(-1)?.quantity).toEqual(0)
    expect(w.flows['earth|moon']?.water ?? 0).toBe(0)
  },
)

it('keeps only the forty most recent settled orders', () => {
  const { w, ship, q } = setup()
  for (let i = 0; i < 50; i++) {
    ship.quote = q
    settleTrade(w, ship, i)
  }
  expect(w.transactions).toHaveLength(40)
  expect(w.transactions?.[0].quantity).toBe(10)
})

it('weights renewed terms by local supply and still reprices water shortages', () => {
  const w = createWorld(2026)
  const f = w.factions.f0
  const site = found(w, f, 'colony', 'moon', '月面港', 20000)
  site.stock.water = site.reserves.water
  updateMarkets(w)
  const initial = marketPrices(w, 'moon').water
  const earth = marketPrices(w, 'earth').water
  const base =
    w.markets!.earth.referenceValue!.water / w.markets!.earth.supply.water
  f.priceTerms = { index: 1.5 * f.priceTerms!.index }
  updateMarkets(w)
  const renewed = marketPrices(w, 'moon').water
  expect(renewed).toBeGreaterThan(initial)
  expect(marketPrices(w, 'earth').water).toBeGreaterThan(earth)
  const market = w.markets!.earth
  const weighted = market.referenceValue!.water / market.supply.water
  expect(weighted).toBeGreaterThan(base)
  expect(weighted).toBeLessThan(1.5)
  site.stock.water = 0
  updateMarkets(w)
  expect(marketPrices(w, 'moon').water).toBeGreaterThan(renewed)
  site.stock.water = 50 * site.reserves.water
  updateMarkets(w)
  expect(marketPrices(w, 'moon').water).toBeLessThan(initial)
})

it('keeps local prices when the last food stock runs out', () => {
  const w = createWorld(2026)
  const f = w.factions.f0
  const site = found(w, f, 'colony', 'moon', '月面港', 7000)
  site.balance.food = -10
  site.foodDelta = 0
  site.stock.food = 0
  updateMarkets(w)
  const opening = marketPrices(w, 'moon').food
  f.priceTerms = { index: 6 * f.priceTerms!.index }
  updateMarkets(w)
  expect(w.markets!.moon.supply.food).toBe(0)
  const depleted = marketPrices(w, 'moon').food
  expect(depleted).toBeCloseTo(6 * opening)
  site.stock.food = 1
  updateMarkets(w)
  expect(marketPrices(w, 'moon').food).toBeLessThanOrEqual(depleted)
})

it('limits landed stock, flows and payment to the funded export quantity', () => {
  const { w, target, route, q } = setup()
  const home = w.bases.b0
  home.merchants = 30
  home.businesses = {}
  w.day = route.arrive
  const price = Math.min(q.sellPrice, marketPrices(w, 'moon').water)
  home.plant!.salePrice = Array(40).fill(price + 10)
  arrivals(w)
  expect(target.stock.water).toBeCloseTo(3)
  expect(w.flows['earth|moon'].water).toBeCloseTo(3)
  expect(w.transactions?.at(-1)?.quantity).toBeCloseTo(3)
  expect(home.merchants).toBeCloseTo(0)
})
