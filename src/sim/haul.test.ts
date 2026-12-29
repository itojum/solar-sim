import { expect, it } from 'vitest'
import { coldWorld, createWorld, resources, relationKey } from './index'
import { found } from './economy'
import { commerce } from './commerce'
import {
  loadRatio,
  fitCargo,
  cargoSize,
  maxQuantity,
  newFreighter,
  servicePlan,
  wearForLeg,
} from './freighter'
import { arrivals, transfer } from './logistics'
import { available, moorings, parkHull, roundTrip, turnAround } from './haul'
import { products, retention } from './products'
import { shipGroups, withShipIds } from './shipIds'
import { checkVoyages } from './voyage'
import { baseline, empty, YEAR } from './core'
import {
  advanceYards,
  requestFreighter,
  trackHull,
  type IncomingHulls,
} from './shipyard'

function dispatch() {
  const w = coldWorld(2026)
  const a = w.bases.b0,
    b = found(w, w.factions.f1, 'colony', 'moon', '帰港試験', 20000)
  // Keep one pre-existing vessel to track the same hull over multiple sorties.
  a.parked!.length = 1
  for (const port of Object.values(w.bases)) {
    if (port !== a && port !== b) {
      port.blockade = 'f3'
      continue
    }
    port.merchants = 1e7
    const p = port.plant!
    p.made.fill(0)
    p.used.fill(0)
    p.target.fill(100000)
    p.stock.fill(68000)
    p.price = products.map((x) => x.price)
    p.unitCost = [...p.price]
    p.embeddedFreight = products.map(() => 0)
    for (let i = 0; i < 5; i++) {
      const r = resources[i]
      p.target[i] = port.reserves[r]
      p.stock[i] = port.stock[r] = port.reserves[r] * 0.9
    }
  }
  w.relations[relationKey(a.ownerId, b.ownerId)] = 90
  a.plant!.stock[21] = 100000
  a.plant!.price[21] = 16
  a.plant!.unitCost![21] = 12
  a.plant!.embeddedFreight![21] = 2.4
  b.plant!.stock[21] = 0
  b.plant!.price[21] = 58
  const before = { ...a.stock }
  commerce(w)
  const s = Object.values(w.ships)[0]
  return { w, a, b, s, before }
}

it('keeps the same hull visible on its return, then rebuilds after closing', () => {
  const { w, a, b, s } = dispatch()
  withShipIds(
    w,
    () => {
      const g = shipGroups(w)!
      expect(g.bound.get(b.id)).toEqual([s.id])
      expect(g.hulls.get(a.id)).toEqual([s.id])
      const back = turnAround(w, s)!
      expect(back.targetId).toBe(a.id)
      expect(shipGroups(w)?.bound.get(a.id)).toEqual([back.id])
      expect(w.ships[back.id]).toBe(back)
    },
    29,
  )
  w.day++
  withShipIds(
    w,
    () => {
      expect(shipGroups(w)).toBeUndefined()
      w.ships[s.id].ownerId = b.ownerId
    },
    0,
  )
  w.day++
  withShipIds(
    w,
    () => {
      const g = shipGroups(w)!
      expect(g.bound.get(a.id)).toEqual([s.id])
      expect(g.bound.has(b.id)).toBe(false)
      expect(g.owner.get(b.ownerId)).toEqual([s.id])
    },
    1,
  )
})

it('caps mixed cargo on both dimensions and rejects impossible loads', () => {
  const w = createWorld(812),
    f = w.factions.f0
  const request = { ...empty(), food: 30000, water: 11000 }
  const size = cargoSize(fitCargo(f, request))
  expect(loadRatio(size, newFreighter(f, 'b0', size))).toBeCloseTo(1)
  expect(() => newFreighter(f, 'b0', cargoSize(request))).toThrow(RangeError)
})

it.each([
  [30, 350, 500, true],
  [31, 350, 500, false],
  [30, 351, 500, false],
  [30, 350, 501, false],
] as const)(
  'matches a fleet scan for a return in %i days and cargo of %i mass, %i volume',
  (days, mass, volume, waits) => {
    const { w, a, s } = dispatch()
    s.returnRoute!.arrive = w.day + days
    s.freighter!.maxMass = 350
    s.freighter!.maxVolume = 500
    const copy = structuredClone(w)
    const due: IncomingHulls = new Map()
    trackHull(due, s, w.day)
    // A second hail that day needs another ship, even when the first can wait.
    for (let n = 1; n <= 2; n++) {
      const size = { mass, volume }
      expect(requestFreighter(w, a, size, undefined, undefined, due)).toBe(
        requestFreighter(copy, copy.bases[a.id], size),
      )
      expect(a.hails?.count).toBe(n)
      expect(a.shipOrders).toEqual(copy.bases[a.id].shipOrders)
      expect(a.dispatchHold).toEqual(copy.bases[a.id].dispatchHold)
      if (n === 1)
        expect(a.dispatchHold?.reason === '配備船の到着待ち').toBe(waits)
    }
  },
)

