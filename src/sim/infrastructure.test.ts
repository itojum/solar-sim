import { corporateTax } from './tax'
import { expect, it } from 'vitest'
import { closeAccounts } from './accounts'
import { YEAR } from './core'
import { createWorld, step } from './index'
import { prepareInfrastructure, settleInfrastructure } from './infrastructure'
import { releaseWarrants } from './procurement'
import { workRate } from './construction'
import { berths } from './lines'
import { expired, foodOutlook, localShelfLife, storageDecay } from './spoilage'
import {
  infrastructureIndex,
  realPrices,
  recordVolumes,
  linkYear,
} from './chain'

function setup() {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const b = w.bases.b0,
    f = w.factions[b.ownerId]
  const p = b.plant!
  p.warrant = { owner: f.id, works: 400, arms: 0, civil: 0 }
  p.publicOrders = 0
  b.stock.energy = b.stock.fuel = 1
  b.maintenancePaid = 1
  b.labor!.employed = b.labor!.force
  b.dividends = 0
  prepareInfrastructure(b)
  const x = b.infrastructure!
  x.price = 1
  x.capacity = x.demand = 100
  return { w, b, p, f, x }
}

it('pays only the uncovered slots from merchant cash and settles each warrant once', () => {
  const { w, b, p, f, x } = setup()
  b.merchants = 35
  settleInfrastructure(b)
  expect([x.publicUnits, x.privateUnits, x.coverage]).toEqual([40, 35, 0.75])
  expect(p.publicOrders).toBe(40)
  expect(p.warrant!.civil).toBe(40)
  settleInfrastructure(b)
  const carrier = b.businesses!.貨物輸送
  expect(carrier.revenue).toBe(75)
  expect(
    b.dividends! + carrier.reserves + corporateTax(carrier.profit),
  ).toBeCloseTo(75, 8)
  expect(b.merchants).toBe(0)
  f.budget!.reserves = 500
  releaseWarrants(w)
  releaseWarrants(w)
  expect(f.budget!.reserves).toBe(460)
})

it('cannot exceed installed slots, spend another project’s grant, or stockpile unused capacity', () => {
  const { b, p, x } = setup()
  p.warrant!.civil = 390
  b.merchants = 200
  x.capacity = 50
  settleInfrastructure(b)
  expect([x.publicUnits, x.privateUnits, x.coverage]).toEqual([10, 40, 0.5])
  expect(b.merchants).toBe(160)
  p.warrant = undefined
  prepareInfrastructure(b)
  b.infrastructure!.demand = 0
  settleInfrastructure(b)
  expect(b.infrastructure).toMatchObject({
    publicCost: 0,
    privateCost: 0,
    coverage: 1,
  })
  expect(b.merchants).toBe(160)
})

it('installs actual civil equipment next closing and uses local power to run it', () => {
  const { b, p, x } = setup()
  x.capital = 10
  p.warrant!.civil = 40
  prepareInfrastructure(b)
  const built = b.infrastructure!
  expect(built.capacity).toBe(10)
  expect(built.investment).toBe(4)
  expect(built.capital).toBeGreaterThan(10)
  p.warrant = undefined
  prepareInfrastructure(b)
  expect(b.infrastructure!.capacity).toBe(built.capital)
  b.stock.energy = 0
  prepareInfrastructure(b)
  b.merchants = 100
  settleInfrastructure(b)
  expect(b.infrastructure!.coverage).toBe(0)
  expect(b.merchants).toBe(100)
})

it('limits logistics and work when uncovered, with no surcharge on fully serviced sites', () => {
  const { b, f, x } = setup()
  x.coverage = 1
  const slots = berths(b),
    speed = workRate(b),
    decay = storageDecay(b, f)
  x.coverage = 0
  expect(berths(b)).toBeLessThan(slots)
  expect(workRate(b)).toBeLessThan(speed)
  expect(storageDecay(b, f)).toBeGreaterThan(decay)
  const days = localShelfLife(b)
  expect(expired(3650, 10, days)).toBeGreaterThan(0)
  expect(foodOutlook(3650, 10, days).lost).toBeCloseTo(3650 / 4)
  delete b.infrastructure
  expect(berths(b)).toBe(slots)
})

it('chains only net public output and keeps private turnover out of growth', () => {
  const { w, b, x } = setup()
  b.merchants = 35
  settleInfrastructure(b)
  delete w.chain
  const opening = realPrices(w).infrastructure
  recordVolumes(w, b)
  const c = w.chain!
  expect(c.volume[infrastructureIndex]).toBe(40)
  expect(c.value[infrastructureIndex]).toBe(40)
  c.months = 11
  linkYear(w)
  expect(c.price[infrastructureIndex]).toBeCloseTo(x.price)
  expect(opening).toBeGreaterThan(0)
})

it('counts private handling on both sides and only government use in net GDP', () => {
  const { w, b } = setup()
  b.merchants = 35
  settleInfrastructure(b)
  const baseline = structuredClone(w)
  delete baseline.bases[b.id].infrastructure
  baseline.bases[b.id].plant!.publicOrders = 0
  const unit = realPrices(w).infrastructure
  closeAccounts(w)
  closeAccounts(baseline)
  const actual = b.accounts!,
    noService = baseline.bases[b.id].accounts!
  const annual = YEAR / 30
  expect(actual.gross - noService.gross).toBeCloseTo(75 * annual, 3)
  expect(actual.intermediate - noService.intermediate).toBeCloseTo(
    35 * annual,
    3,
  )
  expect(actual.gdp - noService.gdp).toBeCloseTo(40 * annual, 3)
  expect(actual.real - noService.real).toBeCloseTo(40 * unit * annual, 3)
  const audit = w.factions[b.ownerId].accounts!.audit!
  expect(
    audit.procurement -
      baseline.factions[b.ownerId].accounts!.audit!.procurement,
  ).toBeCloseTo(40 * annual, 3)
})
