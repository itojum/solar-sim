import * as haul from './haul'
import { afterEach, expect, it, vi } from 'vitest'
import { createWorld } from './index'
import { arrivals, resupply, advanceFoodNeed } from './logistics'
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

it('anticipates a food deficit by flight time, including preserved stock', () => {
  const { dest } = relief()
  dest.kind = 'colony'
  dest.distance = 600
  dest.reserves.food = 1000
  dest.stock.food = 800
  dest.plant!.stock[rations] = 0
  dest.balance.food = -1
  expect(advanceFoodNeed(dest)).toBeGreaterThan(0.8)
  dest.plant!.stock[rations] = 150
  expect(advanceFoodNeed(dest)).toBe(0)
  dest.plant!.stock[rations] = 0
  dest.distance = 30
  expect(advanceFoodNeed(dest)).toBe(0)
  dest.distance = 600
  dest.balance.food = 1
  expect(advanceFoodNeed(dest)).toBe(0)
})

it.each([1, 3])('dispatches advance food once only with a spare ship (%i hulls)', (n) => {
  const w = createWorld(2026)
  const source = w.bases.b0
  const dest = Object.values(w.bases).find((b) => b.kind === 'station')!
  for (const b of Object.values(w.bases))
    if (b !== dest && b !== source) b.blockade = 'f1'
  dest.kind = 'colony'
  dest.distance = 600
  dest.reserves.food = 100000
  dest.stock = { ...dest.reserves, food: 80000 }
  dest.plant!.stock[rations] = 0
  dest.balance.food = -110
  dest.foodDelta = source.foodDelta = 0
  source.balance.food = 100
  const hull = source.parked![0]
  source.parked = Array.from({ length: n }, (_, i) => ({
    ...hull, hullId: 'spare' + i,
  }))
  source.stock.fuel = 2 * source.reserves.fuel
  resupply(w, dest)
  resupply(w, dest)
  const sent = Object.values(w.ships).filter((s) => s.targetId === dest.id)
  expect(sent).toHaveLength(n === 1 ? 0 : 1)
  if (n > 1) expect(sent[0].cargo.food).toBeGreaterThan(0)
  expect(source.stock.fuel).toBeGreaterThanOrEqual(0.9 * source.reserves.fuel)
})

it('tops up every other closing unless a store runs low', () => {
  const sent = (level: number) => {
    const w = createWorld(2026)
    const source = w.bases.b0
    const dest = Object.values(w.bases).find((b) => b.kind === 'station')!
    for (const b of Object.values(w.bases))
      if (b !== dest && b !== source) b.blockade = 'f1'
    dest.stock = { ...dest.reserves, water: level * dest.reserves.water }
    dest.founded = w.day - 10000
    dest.balance.water = -1
    source.balance.water = 100
    return [0, 30].map((later) => {
      const world = structuredClone(w)
      world.day += later
      resupply(world, world.bases[dest.id], 2)
      return Object.values(world.ships).filter((s) => s.targetId === dest.id).length
    })
  }
  expect(sent(0.5).sort()).toEqual([0, 1])
  expect(sent(0.3)).toEqual([1, 1])
})