it('prepays an empty return, keeps the same hull and never books a second purchase', () => {
  const { w, a, b, s, before } = dispatch()
  const h = s.freighter!,
    c = s.contract!
  expect(h.returnCr).toBeGreaterThan(0)
  expect(h.assetCr).toBeGreaterThan(0)
  expect(h.reserve.fuel).toBeGreaterThan(0)
  expect(loadRatio(h, h)).toBeLessThanOrEqual(1.000001)
  expect(c.procurement).toBeCloseTo(12 * c.quantity)
  expect(c.upstreamFreightCr).toBeCloseTo(c.quantity * 2.4)
  const paid = { ...a.stock }
  for (const r of resources) expect(paid[r] + s.cost![r]).toBeCloseTo(before[r])
  a.plant!.embeddedFreight![21] = 0
  a.plant!.unitCost![21] = 1
  w.day = s.route!.arrive
  arrivals(w)
  const back = w.ships[s.id]
  expect(back.freighter!.leg).toBe('empty')
  expect(back.cost).toEqual(empty())
  expect(back.name).toBe(s.name)
  expect(back.route).toEqual(s.returnRoute)
  expect(back.freighter!.hullMass).toBe(h.hullMass)
  expect(back.route!.depart).toBeGreaterThan(s.route!.arrive)
  expect(b.plant!.embeddedFreight![21]).toBeGreaterThanOrEqual(2.4)
  w.day = back.route!.arrive
  arrivals(w)
  expect(w.ships[s.id]).toBeUndefined()
  expect(w.unposted).toHaveLength(1)
  expect(w.freightHistory?.map((x) => x.kind)).toEqual(['outbound', 'empty'])
  expect(a.stock).toEqual(paid)
})

function backhaul() {
  const { w, a, b, s } = dispatch()
  b.status = 'stable'
  b.stability = 100
  for (const facility of b.facilities) facility.level = 3
  b.habitat!.level = 3
  b.balance.water = 100
  b.plant!.stock[28] = 100000
  b.plant!.price[28] = 10
  b.plant!.unitCost![28] = 6
  a.plant!.stock[28] = 0
  a.plant!.price[28] = 40
  w.day = s.route!.arrive
  return { w, a, b, s }
}

it('includes earlier returns and mixed cargo when several freighters turn around together', () => {
  const { w, a, s } = backhaul()
  const capacity = maxQuantity(w.factions[s.ownerId], 28, s.freighter!)
  const demand = capacity * 1.5 + 7
  a.plant!.stock[28] = 0.68 * a.plant!.target[28] - demand
  const ids = [s.id, 'second', 'third']
  for (const id of ids.slice(1)) w.ships[id] = { ...structuredClone(s), id }
  // This ship is still in transit and has the same item in two consignments.
  const cargo = { ...s.contract!, item: 28, quantity: 4 }
  w.ships.due = {
    ...s,
    id: 'due',
    route: s.returnRoute,
    targetId: a.id,
    contract: cargo,
    parcels: [{ contract: { ...cargo, quantity: 3 } }],
  }
  const separate = structuredClone(w)
  const scheduled = structuredClone(w)
  withShipIds(scheduled, () => arrivals(scheduled, ids), 2)
  for (const id of ids) arrivals(separate, [id])
  expect(scheduled.ships).toEqual(separate.ships)
  arrivals(w, ids)
  expect(w.ships).toEqual(separate.ships)
  expect(w.ships[s.id].contract!.quantity).toBeCloseTo(capacity)
  expect(w.ships.second.contract!.quantity).toBeCloseTo(capacity / 2)
  expect(w.ships.third.contract).toBeUndefined()
})

it('subtracts consignments on their final road leg before purchasing return cargo', () => {
  const { w, a, b, s } = backhaul()
  a.plant!.stock[28] = 0.68 * a.plant!.target[28] - 20
  w.lastMile = [
    {
      ownerId: b.ownerId,
      targetId: a.id,
      originId: b.id,
      route: { ...s.returnRoute!, arrive: w.day + 2 },
      contract: { ...s.contract!, item: 28, quantity: 14 },
    },
  ]
  arrivals(w, [s.id])
  expect(w.ships[s.id].contract?.quantity).toBeCloseTo(6)
})

