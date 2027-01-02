import { beforeEach, describe, expect, it } from 'vitest'
import { createWorld, relationKey, step, type World } from './index'
import { START_DAY } from './core'
import { found } from './economy'
import {
  competingBookings,
  emigrate,
  yearlyIntake,
  type Line,
} from './emigration'
import { fareReasons, fareShares } from './fareShares'
import { build, operateFacilities } from './facilities'
import { supplySite } from './siteFixture'
import { advanceTravel } from './travel'
import { checkVoyages } from './voyage'
import type { Base } from './types'

const line = (seats: number): Line => ({
  seats,
  cash: 0,
  away: [],
  berth: 0.45,
  sent: 0,
  closed: {},
})
const people = (w: World) =>
  Object.values(w.bases).reduce((n, b) => n + b.population, 0) +
  Object.values(w.ships).reduce((n, s) => n + s.passengers, 0)
const purse = (b: Base) =>
  b.households!.groups.reduce((n, g) => n + g.savings, 0)
const reserves = (b: Base) =>
  Object.values(b.businesses!).reduce((n, x) => n + x.reserves, 0)
const travellers = (w: World) =>
  Object.values(w.ships).filter((s) => s.berths !== undefined)

const hiring = { state: '稼働', profit: 1, reserves: 1e7, arrears: 0 } as const
// A town on the Moon with vacant jobs and spare beds, belonging to f0.
let running: World | undefined
function setup() {
  // Budgets, funds and market prices exist after the first closings.
  if (!running) {
    running = createWorld(2026)
    for (let i = 0; i < 91; i++) step(running)
  }
  const w = structuredClone(running)
  const f = w.factions.f0
  const home = w.bases.b0
  const host = found(w, f, 'colony', 'moon', '試験基地', 50000)
  host.households = structuredClone(home.households!)
  for (const g of host.households.groups) g.savings = 0
  host.labor = {
    ...structuredClone(home.labor!),
    vacancyRate: 0.2,
    unemployment: 0,
  }
  host.businesses = {
    鉄鉱山: { ...structuredClone(home.businesses!.鉄鉱山), ...hiring },
  }
  host.capacity = 80000
  host.status = 'stable'
  host.stability = 90
  for (const x of [...host.facilities, host.habitat!]) x.level = 3
  for (const g of home.households!.groups) g.savings = Math.max(g.savings, 1e8)
  home.liners = line(3000)
  // Keep voyage receipts and returning berths separate from new hull orders.
  // The liner construction test opens this dock explicitly.
  home.buildUntil = w.day + 1
  return { w, f, home, host }
}
let s: ReturnType<typeof setup>
beforeEach(() => {
  s = setup()
})

