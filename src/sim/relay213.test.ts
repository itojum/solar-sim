import { expect, it } from 'vitest'
import { facilityName } from './factories'
import type { SupplyLine } from './lines'
import type { Business } from './types'
import {
  createWorld,
  screen,
  exposureAtClosing,
  processArrivals,
  report,
  step,
} from '../../scripts/probe213'
import { createWorld as initial, step as normal } from './index'

function fixture() {
  const w = createWorld(2026, 'forced')
  const a = w.bases.b0
  const hub = w.bases.b1
  const b = w.bases.b2
  hub.ownerId = b.ownerId = a.ownerId
  hub.damage = 0
  delete hub.handling
  delete hub.blockade
  const t = w.day
  const first = {
    depart: t - 2,
    arrive: t,
    release: t + 2,
    vehicle: 'ship-a',
    fare: 5,
    fuel: 2,
    repair: 1,
    kind: 'local' as const,
  }
  w.relay.orders = 1
  w.relay.periods = 1
  w.relay.firstOrder[a.id] = t - 2
  w.relay.locked = 70
  w.relay.pending.push({
    order: {
      from: a.id,
      to: b.id,
      seller: a.ownerId,
      buyer: b.ownerId,
      day: t - 2,
      item: 1,
      quantity: 3,
      invoice: 120,
      procurement: 60,
      stock: 5,
      daily: 1,
    },
    first,
    second: {
      ...first,
      vehicle: 'ship-b',
      depart: t + 3,
      arrive: t + 5,
      release: t + 7,
    },
    phase: 'first',
    cost: 70,
    ready: t,
    storage: 0,
    stalled: 0,
    hub: hub.id,
  })
  return { w, hub, b }
}
it('transfers cargo to a separate vessel and pays once at destination after reload', () => {
  const { w, hub, b } = fixture()
  const stock = hub.plant!.stock.slice()
  const cash = hub.merchants
  processArrivals(w)
  expect(w.relay.pending[0].phase).toBe('stored')
  expect(w.relay.profit).toBe(0)
  expect(w.relay.delivered).toBe(0)
  expect(hub.plant!.stock).toEqual(stock)
  expect(hub.merchants).toBe(cash)
  const clone = JSON.parse(JSON.stringify(w)) as typeof w
  for (const v of [w, clone]) {
    v.day += 3
    processArrivals(v)
    expect(v.relay.pending[0].phase).toBe('last')
    v.day += 2
    processArrivals(v)
    processArrivals(v)
    expect(report(v)).toMatchObject({
      delivered: 1,
      lost: 0,
      profit: 50,
      locked: 0,
      firstSellers: 1,
      firstSaleDays: 7,
      p50: 7,
      p95: 7,
      pending: 0,
      fare: 10,
      fuel: 4,
      repair: 2,
    })
  }
  expect(w.relay).toEqual(clone.relay)
  expect(w.bases[b.id].merchants).toEqual(clone.bases[b.id].merchants)
})
it('holds a full port and writes off abandoned stored cargo without paying the second fare', () => {
  const { w, hub } = fixture()
  hub.handling = { day: w.day, count: 1e6 }
  processArrivals(w)
  expect(w.relay.full).toBe(1)
  delete hub.handling
  w.day++
  processArrivals(w)
  expect(w.relay.pending[0].phase).toBe('stored')
  hub.status = 'abandoned'
  w.day++
  processArrivals(w)
  processArrivals(w)
  expect(report(w)).toMatchObject({
    lost: 1,
    delivered: 0,
    abandoned: 1,
    profit: -65,
    locked: 0,
    fare: 5,
    pending: 0,
  })
})
it('requotes a missed sailing from the actual hub, never from the seller', () => {
  const { w, hub, b } = fixture()
  processArrivals(w)
  w.day += 3
  hub.blockade = 'block'
  processArrivals(w)
  expect(w.relay.stalled).toBe(1)
  delete hub.blockade
  w.day++
  processArrivals(w)
  expect(w.relay.rerouted).toBe(1)
  expect(w.relay.pending[0].second?.vehicle).toBe(
    'ground/' + hub.id + '/' + b.id,
  )
  w.day = w.relay.pending[0].ready
  processArrivals(w)
  expect(report(w)).toMatchObject({
    delivered: 1,
    lost: 0,
    missed: 1,
    pending: 0,
  })
})
it('limits the blockade wait and never settles a failed cargo twice', () => {
  const { w, hub } = fixture()
  hub.blockade = 'block'
  for (let day = 0; day < 40; day++) {
    processArrivals(w)
    w.day++
  }
  expect(report(w)).toMatchObject({
    lost: 1,
    stalled: 30,
    delivered: 0,
    pending: 0,
    locked: 0,
  })
})
it('keeps real contracts, trading balances and history identical to the live economy', () => {
  const w = createWorld(2026, 'forced')
  const base = initial(2026)
  for (let i = 0; i < 420 && !w.relay.routed; i++) {
    step(w)
    normal(base)
  }
  const { relay, ...actual } = w
  expect(relay.orders).toBeGreaterThan(0)
  expect(relay.maxCandidates).toBeLessThanOrEqual(6)
  expect(relay.routed + relay.cancelled).toEqual(relay.orders)
  expect(relay.routed).toBeGreaterThan(0)
  expect(JSON.stringify(actual) === JSON.stringify(base)).toBe(true)
})