it('drops an undelivered contract before the next return is priced', () => {
  const { w, a, b, s } = backhaul()
  const demand = 20
  a.plant!.stock[28] = 0.68 * a.plant!.target[28] - demand
  // The goods are still expected when the first carrier arrives, but the
  // buyer no longer owns the port and the intervening delivery falls through.
  w.ships.due = {
    ...s,
    id: 'due',
    route: { ...s.returnRoute!, depart: w.day - 1, arrive: w.day },
    originId: b.id,
    targetId: a.id,
    freighter: undefined,
    contract: { ...s.contract!, item: 28, quantity: demand, buyer: b.ownerId },
  }
  w.ships.second = { ...structuredClone(s), id: 'second' }
  arrivals(w, [s.id, 'due', 'second'])
  expect(w.ships[s.id].contract).toBeUndefined()
  expect(w.ships.due).toBeUndefined()
  expect(w.ships.second.contract?.item).toBe(28)
  expect(w.ships.second.contract?.quantity).toBeCloseTo(demand)
})

it('sells profitable return cargo on the actual carrier with only incremental fuel', () => {
  const { w, a, b, s } = backhaul()
  const fuel = b.stock.fuel,
    metal = b.stock.metal
  arrivals(w)
  const back = w.ships[s.id]
  expect(back.freighter!.leg).toBe('backhaul')
  expect(back.contract!.item).toBe(28)
  expect(back.contract!.seller).toBe(b.ownerId)
  expect(back.ownerId).toBe(a.ownerId)
  expect(back.cost!.fuel).toBeGreaterThan(0)
  expect(b.stock.fuel + back.cost!.fuel).toBeCloseTo(fuel)
  expect(b.stock.metal).toBe(metal)
  expect(a.plant!.stock[28]).toBe(0)
  const share = back.contract!.sharedCr!
  expect(share).toBeGreaterThan(0)
  const before = w.factions[back.ownerId].tradeProfit ?? 0
  const quantity = back.contract!.quantity
  w.day = back.route!.arrive
  arrivals(w)
  expect(a.plant!.stock[28]).toBeCloseTo(
    quantity * retention(28, back.route!.arrive - back.route!.depart),
  )
  expect(w.unposted!.at(-1)!.seller).toBe(b.ownerId)
  expect(w.factions[back.ownerId].tradeProfit! - before).toBeCloseTo(share, 7)
  expect(w.unposted!.at(-1)!.profit).toBeGreaterThan(0)
  expect(w.freightHistory?.map((x) => x.kind)).toEqual(['outbound', 'backhaul'])
})

it('writes off lost freight once with no fictitious return', () => {
  const { w, s } = dispatch()
  const cost = s.contract!.cost
  s.checkedLeg = [s.route!.from, s.route!.to, s.route!.depart].join('/')
  w.day = s.route!.depart + 1
  s.failureDay = w.day
  checkVoyages(w)
  arrivals(w)
  expect(w.ships[s.id]).toBeUndefined()
  expect(w.unposted!.at(-1)!.profit).toBeCloseTo(-cost)
  expect(w.freightHistory).toHaveLength(1)
  expect(w.freightHistory![0].arrived).toBe(false)
})

it('keeps a serviced short-haul vessel beyond eight trips, until its structure is spent', () => {
  const { w, a, s } = dispatch()
  const serial = s.freighter!.hullId!
  const ids = new Set<string>()
  for (let trip = 1; trip <= 9; trip++) {
    if (trip > 1) {
      w.day += 30
      commerce(w)
    }
    const out = Object.values(w.ships)[0]
    expect(out.freighter!.hullId).toBe(serial)
    expect(out.freighter!.voyage).toBe(trip)
    expect(out.freighter!.assetCr).toBe(s.freighter!.assetCr)
    if (trip > 1) {
      expect(out.cost!.metal).toBeLessThan(out.freighter!.hullMass * 0.2)
      expect(out.cost!.metal).toBeGreaterThan(0)
    }
    expect(a.parked).toBeUndefined()
    ids.add(out.id)
    w.day = out.route!.arrive
    arrivals(w)
    expect(a.parked).toBeUndefined()
    w.day = out.returnRoute!.arrive
    arrivals(w)
    expect(a.parked).toHaveLength(1)
    const u = a.parked![0].usage!
    expect(u.days).toBeGreaterThan(0)
    expect(u.dv).toBeGreaterThan(0)
    expect(u.maintenanceCr).toBeGreaterThan(0)
    expect(w.freightHistory?.at(-1)?.usage).toEqual(u)
  }
  expect(ids.size).toBe(9)
  a.parked![0].usage!.wear = 0.999
  w.day += 30
  commerce(w)
  expect(Object.values(w.ships)).toHaveLength(0)
  const order = a.shipOrders![0]
  for (let i = 0; i < order.days; i++) {
    w.day++
    advanceYards(w)
  }
  commerce(w)
  const replacement = Object.values(w.ships)[0]
  expect(replacement.freighter!.voyage).toBe(1)
  expect(replacement.freighter!.hullId).not.toBe(serial)
})

