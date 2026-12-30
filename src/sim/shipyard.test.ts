import { expect, it } from 'vitest'
import { coldWorld, relationKey, resources } from './index'
import { YEAR } from './core'
import { found } from './economy'
import { closeAccounts } from './accounts'
import { closeBudget } from './budget'
import {
  shipParts,
  requestFreighter,
  advanceYards,
  canBuild,
  yardCapacity,
  yardDays,
  receiveHull,
  type IncomingHulls,
} from './shipyard'
import { arrivals, transfer } from './logistics'
import { moorings, roundTrip } from './haul'
import { checkVoyages } from './voyage'
import { shipIds, withShipIds } from './shipIds'

const medium = { mass: 350, volume: 500 }
function local() {
  const w = coldWorld(2026),
    a = w.bases.b0,
    f = w.factions[a.ownerId]
  delete a.parked
  for (const b of Object.values(w.bases)) if (b !== a) b.blockade = 'f0'
  return { w, a, f }
}

it('requires a working slip and paid parts even before the first cargo quote', () => {
  const { w, a } = local()
  const p = a.plant!
  delete a.dockParts
  const dock = a.facilities.pop()!
  expect(requestFreighter(w, a, medium)).toBe(false)
  a.facilities.push(dock)
  for (const item of shipParts) {
    const old = p.stock[item]
    p.stock[item] = 0
    expect(requestFreighter(w, a, medium)).toBe(false)
    p.stock[item] = old
  }
  a.buildUntil = w.day + 1
  expect(requestFreighter(w, a, medium)).toBe(false)
  w.day++
  const lots = p.stock.slice(),
    stock = { ...a.stock }
  expect(requestFreighter(w, a, medium)).toBe(true)
  expect(requestFreighter(w, a, medium)).toBe(false)
  expect(a.parked).toBeUndefined()
  const order = a.shipOrders![0]
  expect(canBuild(a, 22)).toBe(false)
  for (const r of resources)
    expect(a.stock[r] + order.cost[r]).toBeCloseTo(stock[r])
  shipParts.forEach((id, j) => {
    expect(p.stock[id] + order.parts[j]).toBeCloseTo(lots[id])
    expect(p.used[id]).toBe(order.parts[j])
  })
  expect(order.days).toBeGreaterThan(1)
  // A second slip builds a second ship. It does not hurry the first.
  dock.level = 2
  expect(yardDays(a, order.hull.hullMass)).toBe(order.days)
  expect(yardCapacity(a)).toBe(2)
  expect(canBuild(a, 22)).toBe(true)
  a.buildUntil = w.day + 1
  expect(yardCapacity(a, w.day)).toBe(1)
  delete a.buildUntil
  dock.level = 1
  a.blockade = 'f2'
  w.day++
  advanceYards(w)
  expect(order.progress).toBe(0)
  delete a.blockade
  for (let i = 0; i < order.days; i++) {
    expect(a.parked).toBeUndefined()
    w.day++
    advanceYards(w)
  }
  expect(a.shipOrders).toBeUndefined()
  expect(a.parked![0].hullId).toBe(order.hull.hullId)
  expect(a.parked![0].built).toBe(w.day)
  expect(requestFreighter(w, a, medium)).toBe(false)
})

function purchase() {
  const w = coldWorld(2026),
    yard = w.bases.b0,
    seller = w.factions.f0,
    buyer = w.factions.f1
  const target = found(w, buyer, 'colony', 'moon', '氷採掘基地', 0)
  for (const b of Object.values(w.bases))
    if (b !== yard && b !== target) b.blockade = 'f0'
  w.relations[relationKey(seller.id, buyer.id)] = 95
  closeAccounts(w)
  closeBudget(w)
  buyer.budget!.reserves = 1000
  return { w, yard, buyer, seller, target }
}
it('accounts for a foreign freighter on both sides exactly once', () => {
  const { w, target, buyer, seller } = purchase()
  expect(requestFreighter(w, target, medium)).toBe(true)
  const price = Object.values(w.ships)[0].delivery!.priceCr
  expect(price).toBeGreaterThan(0)
  expect(buyer.settlementBill).toBe(price)
  expect(seller.yardReceipts).toBe(price)
  for (const amount of [price, 0]) {
    closeBudget(w)
    expect(buyer.budget!.settlement).toBeCloseTo((amount * YEAR) / 30)
    expect(seller.budget!.yardSales).toBeCloseTo((amount * YEAR) / 30)
  }
})

it('includes a newly purchased ferry in the current market before the next hail', () => {
  const { w, target } = purchase()
  const due: IncomingHulls = new Map()
  withShipIds(w, () => {
    expect(requestFreighter(w, target, medium, undefined, undefined, due)).toBe(
      true,
    )
    const ferry = Object.values(w.ships)[0]
    expect(shipIds(w)).toEqual([ferry.id])
    expect(due.get(target.id)?.[ferry.id]).toBe(ferry)
    expect(due.has(ferry.originId!)).toBe(false)
  })
})

