import { surveyExports } from './exports'
import { exposure, resourceBook } from './trade'
import { withShipIds } from './shipIds'
import { it, expect } from 'vitest'
import { consign, sellOutput } from './sales'
import { retention } from './products'
import { coldWorld, relationKey } from './index'
import { found } from './economy'
import { arrivals, transfer } from './logistics'
import { outboundLabor, roundTrip } from './haul'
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
    expect(state.bases[b.id].plant!.stock[21]).toBeCloseTo(
      retention(21, state.day - c.loadedDay!),
      10,
    )
    expect(
      state.unposted?.filter((d) => d.from === a.id && d.to === b.id),
    ).toHaveLength(1)
  }
  expect(JSON.parse(JSON.stringify(resumed))).toEqual(
    JSON.parse(JSON.stringify(w)),
  )
})
it('preserves the operator invoice across transshipment and a reload', () => {
  const { w, a, b, c, alt, hub } = fixture()
  a.plots = {
    半導体工場: {
      item: 21,
      active: 1,
      streak: 1,
      pledged: 0,
      book: 10,
      lots: ['', 'co0'].map((owner, k) => ({
        owner,
        units: k ? 3 : 7,
        made: 0,
        sales: 0,
        result: 0,
      })),
    },
  }
  a.plant.stock[21] = a.plant.made[21] = 1
  sellOutput(a, '半導体工場', [21])
  a.plant.stock[21] = a.plant.made[21] = 0
  c.manifest = consign(a, 21, 1)
  const s = dispatchConnection(w, a, b, c, alt, new Map())
  const copy = JSON.parse(JSON.stringify(w)) as typeof w
  const account = copy.bases[a.id].plots!.半導体工場.accounts!.co0
  expect(account.afloat).toBeCloseTo(0.3)
  copy.day = s.route!.depart
  arrivals(copy, [s.id])
  copy.day = s.route!.arrive
  arrivals(copy, [s.id])
  expect(account.afloat).toBeCloseTo(0)
  expect(account.delivered).toBeCloseTo(copy.bases[b.id].plant!.stock[21] * 0.3)
  expect(copy.bases[hub.id].plant!.stock[21]).toBe(0)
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

it('chooses a profitable connection but preserves an earlier supply deadline and a competing backhaul', () => {
  const { w, a, b, c, leg, hub } = fixture()
  const { route, plan } = leg(a, b, w.day).flight
  c.item = 9
  b.plant.used[9] = 3
  b.plant.stock[9] = 100
  c.cost = 1e6
  const via = connection(w, a, b, c, route, plan, 0)
  expect(via?.hub.id).toBe(hub.id)
  expect(
    connection(
      w,
      a,
      b,
      c,
      route,
      plan,
      0,
      (arrival) => arrival <= route.arrive,
    ),
  ).toBeUndefined()
  for (let item = 0; item < 5; item++)
    expect(connection(w, a, b, { ...c, item }, route, plan, 0)).toBeUndefined()
  b.plant.stock[9] = 0
  expect(connection(w, a, b, c, route, plan, 0)).toBeUndefined()
  b.plant.stock[9] = 100
  w.lines = {
    return: {
      from: b.id,
      to: a.id,
      item: 21,
      start: w.day,
      last: w.day,
      interval: 30,
      quantity: 1,
      trips: 1,
      profit: 1e7,
      next: w.day,
      misses: 0,
      cycle: 10,
      seller: b.ownerId,
      buyer: a.ownerId,
    },
  }
  expect(connection(w, a, b, c, route, plan, 0)).toBeUndefined()
})

it('finishes the outbound flight and retains a single unpaid invoice through the road leg', () => {
  const { w, a, b, c, leg, alt } = fixture()
  const end = found(w, w.factions.f1, 'colony', 'moon', '最終港', 20000) as Port
  end.plant.target[21] = 10000
  end.plant.stock[21] = 0
  c.goodsCr = 36
  const first = leg(a, b, w.day)
  const second = {
    ...alt.first,
    departure: first.arrival + 1,
    arrival: first.arrival + 4,
  }
  const s = dispatchConnection(
    w,
    a,
    end,
    c,
    { ...alt, hub: b, first, second },
    new Map(),
  )
  w.day = first.arrival
  arrivals(w, [s.id])
  expect(w.lastMile).toHaveLength(1)
  surveyExports(w)
  expect(a.plant.afloat![21]).toBe(36)
  expect(exposure(w, a, end, 'fuel', resourceBook()).locked).toBe(alt.cost)
  expect(w.ships[s.id].originId).toBe(b.id)
  expect(w.transshipments?.delivered).toBe(0)
  expect(b.plant.stock[21]).toBe(0)
  const copy = JSON.parse(JSON.stringify(w)) as typeof w
  copy.day = second.arrival
  arrivals(copy, [])
  arrivals(copy, [])
  expect(copy.lastMile).toBeUndefined()
  surveyExports(copy)
  expect(copy.bases[a.id].plant!.afloat![21]).toBe(0)
  expect(copy.transshipments?.delivered).toBe(1)
  expect(copy.bases[end.id].plant!.stock[21]).toBeGreaterThan(0)
})

it.each([false, true])(
  'requires an actual handoff between different hulls (lost feeder %s)',
  (lost) => {
    const { w, a, b, c, leg, alt, hub } = fixture()
    const first = leg(a, hub, w.day)
    const second = leg(hub, b, first.arrival + 1)
    const s = dispatchConnection(
      w,
      a,
      b,
      c,
      { ...alt, first, second },
      new Map(),
    )
    const feeder = Object.values(w.ships).find((f) => f.connects === s.id)!
    expect(feeder.freighter!.hullId).not.toBe(s.freighter!.hullId)
    if (lost) delete w.ships[feeder.id]
    w.day = first.arrival
    arrivals(w, [feeder.id])
    expect(s.connection?.confirmed).toBe(!lost)
    expect(hub.plant.stock[21]).toBe(0)
    w.day = second.departure
    arrivals(w, [s.id])
    w.day = second.arrival
    arrivals(w, [s.id])
    expect(w.transshipments).toMatchObject({
      ships: 1,
      lost: lost ? 1 : 0,
      delivered: lost ? 0 : 1,
    })
    expect(b.plant.stock[21]).toBeCloseTo(
      lost ? 0 : retention(21, w.day - c.loadedDay!),
      10,
    )
  },
)

it('charges each route using the actual loading port automation', () => {
  const { w, a, b, leg } = fixture()
  const { route } = leg(a, b, w.day).flight
  const f = w.factions[a.ownerId]
  a.local = { levels: { ...f.tech, automation: 1 }, progress: { ...f.tech } }
  const unassisted = outboundLabor(a, f, route, 10)
  a.local.levels.automation = 5
  expect(outboundLabor(a, f, route, 10)).toBeCloseTo(unassisted / 4)
})

it('keeps credit with the seller on foreign hulls, with or without a ship index', () => {
  const { w, a, hub, b, c, alt } = fixture()
  expect(hub.ownerId).not.toBe(a.ownerId)
  dispatchConnection(w, a, b, c, alt, new Map())
  const verify = () => {
    for (const book of [undefined, resourceBook()]) {
      expect(exposure(w, a, b, 'fuel', book).locked).toBe(alt.cost)
      expect(exposure(w, hub, b, 'fuel', book).locked).toBe(0)
    }
  }
  verify()
  withShipIds(w, verify, 1)
})

it('keeps the booked orbital window when comparing a surface transfer on the destination body', () => {
  const { w, a, hub, b, c, leg } = fixture()
  hub.blockade = 'f3'
  const end = found(
    w,
    w.factions.f1,
    'colony',
    'moon',
    '地上便の終点',
    20000,
  ) as Port
  b.industry = 100
  b.maintenancePaid = 1
  if (b.infrastructure) b.infrastructure.coverage = 1
  c.item = 9
  c.cost = 1e6
  end.plant.used[9] = 3
  end.plant.stock[9] = 100
  const { route, plan } = leg(a, end, w.day + 10).flight
  const via = connection(w, a, end, c, route, plan, 0)
  expect(via?.hub.id).toBe(b.id)
  expect(via?.first.flight?.route).toEqual(route)
  expect(via?.second.departure).toBe(route.arrive + 1)
})
