import { expect, it } from 'vitest'
import { coldWorld, createWorld, relationKey, step } from './index'
import { hasParts } from './dockParts'
import { fundExpedition } from './colonization'
import { found } from './economy'
import { equipmentUpkeep, maintenanceUnits, nextSlip } from './facilities'
import { transfer } from './logistics'
import { colonyYard } from './missionYard'
import { material } from './materialId'
import { requestFreighter, yardCapacity } from './shipyard'
import { reviewYard, turnAway } from './yardBusiness'

const cargo = { mass: 320, volume: 520 }
function fixture() {
  const w = coldWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  delete b.parked
  for (const c of Object.values(w.bases)) if (c !== b) c.blockade = 'f2'
  return { w, b, f }
}

it('adds a slip only while a working yard keeps turning customers away', () => {
  const { w, b, f } = fixture()
  reviewYard(w, b, f)
  const shop = b.businesses!.造船所
  shop.state = '稼働'
  expect(nextSlip(b)).toBeUndefined()
  for (let i = 0; i < 12; i++) {
    b.yardActivity ??= { sales: 0, cost: 0 }
    b.yardActivity.sales = 1e4
    for (let k = 0; k < 3; k++) turnAway(b)
    w.day += 30
    reviewYard(w, b, f)
  }
  expect(b.yardActivity!.backlog).toBeGreaterThan(0.6)
  const slip = nextSlip(b)!
  expect(slip.slips).toBe(1)
  expect(slip.units).toBeGreaterThan(0)
  shop.arrears = 1
  expect(nextSlip(b)).toBeUndefined()
  shop.arrears = 0
  shop.earningsTrend = -1
  expect(nextSlip(b)).toBeUndefined()
  shop.earningsTrend = 1
  b.businesses!.造船所.state = '休止'
  expect(nextSlip(b)).toBeUndefined()
})

it('gives up slips that stay empty, but never the last one', () => {
  const { w, b, f } = fixture()
  b.facilities[5].level = 3
  b.yardActivity = { sales: 0, cost: 0 }
  const levels: number[] = []
  reviewYard(w, b, f)
  for (let i = 0; i < 60; i++) {
    b.businesses!.造船所.reserves = 1e6
    w.day += 30
    reviewYard(w, b, f)
    levels.push(b.facilities[5].level)
  }
  expect(levels[21]).toBe(3)
  expect(levels.at(-1)).toBe(1)
})

it('refuses to lay down a hull that its trade would never repay', () => {
  const { w, b, f } = fixture()
  found(w, f, 'colony', 'moon', '採掘基地', 0)
  const route = transfer(w, 'earth', 'moon', f)!
  const stock = { ...b.stock }
  expect(requestFreighter(w, b, cargo, route, 1e-6)).toBe(false)
  expect(b.shipOrders).toBeUndefined()
  expect(b.stock).toEqual(stock)
  w.day++
  expect(requestFreighter(w, b, cargo, route, 1e9)).toBe(true)
  expect(b.shipOrders).toHaveLength(1)
})

