import { createWorld, relationKey } from './index'
import { found } from './economy'
import { updateMarkets } from './market'
import { maxQuantity } from './freighter'
import { lineKey, recordShipment } from './lines'
import { expect, it } from 'vitest'
import { empty, resources } from './core'
import { addShip, withShipIds } from './shipIds'
import {
  exposure,
  resourceBook,
  renewResource,
  completeResourceConvoys,
  matchExchange,
} from './trade'
import type { Base, Ship, World } from './types'

it('counts each new dispatch once against the next renewal’s room and credit', () => {
  const w = { ships: {} } as World
  const origin = { ownerId: 'seller' } as Base
  const target = { id: 'port' } as Base
  const send = (id: string, food: number, fields: object) =>
    addShip(w, {
      id,
      ownerId: origin.ownerId,
      targetId: target.id,
      cargo: { ...empty(), food },
      ...fields,
    } as Ship)
  send('removed', 50, {})
  withShipIds(w, () => {
    delete w.ships.removed
    const book = resourceBook()
    const check = (pending: number, locked: number) => {
      const read = () => exposure(w, origin, target, 'food', book)
      expect(read()).toEqual({ pending, locked })
      expect(read()).toEqual(exposure(w, origin, target, 'food'))
    }
    send('passengers', 9, { travel: {} })
    send('other', 2, { ownerId: 'another', quote: { cost: 100 } })
    check(2, 0)
    send('first', 8, { quote: { cost: 20 } })
    check(10, 20)
    send('product', 0, {
      contract: { cost: 11, quantity: 90 },
      quote: { cost: 99 },
      parcels: [{ contract: { cost: 7 } }],
    })
    send('reposition', 0, { targetId: 'elsewhere', quote: { cost: 2 } })
    check(10, 40)
    expect(book.read).toBe(6)
  })
})

function setup(resource: 'water' | 'metal' | 'food' | 'fuel', count = 4) {
  const w = createWorld(2026)
  const a = w.bases.b0
  const b = found(w, w.factions.f1, 'colony', 'moon', '月面', 50000)
  w.relations[relationKey(a.ownerId, b.ownerId)] = 90
  a.merchants = b.merchants = 1e9
  const item = resources.indexOf(resource)
  const hull = a.parked![0]
  const capacity = maxQuantity(w.factions[a.ownerId], item, hull)
  a.parked = Array.from({ length: count }, (_, i) => ({
    ...hull,
    hullId: 'fleet' + i,
  }))
  a.balance[resource] = 100
  b.balance[resource] = -100
  a.stock.fuel = a.reserves.fuel = 1e6
  a.stock[resource] = a.reserves[resource] = 1e6
  b.stock[resource] = 0
  b.reserves[resource] = capacity * 12.5
  updateMarkets(w)
  w.markets!.earth.prices[resource] = 1
  w.markets!.moon.prices[resource] = 100
  a.plant!.unitCost![item] = 1
  recordShipment(w, a, b, item, capacity, 1)
  return { a, b, w, item, capacity }
}
function convoy(resource: 'water' | 'metal' | 'food' | 'fuel', count = 4) {
  const { w, a, b, item, capacity } = setup(resource, count)
  const line = w.lines![lineKey(a, b, item)]
  const book = resourceBook()
  expect(renewResource(w, line, book)).toBe(true)
  return { a, b, w, capacity, book }
}

it.each(['water', 'metal', 'food', 'fuel'] as const)(
  'ships the outstanding %s lot with a separate invoice and the original handling slot',
  (r) => {
    const { a, b, w, capacity, book } = convoy(r)
    const [lead] = Object.values(w.ships)
    const before = structuredClone(lead)
    const stock = a.stock[r]
    completeResourceConvoys(w, book)
    const ships = Object.values(w.ships)
    expect(ships).toHaveLength(2)
    const other = ships[1]
    expect(lead).toEqual(before)
    expect(other.route).toEqual(lead.route)
    expect(other.route).not.toBe(lead.route)
    expect(other.freighter!.hullId).not.toBe(lead.freighter!.hullId)
    expect(other.quote!.escrow).toBeGreaterThan(0)
    expect(other.agreement).toBeUndefined()
    expect(stock - a.stock[r]).toBeCloseTo(other.cargo[r] + other.cost![r])
    expect(exposure(w, a, b, r, book).pending).toBeCloseTo(2 * capacity)
    expect(a.handling!.count).toBe(1)
    expect(b.handling!.count).toBe(1)
    completeResourceConvoys(w, book)
    expect(Object.keys(w.ships)).toHaveLength(2)
  },
)

