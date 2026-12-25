import { it, expect } from 'vitest'
import { createWorld } from './index'
import { found, refresh, economy } from './economy'
import {
  reviewMethods,
  methodAdoption,
  initializeMethods,
  retrofitRate,
} from './methods'
import { breathe, recoverOxygen } from './localSupply'
import { initializeAcademy } from './labs'
import { sponsorYard } from './investment'
import { revive, abandon, canGrow, canTour } from './stability'

function caseStudy() {
  const w = createWorld(2026),
    f = w.factions.f0
  const b = found(w, f, 'colony', 'moon', '氷床試験場', 10000)
  initializeAcademy(b)
  b.businesses = {
    浄水施設: {
      state: '稼働',
      rate: 1,
      reserves: 1000,
      profit: 10,
      losses: 0,
      reason: '',
      jobs: 40,
      workers: 40,
      revenue: 100,
      payroll: 20,
    },
  }
  const review = () => {
    w.day += 30
    reviewMethods(w, b, f)
  }
  return { w, f, b, review }
}

it('does not upgrade installed lines on discovery and pays for a staggered retrofit exactly once', () => {
  const { b, f, review } = caseStudy()
  b.local!.levels.mining = f.knowledge!.levels.mining = f.tech.mining = 2
  refresh(b, f)
  expect(b.cycles!.ice).toBe(false)
  expect(methodAdoption(b, 'mining', 2).operating).toBe(0)
  const metal = b.stock.metal
  const eq = b.equipment!.浄水施設
  b.stock.energy = 0
  for (let i = 0; i < 3; i++) review()
  expect(eq.reason).toContain('電力')
  expect(b.stock.metal).toEqual(metal)
  b.stock.energy = b.reserves.energy
  for (let i = 0; i < 3 && !eq.trial; i++) review()
  const order = eq.trial!
  expect(retrofitRate(b, '浄水施設')).toBeLessThan(1)
  expect(b.stock.metal).toBeCloseTo(metal - order.metal)
  b.blockade = 'f1'
  review()
  expect(order.done).toBe(0)
  delete b.blockade
  for (let i = 0; i < 16; i++) review()
  refresh(b, f)
  expect(b.cycles!.ice).toBe(true)
  expect(methodAdoption(b, 'mining', 2).operating).toBeGreaterThan(0)
  expect(b.stock.metal).toBeCloseTo(metal - order.metal)
  expect(b.businesses!.浄水施設.reserves).toBeCloseTo(1000 - order.cost)
  expect(b.methodHistory!.浄水施設).toHaveLength(72)
})

it('uses actual local retained earnings for a shipyard conversion and never pays wage arrears twice', () => {
  const { b } = caseStudy()
  b.facilities.push({ type: '造船所', level: 1 })
  const shop = {
    ...b.businesses!.浄水施設,
    reserves: 0,
    capacity: 20,
    arrears: 2,
  }
  b.businesses!.造船所 = shop
  expect(sponsorYard(b, shop, 5)).toBe(true)
  expect(shop.reserves).toBe(19)
  expect(shop.arrears).toBe(2)
  expect(shop.reserves + b.businesses!.浄水施設.reserves).toBe(1000)
  expect(sponsorYard(b, shop, 5)).toBe(true)
  expect(shop.reserves).toBe(19)
})
it('recycles only consumed supplies; power interruption removes recovery and stops electrolysis', () => {
  const { w, b, f } = caseStudy()
  b.local!.levels.life = f.tech.life = 5
  delete b.equipment
  initializeMethods(b, f)
  refresh(b, f)
  const c = b.cycles!
  expect(c.electrolysis).toBe(true)
  expect(recoverOxygen(b, 10)).toBe(10)
  breathe(b, 2, 2)
  const net = recoverOxygen(b, 10)
  expect(net).toBeGreaterThan(8)
  expect(net).toBeLessThan(10)
  b.stock.energy = 0
  expect(recoverOxygen(b, 10)).toBe(10)
  economy(b, ++w.day)
  expect(c.recycled).toBe(0)
  expect(c.lostFuel).toBeCloseTo(c.fuel)
  b.stock.energy = b.reserves.energy
  b.facilities[0].level = 0
  refresh(b, f)
  const before = b.stock.water
  economy(b, ++w.day)
  expect(b.stock.water).toBeLessThan(before)
  expect(c.waterRecovery).toBe(0)
})

it('reduces harvest without fertilizer, suspends births during oxygen shortages and retains damage on resettlement', () => {
  const { w, b, f, review } = caseStudy()
  b.local!.levels.life = f.tech.life = 4
  delete b.equipment
  initializeMethods(b, f)
  const c = b.cycles!
  b.stock.food = 0.3 * b.reserves.food
  refresh(b, f)
  const full = b.normalFood
  expect(full).toBeGreaterThan(0)
  c.fertilizer = 0
  refresh(b, f)
  expect(b.normalFood).toBeCloseTo(0.62 * full)
  c.oxygenCoverage = 0
  expect(canGrow(b)).toBe(false)
  expect(canTour(w, b)).toBe(false)
  review()
  b.damage = 0.4
  abandon(w, b, 'テスト')
  economy(b, ++w.day)
  revive(w, b)
  expect(b.damage).toBeGreaterThan(0.4)
  expect(c.oxygenReserve).toBe(0)
  review()
  expect(b.methodHistory!.浄水施設.every(Number.isFinite)).toBe(true)
})

it('with the same knowledge a labour-rich site can modernise while an outpost without engineers waits', () => {
  const { b, f, w } = caseStudy()
  const poor = structuredClone(b)
  poor.academy!.engineers = 0
  poor.local!.levels.automation =
    b.local!.levels.automation =
    f.knowledge!.levels.automation =
    f.tech.automation =
      2
  for (let i = 0; i < 13; i++) {
    w.day += 30
    reviewMethods(w, b, f)
    reviewMethods(w, poor, f)
  }
  expect(b.equipment!.浄水施設.levels.automation).toEqual(2)
  expect(poor.equipment!.浄水施設.levels.automation).toEqual(1)
  expect(poor.equipment!.浄水施設.reason).toContain('技術者')
  expect(poor.stock.metal).toBeGreaterThan(b.stock.metal)
})