it('buys a settlers’ ship from a foreign yard and pays its treasury', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const f = w.factions.f1,
    origin = w.bases[f.capitalId],
    yard = Object.values(w.bases).find(
      (b) =>
        b.bodyId === 'earth' &&
        b.ownerId !== f.id &&
        b.facilities[5]?.level &&
        hasParts(b, 400),
    )!
  const seller = w.factions[yard.ownerId]
  for (const b of Object.values(w.bases))
    if (b !== origin && b !== yard) b.blockade = 'x'
  w.relations[relationKey(f.id, seller.id)] = 60
  origin.facilities[5].level = 0
  yard.businesses!.造船所.state = '稼働'
  yard.businesses!.造船所.rate = 1
  yard.businesses!.造船所.workers = yard.businesses!.造船所.openings = 2
  origin.plant!.stock[material] = 1000
  expect(yardCapacity(origin)).toBe(0)
  const booking = colonyYard(w, origin, f)
  expect(booking?.yard).toBe(yard)
  const route = transfer({ day: booking!.ready }, 'earth', 'moon', f)!
  expect(
    colonyYard(w, origin, f, {
      skip: origin,
      latest: booking!.ready - 1,
      mass: () => 400,
    }),
  ).toBeUndefined()
  expect(
    colonyYard(w, origin, f, {
      skip: origin,
      latest: booking!.ready,
      mass: () => 400,
    })?.yard,
  ).toBe(yard)
  expect(
    colonyYard(w, origin, f, {
      skip: origin,
      latest: booking!.ready,
      mass: () => 1e20,
    }),
  ).toBeUndefined()
  const total = f.budget!.reserves + seller.budget!.reserves
  const metal = yard.stock.metal,
    own = f.budget!.reserves,
    theirs = seller.budget!.reserves,
    bills = f.settlementBill ?? 0
  const expedition = fundExpedition(w, f, origin, route, 10000)!
  expect(expedition.ready).toBe(booking!.ready)
  const paid = own - f.budget!.reserves,
    received = seller.budget!.reserves - theirs
  expect(received).toBeGreaterThan(0)
  expect(paid).toBeGreaterThan(received)
  expect(paid).toBeCloseTo(f.settlementBill! - bills, 4)
  expect(seller.yardReceipts).toBeCloseTo(received, 4)
  expect(yard.stock.metal).toBeLessThan(metal)
  expect(yard.buildUntil).toBe(booking!.ready)
  expect(origin.buildUntil).toBeUndefined()
  expect(f.budget!.reserves + seller.budget!.reserves).toBeCloseTo(
    total - paid + received,
    4,
  )
  // Sanctions close the yard to this customer.
  delete yard.buildUntil
  expect(colonyYard(w, origin, f)?.yard).toBe(yard)
  w.relations[relationKey(f.id, seller.id)] = -30
  expect(colonyYard(w, origin, f)).toBeUndefined()
})

it('keeps up a slip for its ships, not for the city around it', () => {
  const { b } = fixture()
  b.industry = 1
  const small = equipmentUpkeep(b, 5) / maintenanceUnits(b)
  b.industry = 1e6
  expect(small).toBeGreaterThan(0.03)
  expect(equipmentUpkeep(b, 5) / maintenanceUnits(b)).toBeLessThan(1e-4)
  const one = equipmentUpkeep(b, 5)
  b.facilities[5].level = 4
  expect(equipmentUpkeep(b, 5)).toBeCloseTo(4 * one)
})

it('restores slips, backlog and hails from a save and continues identically', () => {
  const w = createWorld(0)
  for (let i = 0; i < 400; i++) step(w)
  const b = w.bases.b0
  b.facilities[5].level = 3
  b.yardActivity = { sales: 0, cost: 0, refused: 2, backlog: 0.9 }
  b.hails = { day: w.day, count: 2 }
  const copy = JSON.parse(JSON.stringify(w)) as typeof w
  for (let i = 0; i < 400; i++) {
    step(w)
    step(copy)
  }
  // A cleared optional field drops out of the save and is appended when it is
  // set again, so only the order of the keys may differ.
  const saved = (x: typeof w) => JSON.parse(JSON.stringify(x)) as typeof w
  expect(saved(copy)).toEqual(saved(w))
}, 60_000)

it('retires surplus slips sooner under distress while preserving mission capacity', () => {
  const { w, b, f } = fixture()
  reviewYard(w, b, f)
  const dock = b.facilities[5]
  dock.level = 8
  Object.assign(b.businesses!.造船所, { delinquent: 3, earningsTrend: -1 })
  b.yardActivity = { sales: 0, cost: 0, idle: 5 }
  reviewYard(w, b, f)
  expect(dock.level).toBe(6)
  dock.level = 2
  b.buildUntil = w.day + 30
  b.shipOrders = [{} as NonNullable<typeof b.shipOrders>[number]]
  b.yardActivity.idle = 5
  Object.assign(b.businesses!.造船所, { delinquent: 3, earningsTrend: -1 })
  reviewYard(w, b, f)
  expect(dock.level).toBe(2)
})
