import { it, expect } from 'vitest'
import { coldWorld, createWorld } from './index'
import { empty } from './core'
import { found } from './economy'
import { launch, transfer, arrivals } from './logistics'
import { checkVoyages } from './voyage'
import { assignFreighter, roundTrip } from './haul'
import { advanceYards, beginOverhaul, canBuild } from './shipyard'
import { fillDepot, migrateDocks } from './depot'
import { load } from './shipCosts'

const size = { mass: 20, volume: 20 }
function setup() {
  const w = createWorld(2026),
    a = w.bases.b0,
    f = w.factions[a.ownerId]
  const b = found(w, f, 'colony', 'moon', '給油試験', 10000)
  b.status = 'stable'
  b.stock.fuel = b.reserves.fuel = 10000
  b.stock.energy = 10000
  w.day += 30
  const r = transfer(w, a.bodyId, b.bodyId, f)!
  const direct = roundTrip(w, a, b, r, size)!
  expect(direct.freighter.refuel).toBeUndefined()
  fillDepot(w, b)
  const d = b.depot!
  expect(d.free + b.stock.fuel).toBe(10000)
  d.unitCost = 0.01
  const uncommitted = structuredClone(d)
  const plan = roundTrip(w, a, b, r, size)!
  expect(d).toEqual(uncommitted)
  expect(plan.cost.fuel).toBeLessThan(direct.cost.fuel)
  expect(plan.depotCr).toBeGreaterThan(0)
  const s = launch(w, 'cargo', f, a, r, b.id, plan.cost)
  load(a, empty(), plan.cost)
  assignFreighter(s, plan, w)
  expect(d.reserved).toBeGreaterThan(0)
  expect(d.reserved + d.free).toBeCloseTo(d.intake)
  return { w, a, b, d, r, s }
}

it('escrows destination propellant, reconciles evaporation once and returns the original vessel', () => {
  const { w, a, b, d, r, s } = setup()
  const fuel = b.stock.fuel
  w.day = r.arrive
  arrivals(w)
  const back = w.ships[s.id]
  expect(d.delivered).toBeGreaterThan(0)
  expect(d.reserved).toBe(0)
  expect(d.calls).toBe(1)
  expect(b.stock.fuel).toBeCloseTo(fuel)
  expect(d.lost).toBeGreaterThan(0)
  expect(d.delivered + d.lost + d.free).toBeCloseTo(d.intake)
  w.day = back.route!.arrive
  arrivals(w)
  expect(a.parked?.some((h) => h.hullId === s.freighter?.hullId)).toBe(true)
  expect(d.calls).toBe(1)
})

it('cancels a lost ship reservation and never credits an unperformed refuel', () => {
  const { w, d, r, s } = setup()
  w.day = r.depart + 1
  s.checkedLeg = [r.from, r.to, r.depart].join('/')
  s.failureDay = w.day
  checkVoyages(w)
  expect(w.ships[s.id]).toBeUndefined()
  expect(d.calls).toBe(0)
  expect(d.reserved).toBe(0)
  expect(d.free + d.lost).toBeCloseTo(d.intake)
})

it('holds a stranded vessel and reschedules the return from the actual port', () => {
  const { w, b, d, r, s } = setup()
  b.blockade = 'f1'
  w.day = r.arrive
  arrivals(w)
  const back = w.ships[s.id]
  expect(back.route).toBeUndefined()
  expect(back.waitingFuel).toBe(w.day)
  expect(d.calls).toBe(0)
  delete b.blockade
  w.day += 15
  arrivals(w)
  expect(back.route!.depart).toBeGreaterThan(w.day)
  expect(d.calls).toBe(1)
  expect(d.reserved).toBe(0)
})