describe('passenger lines to other worlds', () => {
  it('reserves working capital for occupied liners until they enter the return queue', () => {
    const { w, f, home, host } = s
    emigrate(w, f, [home])
    const ships = travellers(w).filter((ship) => ship.originId === home.id)
    const occupied = ships.reduce((n, ship) => n + ship.berths!, 0)
    expect(occupied).toBeGreaterThan(0)
    const line = home.liners!
    host.blockade = 'test'
    const reserve = ((line.seats + occupied) * line.berth) / 4
    line.cash = reserve
    emigrate(w, f, [home])
    expect(line.cash).toBe(reserve)
    line.cash += 120
    emigrate(w, f, [home])
    expect(line.cash).toBeCloseTo(reserve + 110, 8)
    for (const ship of ships) {
      delete w.ships[ship.id]
      line.away.push({ day: w.day + 30, seats: ship.berths! })
    }
    line.cash = reserve + 120
    emigrate(w, f, [home])
    expect(line.cash).toBeCloseTo(reserve + 110, 8)
  })

  it('sells berths to emigrants, who keep the rest of their savings', () => {
    const { w, f, home, host } = s
    const before = people(w),
      savings = purse(home),
      treasury = f.budget!.reserves,
      cash = reserves(host)
    emigrate(w, f, [home])
    const ships = travellers(w)
    expect(ships.length).toBeGreaterThan(0)
    expect(people(w)).toBe(before)
    const n = ships.reduce((a, x) => a + x.passengers, 0)
    expect(n).toBeLessThanOrEqual(3000)
    expect(n).toBeLessThanOrEqual(yearlyIntake(w, host))
    const aboard = ships.reduce(
      (a, x) => a + (x.savings ?? []).reduce((p, q) => p + q, 0),
      0,
    )
    const fares = ships.reduce((a, x) => a + x.fare! * x.passengers, 0)
    // Every coin that left the port is on board or was paid as a fare. The
    // nation and the firms of the town add their shares.
    const { state, host: taken, firms, self } = fareShares(f, f)
    const paid = savings - purse(home) - aboard
    const aid = treasury - f.budget!.reserves
    const hired = cash - reserves(host)
    expect(state + taken + firms + self).toBeCloseTo(1, 12)
    expect(paid / fares).toBeCloseTo(self, 6)
    expect(aid / fares).toBeCloseTo(state + taken, 4)
    expect(hired / fares).toBeCloseTo(firms, 6)
    expect(f.settlementBill ?? 0).toBeCloseTo(aid, 0)
    expect(home.liners!.cash).toBeGreaterThan(0)
    expect(home.liners!.cash).toBeLessThan(fares)
  })
  it('lands people and savings and brings the worn liners home', () => {
    const { w, f, home, host } = s
    emigrate(w, f, [home])
    const n = travellers(w).reduce((a, x) => a + x.passengers, 0)
    const aboard = travellers(w).flatMap((x) => x.savings ?? [])
    const start = host.population
    const saved: World = JSON.parse(JSON.stringify(w))
    for (const world of [w, saved]) {
      const arrival = Math.max(...travellers(world).map(t => t.route!.arrive))
      expect(arrival - world.day).toBeLessThanOrEqual(64)
      while (world.day < arrival) {
        world.day++
        advanceTravel(world)
      }
      expect(world.bases[host.id].population).toBe(start + n)
      expect(purse(world.bases[host.id])).toBeCloseTo(
        aboard.reduce((a, x) => a + x, 0),
        4,
      )
      const back = world.bases[home.id].liners!.away.reduce(
        (a, x) => a + x.seats,
        0,
      )
      expect(back).toBeGreaterThan(0.98 * n)
      expect(back).toBeLessThan(n)
    }
    expect(JSON.stringify(saved)).toBe(JSON.stringify(w))
  })
  it('leaves the savings of a lost ship to the heirs', () => {
    const { w, f, home } = s
    emigrate(w, f, [home])
    const [ship] = travellers(w)
    const aboard = ship.savings!.reduce((a, x) => a + x, 0)
    const before = purse(home)
    ship.checkedLeg = [
      ship.route!.from,
      ship.route!.to,
      ship.route!.depart,
    ].join('/')
    w.day = ship.route!.depart
    ship.route!.arrive = w.day + 9
    ship.failureDay = w.day += 2
    checkVoyages(w)
    expect(w.ships[ship.id]).toBeUndefined()
    expect(purse(home) - before).toBeCloseTo(aboard, 4)
    expect(home.liners!.away).toHaveLength(0)
  })
  it('does not sail to a town without beds, jobs or good relations', () => {
    const { w, f, home, host } = s
    host.capacity = host.population
    emigrate(w, f, [home])
    expect(travellers(w)).toHaveLength(0)
    expect(host.waiting).toBeGreaterThan(0)
    host.capacity = 80000
    host.labor!.unemployment = 0.3
    emigrate(w, f, [home])
    expect(travellers(w)).toHaveLength(0)
    host.labor!.unemployment = 0
    host.ownerId = 'f1'
    w.relations[relationKey('f0', 'f1')] = -40
    emigrate(w, f, [home])
    expect(travellers(w)).toHaveLength(0)
  })
  it('stays in port when the people cannot afford the voyage', () => {
    const { w, f, home } = s
    for (const g of home.households!.groups) g.savings = 0
    emigrate(w, f, [home])
    expect(travellers(w)).toHaveLength(0)
    expect(home.liners!.seats).toBe(3000)
  })
  it('orders a liner with money from investors when berths are short', () => {
    const { w, f, home } = s
    home.liners = line(0)
    delete home.buildUntil
    // A working dock with parts on the shelf
    home.facilities[5] = { type: '造船所', level: 3 }
    home.businesses!.造船所 = {
      ...home.businesses!.造船所,
      state: '稼働',
      rate: 1,
      workers: 100,
      openings: 100,
    }
    for (const i of [24, 34, 35, 36]) home.plant!.stock[i] = 1e9
    const funds = () =>
      Object.values(w.factions).reduce(
        (n, x) => n + (x.budget?.finance?.cash ?? 0),
        0,
      )
    const before = funds()
    emigrate(w, f, [home])
    const x = home.liners
    expect(x.away.length).toBe(1)
    expect(home.buildUntil).toBeGreaterThan(w.day)
    const bill = x.berth * x.away[0].seats
    expect((before - funds() - x.cash) / bill).toBeCloseTo(1, 5)
  })
})