it('quotes reuse without mutating the pool or retrofitting the historical dry mass', () => {
  const { w, a, b, s } = dispatch()
  w.day = s.route!.arrive
  arrivals(w)
  w.day = s.returnRoute!.arrive
  arrivals(w)
  const saved = structuredClone(a.parked)
  const faction = w.factions[a.ownerId]
  faction.tech.shipbuilding = 5
  const preview = () =>
    roundTrip(
      w,
      a,
      b,
      transfer(w, 'earth', 'moon', w.factions[a.ownerId])!,
      s.freighter!,
    )!
  expect(preview().freighter.hullId).toBe(s.freighter!.hullId)
  expect(preview().freighter.hullMass).toBe(s.freighter!.hullMass)
  expect(a.parked).toEqual(saved)
  a.ownerId = 'f1'
  expect(preview()).toBeNull()
  a.ownerId = faction.id
  w.day += Math.ceil(21 * YEAR)
  expect(preview().freighter.voyage).toBe(2)
  expect(preview().freighter.hullId).toBe(s.freighter!.hullId)
  expect(a.parked).toEqual(saved)
})

it('bounds berths and refuses to park foreign or unarrived ships', () => {
  const { w, a, s } = dispatch()
  w.day = s.route!.arrive
  arrivals(w)
  const returning = w.ships[s.id]
  parkHull(w, returning)
  expect(a.parked).toBeUndefined()
  w.day = returning.route!.arrive
  returning.bodyId = returning.route!.to
  parkHull(w, { ...returning, ownerId: 'f1' })
  expect(a.parked).toBeUndefined()
  const room = moorings(a)
  expect(room).toBeGreaterThanOrEqual(8)
  for (let i = 0; i < room + 3; i++)
    parkHull(w, {
      ...returning,
      freighter: { ...returning.freighter!, hullId: 'trial' + i },
    })
  expect(a.parked).toHaveLength(room)
  expect(new Set(a.parked?.map((h) => h.hullId)).size).toBe(room)
})

it('increases wear with flight time and burns, and mitigates it with paid upkeep and technology', () => {
  const basic = servicePlan(1, 0, 1, 1)
  const minimal = servicePlan(1, 0, 0, 1)
  const advanced = servicePlan(5, 0, 1, 5)
  const r = { depart: 0, arrive: 10, dv: 5 }
  const wear = wearForLeg(r, basic.wearRate)
  expect(wearForLeg({ ...r, arrive: 600 }, basic.wearRate)).toBeGreaterThan(
    wear,
  )
  expect(wearForLeg({ ...r, dv: 42 }, basic.wearRate)).toBeGreaterThan(wear)
  expect(wearForLeg(r, minimal.wearRate)).toBeGreaterThan(wear)
  expect(wearForLeg(r, advanced.wearRate)).toBeLessThan(wear)
  expect(servicePlan(1, 0.8, 1, 1).factor).toBeGreaterThan(basic.factor)
})

it('charges maintenance from the actual material reserve for the two legs', () => {
  const { w, a, b, s } = dispatch()
  w.day = s.route!.arrive
  arrivals(w)
  w.day = s.returnRoute!.arrive
  arrivals(w)
  const h = a.parked![0],
    r = transfer(w, 'earth', 'moon', w.factions[a.ownerId])!
  const preview = () => roundTrip(w, a, b, r, s.freighter!)!
  const full = preview()
  const duration =
    s.route!.arrive -
    s.route!.depart +
    s.returnRoute!.arrive -
    s.returnRoute!.depart
  expect(h.usage!.days).toBe(duration)
  expect(h.usage!.dv).toBeCloseTo(s.route!.dv + s.returnRoute!.dv)
  a.maintenancePaid = 0.5
  const reduced = preview()
  expect(reduced.cost.metal).toBeCloseTo(full.cost.metal / 2)
  expect(reduced.cost.energy).toBeLessThan(full.cost.energy)
  expect(reduced.freighter.service!.wearRate).toBeGreaterThan(
    full.freighter.service!.wearRate,
  )
  expect(full.freighter.service!.materialsCr).toBeCloseTo(
    full.cost.metal * w.markets!.earth.prices.metal,
  )
})