it('keeps a spare ship for the next fuel shipment', () => {
  const { a, w, book } = convoy('water', 2)
  completeResourceConvoys(w, book)
  expect(Object.keys(w.ships)).toHaveLength(1)
  expect(a.parked).toHaveLength(1)
})

it('saves the next fuel load in addition to port reserves', () => {
  const { w, book, a } = convoy('metal')
  a.stock.fuel = a.reserves.fuel * 0.9 + 599
  completeResourceConvoys(w, book)
  expect(Object.keys(w.ships)).toHaveLength(1)
})

it('charges a new two-way spot trade for both lead ships before adding fuel companions', () => {
  const { a, b, w, capacity } = setup('fuel')
  delete w.lines
  b.parked = [
    {
      ...a.parked![0],
      hullId: 'back',
      bodyId: b.bodyId,
      ownerId: b.ownerId,
      home: b.id,
    },
  ]
  a.stock.water = 500000
  a.reserves.water = 1e6
  b.industry = 10000
  b.status = 'stable'
  b.stability = 100
  b.habitat!.level = 3
  for (const g of b.facilities) g.level = 3
  b.stock.energy = b.reserves.energy
  b.stock.food = b.reserves.food
  b.stock.water = b.reserves.water = 1e6
  b.stock.fuel = 5e4
  b.reserves.fuel = 1e5
  b.balance.water = 100
  w.markets!.moon.prices.water = 1
  w.markets!.earth.prices.water = 100
  b.plant!.unitCost![0] = 1
  const [fuel, water] = matchExchange(w, a)!
  expect(fuel.cargo.fuel).toBeCloseTo(capacity)
  expect(water.cargo.water).toBeGreaterThan(0)
  expect(Object.values(w.ships).filter((s) => s.cargo.fuel > 0)).toHaveLength(3)
  expect(a.parked).toHaveLength(1)
})

it('assigns the last surplus hull to fuel even when water was booked first', () => {
  const { w, book, a, b } = convoy('water')
  b.reserves.fuel = 50000
  b.stock.fuel = 0
  b.balance.fuel = -100
  a.balance.fuel = 100
  a.plant!.unitCost![4] = 1
  w.markets!.earth.prices.fuel = 1
  w.markets!.moon.prices.fuel = 100
  b.industry = 10000
  recordShipment(w, a, b, 4, 600, 1)
  expect(renewResource(w, w.lines![lineKey(a, b, 4)], book)).toBe(true)
  completeResourceConvoys(w, book)
  expect(Object.values(w.ships).map((s) => s.quote!.resource)).toEqual([
    'water',
    'fuel',
    'fuel',
  ])
  expect(a.parked).toHaveLength(1)
})

it('accumulates appended road invoices by payer without changing ship-first rounding', () => {
  const w = { ships: {}, lastMile: [] } as unknown as World
  const port = { ownerId: 'exporter' } as Base
  const target = { id: 'buyer' } as Base
  const book = resourceBook()
  const read = () => exposure(w, port, target, 'water', book).locked
  addShip(w, {
    id: 'ship',
    ownerId: 'exporter',
    quote: { cost: 1e16 },
  } as Ship)
  w.lastMile!.push({
    ownerId: 'carrier',
    contract: { relay: true, seller: 'exporter', cost: 1 },
  } as unknown as Ship)
  expect(read()).toBe(1e16)
  w.lastMile!.push(
    { ownerId: 'other', contract: { cost: 17 } } as Ship,
    { ownerId: 'exporter', contract: { cost: 1 } } as Ship,
  )
  expect(read()).toBe(1e16 + 2)
  expect(read()).toBe(1e16 + 2)
})
