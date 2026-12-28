import * as haul from './haul'
import { afterEach, expect, it, vi } from 'vitest'
import { createWorld } from './index'
import { arrivals, resupply } from './logistics'
import { tradeQuote } from './market'
import { products, retention } from './products'
import { rations } from './materialId'
import * as landed from './landed'

afterEach(() => {
  vi.restoreAllMocks()
})

function relief(mixed = false) {
  const w = createWorld(2026),
    source = w.bases.b0
  const dest = Object.values(w.bases).find((b) => b.kind === 'station')!
  for (const b of Object.values(w.bases))
    if (b !== dest && b !== source) b.blockade = 'f1'
  dest.stock = { ...dest.reserves, water: 0 }
  if (mixed) dest.stock.food = dest.plant!.stock[rations] = 0
  source.balance.food = source.balance.water = 100
  source.foodDelta = 0
  resupply(w, dest)
  const ship = Object.values(w.ships).find((s) => s.targetId === dest.id)!
  const route = ship.route!
  const quote = tradeQuote(
    w,
    source,
    route,
    'water',
    ship.cargo.water,
    ship.cost!,
  )
  w.day = route.arrive
  const receipts = vi.spyOn(landed, 'recordFreight')
  return { w, dest, ship, quote, receipts }
}
it('locks relief freight at dispatch without adding procurement to the delivered cost', () => {
  const { w, ship, quote, dest, receipts } = relief()
  expect(ship.freightCr).toBeCloseTo(quote.cost - quote.procurement, 8)
  w.markets!.earth.prices.fuel *= 10
  arrivals(w)
  expect(receipts).toHaveBeenCalledExactlyOnceWith(
    dest,
    0,
    ship.cargo.water * retention(0, ship.route!.arrive - ship.route!.depart),
    expect.closeTo(ship.freightCr!, 8),
  )
})

it('allocates the full paid freight by surviving mass after storage and spoilage', () => {
  const { w, ship, dest, receipts } = relief(true)
  dest.stock.water = dest.reserves.water - 1
  // Relief food is preserved, so all of it arrives.
  const { food } = ship.cargo
  expect(food).toBeGreaterThan(0)
  const mass = products[0].mass + food * products[rations].mass
  arrivals(w)
  expect(receipts).toHaveBeenCalledTimes(2)
  expect(receipts).toHaveBeenCalledWith(
    dest,
    0,
    1,
    expect.closeTo((ship.freightCr! * products[0].mass) / mass, 8),
  )
  expect(receipts).toHaveBeenCalledWith(
    dest,
    rations,
    food,
    expect.closeTo((ship.freightCr! * food * products[rations].mass) / mass, 8),
  )
})
it.each(['trade', 'blockade', 'full', 'legacy'])(
  'does not book relief freight on %s arrivals',
  (kind) => {
    const { w, ship, dest, receipts } = relief()
    if (kind === 'trade') ship.trade = true
    if (kind === 'blockade') dest.blockade = 'f1'
    if (kind === 'full') dest.stock.water = dest.reserves.water
    if (kind === 'legacy') delete ship.freightCr
    arrivals(w)
    expect(receipts).not.toHaveBeenCalled()
  },
)

it('quotes only the first two eligible suppliers when relief scores tie', () => {
  const w = createWorld(2026)
  const dest = Object.values(w.bases).find((b) => b.kind === 'station')!
  dest.stock = { ...dest.reserves, water: 0 }
  const source = w.bases.b0
  source.balance.water = 100
  w.bases = { [dest.id]: dest }
  for (const id of ['first', 'second', 'third']) w.bases[id] = { ...source, id }
  const quote = vi.spyOn(haul, 'cargoRoute').mockReturnValue(null)
  resupply(w, dest)
  expect(quote.mock.calls.map(([, b]) => b.id)).toEqual(['first', 'second'])
})

it('sends additional relief only for an uncovered emergency and retains a fuel ship', () => {
  const { w, dest, ship } = relief()
  const source = w.bases.b0
  const prototype = source.parked![0]
  source.parked = Array.from({ length: 5 }, (_, i) => ({
    ...prototype,
    hullId: 'rescue' + i,
  }))
  source.stock.fuel = source.reserves.fuel
  dest.reserves.water = ship.cargo.water * 2000
  const count = () =>
    Object.values(w.ships).filter((s) => s.targetId === dest.id).length
  resupply(w, dest)
  expect(count()).toBe(2)
  resupply(w, dest)
  resupply(w, dest)
  expect(count()).toBe(3)
  expect(source.stock.fuel).toBeGreaterThanOrEqual(source.reserves.fuel * 0.9)
})

it('defers routine quotes but checks danger between survey dates', () => {
  const w = createWorld(2026)
  const dest = Object.values(w.bases).find((b) => b.kind === 'station')!
  dest.stock = { ...dest.reserves, water: dest.reserves.water * 0.5 }
  dest.maintenance = undefined
  dest.balance.water = -dest.reserves.water / 10000
  w.bases.b0.balance.water = 100
  const quote = vi.spyOn(haul, 'cargoRoute').mockReturnValue(null)
  resupply(w, dest, false)
  expect(quote).not.toHaveBeenCalled()
  resupply(w, dest, true)
  expect(quote).toHaveBeenCalled()
  quote.mockClear()
  dest.balance.water = -dest.reserves.water / 365
  resupply(w, dest, false)
  expect(quote).toHaveBeenCalled()
  quote.mockClear()
  dest.balance.water = 0
  dest.stock.water = dest.reserves.water * 0.2
  resupply(w, dest, false)
  expect(quote).toHaveBeenCalled()
})