describe('who pays the fare', () => {
  // Every other condition is the same. Only the nation's character differs.
  const plain = {
    welfare: 50,
    trade: 50,
    expansion: 50,
    caution: 50,
    military: 50,
    autonomy: 50,
    science: 50,
    control: 50,
  }
  function nation(values: Partial<typeof plain> = {}, course?: string) {
    const f = structuredClone(s.f)
    f.values = { ...plain, ...values }
    f.course = {
      name: (course ?? '均衡財政') as '均衡財政',
      since: 0,
      until: 1e9,
    }
    return f
  }
  it('follows the character of the nation and always adds up', () => {
    const base = fareShares(nation(), nation())
    const of = (values: Partial<typeof plain>, course?: string) => {
      const f = nation(values, course)
      const x = fareShares(f, f)
      expect(x.state + x.host + x.firms + x.self).toBeCloseTo(1, 12)
      return x
    }
    expect(of({ welfare: 90 }).state).toBeGreaterThan(base.state)
    expect(of({ welfare: 10 }).self).toBeGreaterThan(base.self)
    expect(of({ expansion: 90 }).state).toBeGreaterThan(base.state)
    expect(of({ trade: 90 }).firms).toBeGreaterThan(base.firms)
    expect(of({ caution: 90 }).state).toBeLessThan(base.state)
    expect(of({}, '福祉国家').state).toBeGreaterThan(base.state)
    // A course adds nothing to a character that already leans further.
    expect(of({ welfare: 95 }, '福祉国家')).toEqual(of({ welfare: 95 }))
    expect(fareReasons(nation())).toEqual([])
    expect(fareReasons(nation({ trade: 90 }))).toHaveLength(1)
  })
  it('lets the receiving nation settle its side first', () => {
    const trader = nation({ trade: 90 })
    const a = fareShares(nation({ welfare: 90 }), trader)
    const b = fareShares(nation({ welfare: 10 }), trader)
    expect(a.host + a.firms).toBeCloseTo(b.host + b.firms, 12)
    expect(a.self).toBeLessThan(b.self)
  })
  it('leaves the poor behind where migrants pay for themselves', () => {
    const run = (welfare: number) => {
      const { w, f, home } = setup()
      f.values = { ...plain, welfare }
      f.course = { name: '均衡財政', since: 0, until: 1e9 }
      emigrate(w, f, [home])
      const fare = travellers(w)[0].fare!
      const rich = setup()
      rich.f.values = f.values
      rich.f.course = f.course
      // Only a purse of 0.6 fares per head, except for the wealthy
      rich.home.households!.groups.forEach((g, i) => {
        g.savings = g.population * fare * (i === 1 ? 50 : 0.5)
      })
      emigrate(rich.w, rich.f, [rich.home])
      return travellers(rich.w).map((x) => x.savings!.map((n) => n > 0))
    }
    const poor = run(100).flat()
    expect(poor.filter(Boolean).length).toBeGreaterThan(1)
    for (const purse of run(0))
      expect(purse).toEqual([false, true, false, false])
  })
  it('shrinks or cancels the voyage of a payer without money', () => {
    const { w, f, home, host } = s
    const shop = host.businesses!.鉄鉱山
    emigrate(w, f, [home])
    const full = travellers(w).reduce((n, x) => n + x.passengers, 0)
    const due = travellers(w).reduce(
      (n, x) => n + x.fare! * x.passengers * x.fareShares!.firms,
      0,
    )
    const poor = setup()
    // A tenth of the cash covers a third of the first ship's share.
    poor.host.businesses!.鉄鉱山.reserves =
      (10 * due) / 3 / travellers(w).length
    emigrate(poor.w, poor.f, [poor.home])
    const few = travellers(poor.w)
    expect(few.length).toBeGreaterThan(0)
    expect(few.reduce((n, x) => n + x.passengers, 0)).toBeLessThan(full)
    const none = setup()
    none.host.businesses!.鉄鉱山.profit = -1
    emigrate(none.w, none.f, [none.home])
    expect(travellers(none.w)).toHaveLength(0)
    expect(none.home.liners!.seats).toBe(3000)
    expect(shop.reserves).toBeGreaterThan(0)
  })
})