it('moves money and an actual hull, never supplying a distant unmanned port before arrival', () => {
  const { w, yard, buyer, seller, target } = purchase()
  const id = yard.parked![0].hullId
  const cash = buyer.budget!.reserves,
    receipts = seller.budget!.reserves
  const fuel = yard.stock.fuel
  expect(requestFreighter(w, target, medium)).toBe(true)
  const s = Object.values(w.ships)[0],
    d = s.delivery!
  expect(s.route?.from).toBe(yard.bodyId)
  expect(s.route?.to).toBe(target.bodyId)
  expect(s.route!.arrive).toBeGreaterThan(w.day)
  expect(yard.parked!.some((h) => h.hullId === id)).toBe(false)
  expect(d.hull.originYard).toBe(yard.id)
  expect(d.hull.acquisition).toBe('purchase')
  expect(d.hull.builder).toBe(seller.id)
  expect(d.priceCr).toBeGreaterThan(0)
  expect(cash - buyer.budget!.reserves).toBeCloseTo(d.priceCr)
  expect(seller.budget!.reserves - receipts).toBeCloseTo(d.priceCr)
  expect(yard.stock.fuel).toBeLessThan(fuel)
  // The same cargo, still waiting the next day, is not a second order.
  w.day++
  expect(requestFreighter(w, target, medium)).toBe(false)
  expect(Object.keys(w.ships)).toHaveLength(1)
  receiveHull(w, s)
  expect(target.parked).toBeUndefined()
  const route = transfer(w, target.bodyId, yard.bodyId, buyer)!
  expect(roundTrip(w, target, yard, route, medium)).toBeNull()
  w.day = s.route!.arrive
  arrivals(w)
  expect(target.parked![0].hullId).toBe(id)
  expect(target.parked![0].usage!.wear).toBeGreaterThan(0)
  expect(w.ships[s.id]).toBeUndefined()
  expect(
    roundTrip(
      w,
      target,
      yard,
      transfer(w, target.bodyId, yard.bodyId, buyer)!,
      medium,
    )?.freighter.hullId,
  ).toBe(id)
})
it('requires funds and trade permission, and removes lost vessels from both ports', () => {
  const { w, yard, buyer, seller, target } = purchase()
  buyer.budget!.reserves = 0
  expect(requestFreighter(w, target, medium)).toBe(false)
  buyer.budget!.reserves = 1000
  w.relations[relationKey(seller.id, buyer.id)] = -5
  expect(requestFreighter(w, target, medium)).toBe(false)
  expect(yard.parked).toHaveLength(2)
  w.relations[relationKey(seller.id, buyer.id)] = 90
  expect(requestFreighter(w, target, medium)).toBe(true)
  const s = Object.values(w.ships)[0],
    r = s.route!
  s.checkedLeg = [r.from, r.to, r.depart].join('/')
  w.day = r.depart + 1
  s.failureDay = w.day
  checkVoyages(w)
  w.day = r.arrive
  arrivals(w)
  expect(yard.parked).toHaveLength(1)
  expect(target.parked).toBeUndefined()
  expect(w.ships[s.id]).toBeUndefined()
})
it('rechecks a reopened slip before using the cached supplier order', () => {
  const { w, a, f } = local()
  const mine = found(w, f, 'colony', 'moon', '採掘基地', 0)
  a.blockade = 'closed'
  expect(requestFreighter(w, mine, medium)).toBe(false)
  delete a.blockade
  expect(requestFreighter(w, mine, medium)).toBe(true)
  expect(a.shipOrders?.[0].targetId).toBe(mine.id)
})

it('orders from a domestic shipyard and waits through both fabrication and ferrying', () => {
  const { w, a, f } = local()
  const mine = found(w, f, 'colony', 'moon', '採掘基地', 0)
  expect(requestFreighter(w, mine, medium)).toBe(true)
  const order = a.shipOrders![0]
  expect(order.targetId).toBe(mine.id)
  expect(requestFreighter(w, mine, medium)).toBe(false)
  expect(Object.keys(w.ships)).toHaveLength(0)
  for (let i = 0; i < order.days; i++) {
    w.day++
    advanceYards(w)
  }
  const s = Object.values(w.ships)[0]
  expect(s.delivery!.priceCr).toBe(0)
  expect(s.cost!.fuel).toBeGreaterThan(0)
  expect(a.parked).toBeUndefined()
  expect(mine.parked).toBeUndefined()
  w.day = s.route!.arrive
  arrivals(w)
  expect(mine.parked![0].hullId).toBe(order.hull.hullId)
})

