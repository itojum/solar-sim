import { beforeEach, describe, expect, it } from 'vitest'
import { createWorld, relationKey, step, type World } from './index'
import { found } from './economy'
import { emigrate, yearlyIntake, type Line } from './emigration'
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
const travellers = (w: World) =>
  Object.values(w.ships).filter((s) => s.berths !== undefined)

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
  host.capacity = 80000
  host.status = 'stable'
  host.stability = 90
  for (const x of [...host.facilities, host.habitat!]) x.level = 3
  for (const g of home.households!.groups) g.savings = Math.max(g.savings, 1e8)
  home.liners = line(3000)
  return { w, f, home, host }
}
let s: ReturnType<typeof setup>
beforeEach(() => {
  s = setup()
})

describe('passenger lines to other worlds', () => {
  it('sells berths to emigrants, who keep the rest of their savings', () => {
    const { w, f, home, host } = s
    const before = people(w),
      savings = purse(home),
      treasury = f.budget!.reserves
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
    // host treasury adds what the savings do not cover, at most half.
    const paid = savings - purse(home) - aboard
    const aid = treasury - f.budget!.reserves
    expect((paid + aid) / fares).toBeCloseTo(1, 6)
    expect(aid / fares).toBeLessThanOrEqual(0.5)
    expect(aid / f.budget!.reserves).toBeLessThan(0.07)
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
      for (let i = 0; i < 4; i++) {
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