describe('homes for newcomers', () => {
  it('builds beside the public works and sizes the block to the queue', () => {
    const { w, f, host } = s
    for (const b of [host]) {
      b.damage = b.unrest = 0
      for (const r of ['water', 'metal', 'energy', 'food', 'fuel'] as const)
        b.stock[r] = b.reserves[r]
    }
    supplySite(host)
    host.capacity = Math.ceil(host.population * 1.02)
    operateFacilities(w, host, f)
    const small = host.homesite!
    expect(small.target).toBe(-1)
    expect(host.construction?.target).not.toBe(-1)
    delete host.homesite
    host.waiting = 1e6
    operateFacilities(w, host, f)
    const large = host.homesite!
    expect(large.capacityAdded / small.capacityAdded).toBeCloseTo(4, 2)
    expect(large.units! / small.units!).toBeCloseTo(4, 2)
    const beds = host.capacity
    for (let i = 0; i < 40 && host.homesite === large; i++) build(w, host, f)
    expect(host.capacity).toBe(beds + large.capacityAdded)
  })
})

it('reads worlds saved before passenger lines existed', () => {
  const w = createWorld(1)
  for (const b of Object.values(w.bases)) {
    delete b.liners
    delete b.waiting
    delete b.homesite
  }
  for (let i = 0; i < 60; i++) step(w)
  expect(Object.values(w.bases).some((b) => b.liners)).toBe(true)
})
it('separates destination-specific demand while retaining unassigned legacy trips', () => {
  const x = line(500)
  x.sent = 100
  expect(competingBookings(x, 'mars')).toBe(100)
  x.destinations = { moon: 80, mars: 10 }
  expect(competingBookings(x, 'moon')).toBe(95)
  expect(competingBookings(structuredClone(x), 'mars')).toBe(60)
})

it('keeps occupied berths in the reserve when the port cannot form another party', () => {
  const { w, f, home } = s
  emigrate(w, f, [home])
  const occupied = travellers(w)
    .filter((ship) => ship.originId === home.id)
    .reduce((n, ship) => n + ship.berths!, 0)
  expect(occupied).toBeGreaterThan(0)
  home.population = 20000
  const x = home.liners!
  const reserve = (x.seats + occupied) * x.berth / 4
  x.cash = reserve + 120
  emigrate(w, f, [home])
  expect(x.cash).toBeCloseTo(reserve + 110, 8)
})

it('boards at a domestic surface port and returns people and berths separately on cancellation', () => {
  const { w, f, home, host } = s
  const port = found(w, f, 'colony', home.bodyId, '乗船港', 20000)
  port.households = structuredClone(home.households)
  port.plant = structuredClone(home.plant)
  port.liners = line(500)
  home.liners = line(0)
  const before = people(w)
  const population = home.population
  const local = port.population
  port.blockade = 'test'
  emigrate(w, f, [home, port])
  expect(travellers(w).some(t => t.passengerHomeId === home.id)).toBe(false)
  delete port.blockade
  emigrate(w, f, [home, port])
  const ship = travellers(w).find(t => t.passengerHomeId === home.id)!
  expect(ship.originId).toBe(port.id)
  expect(ship.targetId).toBe(host.id)
  expect(ship.route!.depart).toBeGreaterThan(w.day)
  expect(ship.route!.depart).toBeLessThanOrEqual(w.day + 60)
  expect(home.population).toBe(population - ship.passengers)
  expect(port.population).toBe(local)
  expect(port.liners.seats).toBe(500 - ship.passengers)
  expect(people(w)).toBe(before)
  const restored: World = structuredClone(w)
  restored.bases[port.id].blockade = 'test'
  advanceTravel(restored, [ship.id])
  expect(restored.bases[home.id].population).toBe(population)
  expect(restored.bases[port.id].liners!.away.at(-1)?.seats).toBe(ship.berths)
  expect(people(restored)).toBe(before)
})