it('cannot originate cargo at an isolated Pluto mine even with ample raw materials', () => {
  const { w, a, f } = local()
  f.tech.propulsion = f.tech.automation = f.tech.shipbuilding = 5
  const port = found(w, f, 'colony', 'pluto', '冥王星鉱区', 0)
  a.blockade = 'rival'
  for (const r of resources) port.stock[r] = 1e6
  for (const i of shipParts) port.plant!.stock[i] = 1e5
  const route = transfer(w, 'pluto', 'earth', f)!
  expect(route).toBeTruthy()
  expect(canBuild(port, 20)).toBe(false)
  expect(requestFreighter(w, port, medium)).toBe(false)
  expect(roundTrip(w, port, a, route, medium)).toBeNull()
  expect(Object.keys(w.ships)).toHaveLength(0)
  expect(port.shipOrders).toBeUndefined()
})

it('renews an aging full fleet at 2500 without scrapping a hull on an unfunded request', () => {
  const w = coldWorld(2026),
    a = w.bases.b0,
    f = w.factions[a.ownerId]
  w.day = 182621.5
  f.tech.propulsion = f.tech.shipbuilding = f.tech.navigation = 5
  a.equipment!.造船所.levels = { ...f.tech }
  const mine = found(w, f, 'colony', 'moon', '鉱山', 1000)
  for (const b of Object.values(w.bases)) if (b !== a) b.blockade = 'f1'
  const initial = a.parked![0]
  const full = moorings(a)
  a.parked = Array.from({ length: full }, (_, i) => ({
    ...initial,
    hullId: 'worn' + i,
    usage: { ...initial.usage!, buildTech: 5, wear: 0.985 },
  }))
  const route = transfer(w, 'earth', 'moon', f)!
  expect(roundTrip(w, a, mine, route, medium)).toBeNull()
  const stock = a.stock.metal,
    p = a.plant!,
    old = p.stock[35]
  delete a.dockParts
  p.stock[35] = 0
  expect(requestFreighter(w, a, medium, route)).toBe(false)
  expect(a.parked).toHaveLength(full)
  expect(a.recycling).toBeUndefined()
  p.stock[35] = old
  expect(requestFreighter(w, a, medium, route)).toBe(true)
  expect(a.parked).toHaveLength(full - 1)
  const order = a.shipOrders![0]
  expect(a.recycling!.metal).toBeGreaterThan(0)
  expect(a.recycling!.metal).toBeLessThanOrEqual(initial.hullMass / 2)
  expect(a.stock.metal + order.cost.metal).toBeCloseTo(
    stock + a.recycling!.metal,
  )
  expect(p.stock[1]).toBe(a.stock.metal)
  expect(requestFreighter(w, a, medium, route)).toBe(false)
  expect(a.recycling!.count).toBe(1)
  for (let i = 0; i < order.days; i++) {
    w.day++
    advanceYards(w)
  }
  expect(a.parked).toHaveLength(full)
  const r = transfer(w, 'earth', 'moon', f)!
  expect(roundTrip(w, a, mine, r, medium)?.freighter.hullId).toBe(
    order.hull.hullId,
  )
})

it('releases a continuously disabled yard after 90 days and allows foreign purchase', () => {
  const { w, yard, buyer, target, seller } = purchase()
  const spare = w.bases.b2
  delete yard.parked
  expect(requestFreighter(w, target, medium)).toBe(true)
  const order = yard.shipOrders![0],
    prior = yard.stock.metal
  expect(order.buyer).toBe(buyer.id)
  expect(order.hull.ownerId).toBe(seller.id)
  const tick = (days: number) => {
    for (let i = 0; i < days; i++) {
      w.day++
      advanceYards(w)
    }
  }
  yard.damage = 0.5
  tick(89)
  yard.damage = 0
  tick(1)
  expect(order.progress).toBe(1)
  yard.damage = 0.5
  tick(89)
  delete spare.blockade
  w.relations[relationKey(spare.ownerId, buyer.id)] = 95
  expect(requestFreighter(w, target, medium)).toBe(false)
  expect(yard.recycling).toBeUndefined()
  tick(1)
  expect(yard.shipOrders).toBeUndefined()
  expect(yard.parked).toBeUndefined()
  expect(yard.stock.metal - prior).toBeCloseTo(order.cost.metal / 2)
  expect(yard.recycling?.count).toBe(1)
  expect(requestFreighter(w, target, medium)).toBe(true)
  expect(Object.values(w.ships)[0]?.originId).toBe(spare.id)
  tick(1)
  expect(yard.recycling?.count).toBe(1)
})

it('matches a blockade and subsequent delivery in Zig', async () => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, a } = local()
  delete a.dockParts
  expect(requestFreighter(w, a, medium)).toBe(true)
  const ref = structuredClone(w)
  function run(w: typeof ref) {
    const b = w.bases.b0
    b.blockade = 'f2'
    w.day++
    advanceYards(w)
    delete b.blockade
    const n = b.shipOrders![0].days
    for (let i = 0; i < n; i++) {
      w.day++
      advanceYards(w)
    }
    return [b.shipOrders, b.parked]
  }
  const expected = run(ref)
  const e = testEngine()
  setEngine(e)
  try {
    expect(run(w)).toEqual(expected)
    expect(e.world!.counts[26]).toBeGreaterThan(1)
  } finally {
    setEngine(undefined)
  }
})