function quotes() {
  const { w, hub, b } = fixture()
  const alt = w.relay.pending[0]
  const direct = {
    ...alt,
    cost: 80,
    hub: undefined,
    second: undefined,
    first: { ...alt.first, arrive: w.day + 5, release: w.day + 13 },
    returnDeparture: w.day + 6,
  }
  return { w, hub, b, alt, direct }
}
it('requires both original and borrowed hulls to return for the next sale', () => {
  const { alt, direct } = quotes()
  const due = alt.order.day + 30
  alt.first.release = direct.first.release
  alt.second!.release = due
  expect(screen(direct, alt, new Map())).toBe(0)
  alt.first.release++
  expect(screen(direct, alt, new Map())).toBe('lateReturn')
  alt.first.release--
  alt.second!.release++
  expect(screen(direct, alt, new Map())).toBe('lateReturn')
  alt.second!.kind = 'ground'
  expect(screen(direct, alt, new Map())).toBe(0)
})
it('prices only the best competing confirmed sailing per vessel', () => {
  const { w, hub, b, alt, direct } = quotes()
  const line: SupplyLine = {
    from: b.id,
    to: alt.order.from,
    item: 1,
    start: w.day,
    last: w.day,
    interval: 30,
    cycle: 30,
    quantity: 1,
    trips: 1,
    profit: 8,
    next: w.day + 6,
    misses: 1,
    seller: b.ownerId,
    buyer: b.ownerId,
  }
  const departures = new Map([
    [
      b.id,
      [line, { ...line, profit: 2 }, { ...line, next: w.day + 7, profit: 90 }],
    ],
    [hub.id, [{ ...line, from: hub.id, profit: 12 }]],
  ])
  // A 10 unit freight saving cannot displace 4 + 6 of other bookings.
  expect(screen(direct, alt, departures)).toBe('foregoneDirect')
  alt.cost--
  expect(screen(direct, alt, departures)).toBe(10)
  alt.cost = direct.cost
  expect(screen(direct, alt, departures)).toBe('outbid')
})
it('avoids consuming beyond the receiver buffer or spoiling a perishable lot', () => {
  const { alt, direct } = quotes()
  alt.second!.arrive++
  expect(screen(direct, alt, new Map())).toBe('supplyRisk')
  alt.order.stock = 20
  expect(screen(direct, alt, new Map())).toBe(0)
  alt.order.item = 3
  expect(screen(direct, alt, new Map())).toBe('supplyRisk')
})
it('bounds potential wage coverage by unpaid invoices and arrears at the producer', () => {
  const { w, alt } = quotes()
  const port = w.bases[alt.order.from]
  const name = facilityName(port, alt.order.item)!
  port.businesses = { [name]: { arrears: 30 } as Business }
  alt.order.prepaid = 100
  w.relay.pending.push(structuredClone(alt))
  exposureAtClosing(w)
  expect(w.relay.unsettled).toBe(40)
  expect(w.relay.wageExposure).toBe(30)
  port.ownerId = 'other'
  exposureAtClosing(w)
  expect(w.relay.wageExposure).toBe(30)
})