it('consumes paid materials and a shared slip to upgrade an older engine without erasing fatigue', () => {
  const w = coldWorld(2026),
    b = w.bases.b0,
    f = w.factions.f0
  const h = b.parked![0]
  const prior = b.stock.metal
  h.usage!.wear = 0.8
  h.usage!.dv = 60
  h.usage!.days = 480
  f.tech.propulsion = 3
  if (b.equipment?.造船所) b.equipment.造船所.levels.propulsion = 3
  migrateDocks(w)
  expect(h.engine).toBe(1)
  expect(beginOverhaul(w, b, size, 12, 0.08)).toBe(true)
  expect(canBuild(b, 22)).toBe(false)
  expect(b.parked!.includes(h)).toBe(false)
  const order = b.shipOrders![0]
  expect(order.service).toBe('機関換装')
  expect(h.engine).toBe(1)
  expect(prior - b.stock.metal).toBeCloseTo(order.cost.metal)
  for (let i = 0; i < order.days; i++) {
    w.day++
    advanceYards(w)
  }
  expect(b.parked!.includes(h)).toBe(true)
  expect(h.engine).toBe(3)
  expect(h.usage!.wear).toBeGreaterThan(0)
  expect(h.usage!.wear).toBeLessThan(0.8)
  expect(h.usage!.dv).toBe(60)
  expect(h.usage!.days).toBe(480)
})

it('routes a returning freighter via lunar fuel and records each physical leg once', () => {
  const w = createWorld(2026),
    earth = w.bases.b0,
    f = w.factions.f0
  f.tech.propulsion = 3
  const moon = found(w, f, 'colony', 'moon', '月面貯蔵庫', 10000)
  const mars = found(w, f, 'colony', 'mars', '火星貿易港', 10000)
  moon.status = mars.status = 'stable'
  moon.stock.fuel = moon.reserves.fuel = 50000
  moon.stock.energy = 50000
  mars.parked = [
    { ...earth.parked!.pop()!, home: mars.id, bodyId: 'mars', engine: 3 },
  ]
  w.day += 30
  fillDepot(w, moon)
  moon.depot!.unitCost = 0.005
  w.markets!.mars = {
    ...w.markets!.earth,
    prices: { ...w.markets!.earth.prices, fuel: 30 },
  }
  const r = transfer(w, 'mars', 'earth', f)!
  const p = roundTrip(w, mars, earth, r, size)!
  expect(p.freighter.refuel?.hop?.to).toBe('moon')
  const s = launch(w, 'cargo', f, mars, r, earth.id, p.cost)
  load(mars, empty(), p.cost)
  assignFreighter(s, p, w)
  w.day = r.arrive
  arrivals(w)
  const back = w.ships[s.id]
  expect(back.route!.to).toBe('moon')
  w.day = back.route!.arrive
  arrivals(w)
  expect(back.route!.to).toBe('mars')
  expect(moon.depot!.calls).toBe(1)
  w.day = back.route!.arrive
  arrivals(w)
  expect(w.freightHistory!.map((e) => e.to)).toEqual(['earth', 'moon', 'mars'])
  expect(mars.parked!.length).toBe(1)
})

it('uses emergency stores only at a co-located friendly port and releases escrow after a reload', () => {
  const { w, a, b, r, s } = setup()
  b.blockade = 'f1'
  w.day = r.arrive
  arrivals(w)
  const copy = JSON.parse(JSON.stringify(w)) as typeof w
  const local = found(
    copy,
    copy.factions[a.ownerId],
    'colony',
    'moon',
    '救援港',
    25000,
  )
  local.status = 'stable'
  local.stock = { ...local.reserves }
  const fuel = local.stock.fuel
  const originFuel = copy.bases[a.id].stock.fuel
  copy.day += 30
  arrivals(copy)
  expect(copy.ships[s.id].originId).toBe(local.id)
  expect(copy.ships[s.id].waitingFuel).toBeUndefined()
  expect(local.stock.fuel).toBeLessThan(fuel)
  expect(copy.bases[a.id].stock.fuel).toBe(originFuel)
  const tank = copy.bases[b.id].depot!
  expect(tank.reserved).toBe(0)
  expect(tank.free + tank.lost).toBeCloseTo(tank.intake)
})

it('does not turn a permanently isolated vessel into a new ship at its home port', () => {
  const { w, a, b, d, r, s } = setup()
  b.blockade = 'f1'
  w.day = r.arrive
  arrivals(w)
  w.day += 180
  arrivals(w)
  expect(d.reserved).toBe(0)
  expect(d.calls).toBe(0)
  expect(w.ships[s.id]).toBeUndefined()
  expect(a.parked?.some((h) => h.hullId === s.freighter!.hullId)).toBe(false)
  expect(w.chronicle.at(-1)?.text).toContain('退役')
})
