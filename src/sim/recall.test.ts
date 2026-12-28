import { expect, it } from 'vitest'
import { createWorld, relationKey } from './index'
import { commerce } from './commerce'
import { found } from './economy'
import { arrivals } from './logistics'
import type { Port } from './portQuotes'
import { products } from './products'
import { cancelVoyage } from './recall'
import { abandon } from './stability'
import type { World } from './types'

// One ship with two goods is booked from the Earth to a colony on the Moon.
function booked(items = [21, 28]) {
  const w = createWorld(2026),
    a = w.bases.b0 as Port,
    b = found(w, w.factions.f1, 'colony', 'moon', '月面都市', 50000) as Port
  b.merchants = 1e7
  for (const x of Object.values(w.bases))
    if (x !== a && x !== b) x.blockade = 'f0'
  w.relations[relationKey(a.ownerId, b.ownerId)] = 90
  for (const i of items) {
    a.plant.target[i] = 10000
    a.plant.stock[i] = 11000
    a.plant.price[i] = products[i].price * 0.7
    a.plant.unitCost![i] = products[i].price * 0.6
    b.plant.target[i] = 2000
    b.plant.stock[i] = 0
    b.plant.used[i] = 200
    b.plant.made[i] = 0
    b.plant.price[i] = products[i].price * 6
  }
  const before = {
    stock: { ...a.stock },
    goods: items.map((i) => a.plant.stock[i]),
    hulls: a.parked!.map((h) => h.hullId).sort(),
  }
  commerce(w)
  const [ship] = Object.values(w.ships)
  return { w, a, b, ship, before, items }
}
const events = (w: World, text: string) =>
  w.chronicle.filter((e) => e.text.includes(text))

it('keeps a booked ship in port when its destination is abandoned', () => {
  const { w, a, b, ship, before, items } = booked()
  expect(ship.route!.depart).toBeGreaterThanOrEqual(w.day)
  expect(cancelVoyage(w, ship)).toBe(false)
  const invoices = w.unposted?.length ?? 0
  abandon(w, b, '試験')
  arrivals(w)
  expect(w.ships).toEqual({})
  items.forEach((i, k) => expect(a.plant.stock[i]).toBeCloseTo(before.goods[k]))
  for (const r of ['water', 'metal', 'energy', 'food', 'fuel'] as const)
    expect(a.stock[r]).toBeCloseTo(before.stock[r])
  expect(a.parked!.map((h) => h.hullId).sort()).toEqual(before.hulls)
  // Nothing was sold and nobody is charged.
  expect(w.unposted?.length ?? 0).toBe(invoices)
  for (const x of Object.values(w.agreements ?? {})) expect(x.inTransit).toBe(0)
  expect(events(w, '出航を中止')).toHaveLength(1)
})

it('does not recall a ship that has left, and records the lost cargo', () => {
  const { w, b, ship } = booked()
  w.day = ship.route!.depart + 1
  abandon(w, b, '試験')
  arrivals(w)
  expect(w.ships[ship.id]).toBe(ship)
  w.day = ship.route!.arrive
  arrivals(w)
  expect(events(w, '積荷を失い')).toHaveLength(1)
  expect(w.ships[ship.id].freighter!.leg).toBe('empty')
})

function returning() {
  const x = booked()
  const { w, ship } = x
  w.day = ship.route!.arrive
  arrivals(w)
  const back = w.ships[ship.id]
  expect(back.targetId).toBe(x.a.id)
  w.day = back.route!.arrive
  return { ...x, hullId: back.freighter!.hullId }
}
const moored = (w: World, id: string, hullId?: string) =>
  !!w.bases[id].parked?.some((h) => h.hullId === hullId)

it('waits outside a blockaded home port instead of vanishing', () => {
  const { w, a, ship, hullId } = returning()
  a.blockade = 'f1'
  arrivals(w)
  w.day += 40
  arrivals(w)
  expect(w.ships[ship.id]).toBeDefined()
  delete a.blockade
  arrivals(w)
  expect(w.ships).toEqual({})
  expect(moored(w, a.id, hullId)).toBe(true)
})

it('moves to another port of its owner when the home port is lost, or is retired on record', () => {
  for (const spare of [true, false]) {
    const { w, a, hullId } = returning()
    const owner = a.ownerId
    a.ownerId = 'f2'
    const other = Object.values(w.bases).find(
      (b) => b !== a && b.bodyId === 'earth',
    )!
    for (const b of Object.values(w.bases))
      if (b.ownerId === owner) b.ownerId = 'f2'
    if (spare) {
      other.ownerId = owner
      delete other.blockade
    }
    arrivals(w)
    expect(w.ships).toEqual({})
    expect(moored(w, a.id, hullId)).toBe(false)
    expect(moored(w, other.id, hullId)).toBe(spare)
    expect(events(w, '使えず退役')).toHaveLength(spare ? 0 : 1)
  }
})

it('refunds the failed port, then sells at most once at another port on the same body', () => {
  const { w, a, b, ship } = booked([21])
  const other = found(w, w.factions.f1, 'colony', 'moon', '別港', 50000) as Port
  // The goods and the original capacity deposit settle independently.
  ship.contract!.ticket = {
    buyer: b.ownerId,
    seller: a.ownerId,
    from: a.id,
    to: b.id,
    units: ship.contract!.quantity,
    fee: 5,
  }
  w.slots = {
    ports: {},
    routes: {},
    hulls: {},
    partners: {},
    shared: 0,
    orders: 1,
    loaded: 1,
    arrived: 0,
    failed: 0,
    cancelled: 0,
    paid: 5,
    returned: 0,
    penalties: 0,
    earned: 0,
    inTransit: 5,
  }
  other.merchants = 1e12
  other.plant.target[21] = 10000
  other.plant.price[21] = 1000
  other.plant.stock[21] = 0
  for (const r of ['water', 'metal', 'energy', 'food', 'fuel'] as const)
    other.stock[r] = other.reserves[r]
  w.day = ship.route!.arrive
  abandon(w, b, '試験')
  const old = b.merchants ?? 0
  arrivals(w)
  expect(ship.targetId).toBe(other.id)
  expect(ship.contract?.ticket).toBeUndefined()
  expect(w.slots).toMatchObject({ failed: 1, returned: 5, inTransit: 0 })
  expect(b.merchants!).toBeGreaterThanOrEqual(old)
  expect(other.plant.stock[21]).toBe(0)
  w.day = ship.route!.arrive
  arrivals(w)
  const sold = other.plant.stock[21]
  expect(sold).toBeGreaterThan(0)
  arrivals(w)
  expect(other.plant.stock[21]).toBe(sold)
  expect(w.slots).toMatchObject({ failed: 1, returned: 5, earned: 0 })
  expect(w.ships[ship.id]?.targetId).toBe(a.id)
})

it('brings unsold goods back only after paying the return payload and reaching home', () => {
  const { w, a, b, ship } = booked([21])
  b.ownerId = a.ownerId
  for (const r of ['water', 'metal', 'energy', 'food', 'fuel'] as const)
    b.stock[r] = b.reserves[r]
  w.day = ship.route!.arrive
  abandon(w, b, '試験')
  const before = a.plant.stock[21]
  arrivals(w)
  const back = w.ships[ship.id]
  expect(back.repatriated).toBeDefined()
  expect(a.plant.stock[21]).toBe(before)
  w.day = back.route!.arrive
  arrivals(w)
  expect(a.plant.stock[21]).toBeGreaterThan(before)
  expect(w.ships[ship.id]).toBeUndefined()
})
