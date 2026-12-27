import { expect, it } from 'vitest'
import {
  alternative,
  createWorld,
  receipts,
  pay,
  report,
  supportedCost,
} from '../../scripts/probe216'
import { relationKey } from './core'
import { layOutWorld } from './shapes'
import { lineKey, type SupplyLine } from './lines'
import type { Budget } from './budget'
import type { Deal } from './accounts'

function fixture(mode = 'trial') {
  const w = createWorld(0, mode)
  const [a, b, c] = Object.values(w.factions)
  const x = w.bases[a.capitalId],
    y = w.bases[b.capitalId]
  a.parentId = c.id
  a.bilateral = { [b.id]: 100, [c.id]: 500 }
  w.relations[relationKey(a.id, b.id)] = 5
  for (const f of [a, b])
    f.budget = { revenue: 1200, reserves: 500, spending: 120 } as Budget
  const shipment = {
    day: w.day,
    buyer: a.id,
    seller: b.id,
    from: y.id,
    to: x.id,
    quantity: 10,
    item: 31,
    value: 200,
  } as Deal
  w.unposted = [
    shipment,
    { ...shipment, seller: c.id, from: c.capitalId, value: 500 },
  ]
  receipts(w)
  w.unposted = []
  return { w, a, b, c, x, y, shipment }
}

it('chooses a demonstrated second source before submission and pays only for non-resale arrivals', () => {
  const { w, a, b, c, y, shipment } = fixture()
  y.blockade = 'f9'
  expect(alternative(w, a, '')).toBe(false)
  y.blockade = undefined
  expect(alternative(w, a, '')).toBe(true)
  expect(w.supportStudy![a.id].source).toBe(b.id)
  expect(supportedCost(w, b.id, a.id, 31, 1, 10)).toBe(9.5)
  expect(supportedCost(w, c.id, a.id, 31, 1, 10)).toBe(10)
  expect(supportedCost(w, b.id, a.id, 31, 100, 10)).toBe(9.99)
  expect(report(w)).toMatchObject({ chosen: 1, early: 1, aid: 0 })
  w.unposted = [
    { ...shipment, value: 10 },
    { ...shipment, resale: true },
    { ...shipment, quantity: 0 },
  ]
  receipts(w)
  expect(a.budget!.reserves).toBeCloseTo(500.49)
  expect(a.budget!.reserves + b.budget!.reserves).toBeCloseTo(1000)
  w.unposted = []
  for (let i = 0; i < 3; i++) receipts(w)
  expect(w.supportStudy![a.id]).toBeUndefined()
  expect(report(w)).toMatchObject({ fulfilled: 1, miss: 3, breaches: 1 })
  b.budget!.reserves = 10
  expect(pay(b, a, 0.01)).toBe(false)
})

it('checks cargo capacity, relation and fiscal room and resumes an active agreement', () => {
  const { w, a, b, x, y, shipment } = fixture()
  x.bodyId = 'moon'
  y.parked = []
  expect(alternative(w, a, '')).toBe(false)
  const key = lineKey(y, x, 31)
  w.lines = {
    [key]: { seller: b.id, buyer: a.id, quantity: 1, misses: 0 } as SupplyLine,
  }
  w.relations[relationKey(a.id, b.id)] = -10
  expect(alternative(w, a, '')).toBe(false)
  w.relations[relationKey(a.id, b.id)] = 0
  b.budget!.reserves = 10
  expect(alternative(w, a, '')).toBe(false)
  b.budget!.reserves = 500
  expect(alternative(w, a, '')).toBe(true)
  const saved = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(saved)
  for (const world of [saved, w]) {
    world.unposted = [shipment]
    receipts(world)
    world.unposted = []
    receipts(world)
  }
  expect(saved.supportStudy).toEqual(w.supportStudy)
  expect(saved.importsYear).toEqual(w.importsYear)
  expect(saved.factions[a.id].budget?.reserves).toBe(a.budget!.reserves)
  expect(saved.factions[b.id].budget?.reserves).toBe(b.budget!.reserves)
  b.overlordId = a.id
  receipts(w)
  expect(w.supportStudy![a.id]).toBeUndefined()
})

it('does not guarantee independence when a credible alternative covers little demand', () => {
  const { w, a, c } = fixture()
  expect(alternative(w, a, '')).toBe(true)
  a.values.autonomy = 0
  c.values = { ...a.values }
  a.bilateral = { [c.id]: a.accounts!.gdp }
  w.relations[relationKey(a.id, c.id)] = 100
  w.importsYear![a.id][c.id].value = 1e7
  expect(alternative(w, a, c.id)).toBe(false)
  const base = fixture('base')
  expect(alternative(base.w, base.a, '')).toBe(false)
  expect(base.w.supportStudy).toBeUndefined()
  expect(base.w.importsYear).toBeUndefined()
})

it('shares the provider spending cap across beneficiaries in one closing', () => {
  const { w, a, b, c, shipment } = fixture()
  expect(alternative(w, a, '')).toBe(true)
  c.budget = { ...a.budget! }
  c.parentId = b.id
  w.relations[relationKey(c.id, b.id)] = 10
  w.supportStudy![c.id] = { ...w.supportStudy![a.id] }
  w.unposted = [shipment, { ...shipment, buyer: c.id, to: c.capitalId }]
  receipts(w)
  expect(report(w).exhausted).toBe(1)
  expect(b.budget!.reserves).toBeCloseTo(499.02)
  expect(
    a.budget!.reserves + b.budget!.reserves + c.budget!.reserves,
  ).toBeCloseTo(1500)
})