it('dismantles an exhausted freighter only once and recovers no more than the free storage', () => {
  const { w, a, s } = dispatch()
  w.day = s.route!.arrive
  arrivals(w)
  const returning = w.ships[s.id]
  w.day = returning.route!.arrive
  returning.bodyId = returning.route!.to
  returning.freighter!.usage!.wear = 0.999
  a.stock.metal = a.reserves.metal - 0.5
  parkHull(w, { ...returning, ownerId: 'f1' })
  expect(a.recycling).toBeUndefined()
  parkHull(w, returning)
  expect(a.parked).toBeUndefined()
  expect(a.recycling).toMatchObject({ count: 1, metal: 0.5, last: w.day })
  expect(a.stock.metal).toBe(a.reserves.metal)
  a.stock.metal -= 1
  parkHull(w, returning)
  expect(a.recycling?.count).toBe(1)
  expect(a.stock.metal).toBe(a.reserves.metal - 1)
})

it('screens each hull by its engine, keeps ties in order and uses local navigation', () => {
  const w = createWorld(2026)
  const a = w.bases.b0
  const f = w.factions[a.ownerId]
  const b = found(w, f, 'colony', 'moon', '機関試験', 10000)
  f.tech.propulsion = f.tech.navigation = 5
  a.local = { levels: baseline(), progress: baseline() }
  a.local.levels.propulsion = 3
  const [first, second] = a.parked!
  first.engine = 1
  second.engine = 2
  const out = { ...transfer(w, 'earth', 'moon', f)!, dv: 6 }
  const back = {
    ...transfer({ day: out.arrive + 1 }, 'moon', 'earth', f)!,
    dv: 4,
  }
  const quote = () => roundTrip(w, a, b, out, { mass: 20, volume: 20 }, back)
  const plan = quote()!
  expect(plan.freighter.hullId).toBe(second.hullId)
  expect(plan.freighter.engine).toBe(2)
  expect(plan.freighter.service!.wearRate).toBe(
    servicePlan(second.usage!.buildTech, 0, a.maintenancePaid ?? 1, 1).wearRate,
  )
  expect(f.tech.propulsion).toBe(5)
  expect(a.local.levels.propulsion).toBe(3)
  first.engine = 2
  expect(quote()!.freighter.hullId).toBe(first.hullId)
  back.dv = 11
  expect(quote()).toBeNull()
  second.engine = undefined
  expect(quote()!.freighter.engine).toBe(3)
})

it('retains the earliest equal hull but prices a less worn or lighter alternative', () => {
  const w = coldWorld(2026)
  const a = w.bases.b0
  const f = w.factions[a.ownerId]
  const b = found(w, f, 'colony', 'moon', '整備費比較', 10000)
  const route = transfer(w, a.bodyId, b.bodyId, f)!
  const first = a.parked![0]
  const second = { ...structuredClone(first), hullId: 'alternative' }
  a.parked = [first, second]
  const plan = () => roundTrip(w, a, b, route, { mass: 20, volume: 20 })!
  const tie = plan()
  expect(tie.freighter.hullId).toBe(first.hullId)
  second.usage!.wear = 0.35
  expect(plan()).toEqual(tie)
  first.usage!.wear = 0.4
  expect(plan().freighter.hullId).toBe(second.hullId)
  first.usage!.wear = second.usage!.wear = 0
  second.hullMass *= 0.95
  expect(plan().freighter.hullId).toBe(second.hullId)
})

it('applies the minimum round-trip wear for each build level at the retirement boundary', () => {
  const port = createWorld(2026).bases.b0
  const hull = port.parked![0]
  for (const build of [1, 5, 1]) {
    hull.usage!.buildTech = build
    const minimum =
      2 *
      wearForLeg(
        { depart: 0, arrive: 1, dv: 0.8 },
        servicePlan(build, 0, 1, 5).wearRate,
      )
    hull.usage!.wear = 1 - minimum
    expect(available(port, hull)).toBe(false)
    hull.usage!.wear -= 1e-9
    expect(available(port, hull)).toBe(true)
  }
})
