import { it, expect } from 'vitest'
import { coldWorld, relationKey } from './index'
import { found } from './economy'
import { arrivals, transfer } from './logistics'
import { roundTrip } from './haul'
import { productSize } from './freighter'
import { dispatchConnection, connection } from './transshipment'
import type { Port } from './portQuotes'
import type { Contract } from './commerce'

function fixture() {
  const w = coldWorld(2026)
  const a = w.bases.b0 as Port
  const hub = w.bases.b1 as Port
  const b = found(w, w.factions.f1, 'colony', 'moon', '終点', 20000) as Port
  for (const x of Object.values(w.bases))
    if (x !== a && x !== b && x !== hub) x.blockade = 'f3'
  for (const x of [a, hub, b]) {
    x.damage = 0
    delete x.handling
    delete x.blockade
    x.plant.stock[21] = 0
    x.plant.target[21] = 10000
    x.plant.used[21] = 0
    x.plant.price[21] = 200
    x.merchants = 1e5
    for (const y of [a, hub, b])
      w.relations[relationKey(x.ownerId, y.ownerId)] = 90
  }
  const c: Contract = {
    item: 21,
    quantity: 1,
    unitPrice: 100,
    buyer: b.ownerId,
    seller: a.ownerId,
    procurement: 10,
    cost: 500,
    escrow: 200,
  }
  function leg(x: Port, y: Port, day: number) {
    const route = transfer({ day }, x.bodyId, y.bodyId, w.factions[x.ownerId])!
    const plan = roundTrip(w, x, y, route, productSize(21, 1))!
    return {
      arrival: route.arrive,
      departure: route.depart,
      cost: 5,
      materials: 3,
      risk: 0,
      flight: { route, plan },
    }
  }
  const ground = {
    arrival: w.day + 3,
    departure: w.day,
    cost: 1,
    materials: 0,
    risk: 0,
  }
  const alt = {
    hub,
    first: ground,
    second: leg(hub, b, w.day + 4),
    cost: 18,
    gain: 5,
    fee: 1,
  }
  return { w, a, hub, b, c, leg, alt }
}
it('commits the hub hull and fuel but settles the seller only at final acceptance', () => {
  const { w, a, b, c, alt, hub } = fixture()
  const fuel = hub.stock.fuel
  const s = dispatchConnection(w, a, b, c, alt, new Map())
  expect(hub.stock.fuel).toBeLessThan(fuel)
  expect(hub.parked?.some((h) => h.hullId === s.freighter!.hullId)).toBeFalsy()
  expect(hub.handling?.count).toBe(2)
  expect(hub.plant.stock[21]).toBe(0)
  const resumed = JSON.parse(JSON.stringify(w)) as typeof w
  for (const state of [w, resumed]) {
    state.day = s.route!.depart
    arrivals(state, [s.id])
    state.day = s.route!.arrive
    arrivals(state, [s.id])
    arrivals(state, [s.id])
    expect(state.transshipments).toMatchObject({
      started: 1,
      delivered: 1,
      lost: 0,
    })
    expect(state.bases[b.id].plant!.stock[21]).toBe(1)
    expect(
      state.unposted?.filter((d) => d.from === a.id && d.to === b.id),
    ).toHaveLength(1)
  }
  expect(JSON.stringify(resumed) === JSON.stringify(w)).toBe(true)
})
it('unwinds a blocked connection exactly once without restoring the lot at the hub', () => {
  const { w, a, b, c, alt, hub } = fixture()
  const before = hub.stock.fuel
  const s = dispatchConnection(w, a, b, c, alt, new Map())
  hub.blockade = 'f2'
  w.day = s.route!.depart
  arrivals(w)
  arrivals(w)
  expect(w.ships[s.id]).toBeUndefined()
  expect(w.transshipments?.lost).toBe(1)
  expect(hub.stock.fuel).toBeCloseTo(before)
  expect(hub.plant.stock[21]).toBe(0)
  expect(b.merchants).toBe(100200)
})
it('rejects blocked and full hubs before dispatch', () => {
  const { w, a, b, c, leg, hub } = fixture()
  const { route, plan } = leg(a, b, w.day).flight
  hub.blockade = 'f0'
  expect(connection(w, a, b, c, route, plan, 0)).toBeUndefined()
  delete hub.blockade
  hub.handling = { day: w.day, count: 1e9 }
  expect(connection(w, a, b, c, route, plan, 0)).toBeUndefined()
})