describe('quarterly destination reviews', () => {
  beforeEach(() => {
    const { w, home } = s
    home.founded = w.day - 400
    home.damage = 0
    Object.assign(home.stock, home.reserves)
    w.wars = []
    home.liners = line(0)
  })

  it('retains only destinations, rechecks jobs and releases seats each month, including after reload', () => {
    const { w, f, home, host } = s
    const x = home.liners!
    x.away.push({ day: w.day + 30, seats: 500 })
    emigrate(w, f, [home])
    const first = x.survey!
    expect(first.sites).toContain(host.id)
    host.labor!.unemployment = 0.3
    w.day += 30
    emigrate(w, f, [home])
    expect(x.survey).toBe(first)
    expect(x.seats).toBe(500)
    expect(travellers(w)).toHaveLength(0)
    const restored: World = JSON.parse(JSON.stringify(w))
    for (const world of [w, restored]) {
      world.bases[host.id].labor!.unemployment = 0
      world.day += 30
      emigrate(world, world.factions[f.id], [world.bases[home.id]])
      expect(travellers(world).length).toBeGreaterThan(0)
    }
    expect(JSON.stringify(restored)).toBe(JSON.stringify(w))
    expect(x.survey).toBe(first)
    w.day += 30
    emigrate(w, f, [home])
    expect(x.survey!.quarter).toBe(first.quarter + 1)
  })

  it('books every other month with an interval of two and pays both months of dividends at once', () => {
    const { w, f, home } = s
    const x = home.liners!
    const serial = Number(f.id.slice(1))
    const month = () =>
      Math.floor((w.day - START_DAY) / 30) + serial + Math.floor(serial / 30)
    while (month() % 2 === 0) w.day += 30
    x.seats = 500
    x.cash = 1e9
    emigrate(w, f, [home], 2)
    expect(travellers(w)).toHaveLength(0)
    expect(x.cash).toBe(1e9)
    // An emergency at home does not wait.
    const crisis: World = structuredClone(w)
    crisis.bases[home.id].stock.water = 0
    emigrate(crisis, crisis.factions[f.id], [crisis.bases[home.id]], 2)
    expect(crisis.bases[home.id].liners!.survey).toBeDefined()
    expect(crisis.bases[home.id].liners!.cash).toBeGreaterThanOrEqual(1e9)
    w.day += 30
    const single: World = structuredClone(w)
    emigrate(w, f, [home], 2)
    expect(travellers(w).length).toBeGreaterThan(0)
    emigrate(single, single.factions[f.id], [single.bases[home.id]], 1)
    const fares = travellers(w).reduce((n, t) => n + t.fare! * t.passengers, 0)
    expect(fares).toBeGreaterThan(0)
    const paid = single.bases[home.id].liners!.cash - x.cash
    expect(paid / 1e9).toBeCloseTo(1 / 12, 3)
  })

  it('reviews blockades, supply shocks and propulsion improvements without waiting for the quarter', () => {
    const { w, f, home, host } = s
    const x = home.liners!
    emigrate(w, f, [home])
    expect(x.survey!.sites).toContain(host.id)
    host.blockade = 'test'
    w.day += 30
    emigrate(w, f, [home])
    expect(x.survey!.sites).not.toContain(host.id)
    delete host.blockade
    home.stock.water = 0
    emigrate(w, f, [home])
    expect(x.survey!.sites).toContain(host.id)
    home.stock.water = home.reserves.water
    x.closed.moon = w.day + 180
    f.tech.propulsion++
    w.day += 30
    emigrate(w, f, [home])
    expect(x.closed.moon).toBeUndefined()
  })
})
