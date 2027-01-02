import { it, expect } from 'vitest'
import { createWorld } from './index'
import { found, refresh, economy } from './economy'
import {
  reviewMethods,
  methodAdoption,
  initializeMethods,
  retrofitRate,
  conversionSections,
} from './methods'
import { breathe, recoverOxygen } from './localSupply'
import { initializeAcademy } from './labs'
import { countryTurn } from './rotation'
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

it('does not upgrade installed lines on discovery and pays for a retrofit in instalments, exactly once', () => {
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
  const paid = () => (1000 - b.businesses!.浄水施設.reserves) / order.cost
  const progress = order.done
  expect(progress).toBeGreaterThan(0)
  expect(paid()).toBeCloseTo(progress / order.duration)
  expect(b.stock.metal).toBeCloseTo(metal - order.metal * paid())
  b.blockade = 'f1'
  review()
  expect(order.done).toBe(progress)
  delete b.blockade
  for (let i = 0; i < 16; i++) review()
  refresh(b, f)
  expect(b.cycles!.ice).toBe(true)
  expect(methodAdoption(b, 'mining', 2).operating).toBeGreaterThan(0)
  expect(b.stock.metal).toBeCloseTo(metal - order.metal)
  expect(b.businesses!.浄水施設.reserves).toBeCloseTo(1000 - order.cost)
  expect(b.methodHistory!.浄水施設).toHaveLength(24)
})

it('records results only on the turn of the country, and trims saves from monthly sampling to the latest rows', () => {
  const { b, f, w, review } = caseStudy()
  const turns = []
  for (let i = 0; i < 6; i++) {
    const before = b.equipment?.浄水施設?.samples ?? 0
    review()
    if ((b.equipment!.浄水施設.samples ?? 0) > before) turns.push(i)
  }
  expect(turns).toHaveLength(2)
  expect(turns[1] - turns[0]).toBe(3)
  // 旧版の12期分。head=12は3行目が最も古いことを表す。
  const x = b.equipment!.浄水施設
  b.methodHistory!.浄水施設 = Array.from({ length: 72 }, (_, i) => Math.floor(i / 6))
  x.head = 12
  x.samples = 12
  while (countryTurn(f, w.day + 30) === undefined) review()
  const loaded = structuredClone({ w, b, f })
  review()
  const rows = b.methodHistory!.浄水施設
  expect(rows).toHaveLength(24)
  expect(rows.slice(6)).toEqual([11, 0, 1].flatMap((n) => Array(6).fill(n)))
  expect(rows[0]).toBe(100)
  expect(x.samples).toBe(4)
  loaded.w.day += 30
  reviewMethods(loaded.w, loaded.b, loaded.f)
  expect(loaded.b.methodHistory).toEqual(b.methodHistory)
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
  for (let i = 0; i < 3; i++) review()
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

it('converts a large plant slowly at the same monthly cost, pauses without money and still finishes', () => {
  const small = caseStudy(),
    large = caseStudy()
  const start = (c: typeof small, workers: number) => {
    c.b.local!.levels.mining =
      c.f.knowledge!.levels.mining =
      c.f.tech.mining =
        2
    const s = c.b.businesses!.浄水施設
    s.workers = workers
    s.jobs = workers
    c.b.academy!.engineers = workers
    c.b.stock.metal = c.b.stock.energy = 1e6
    c.f.tech.life = c.f.knowledge!.levels.life = c.b.local!.levels.life = 1
    for (let i = 0; i < 4 && !c.b.equipment?.浄水施設.trial; i++) c.review()
    return c.b.equipment!.浄水施設
  }
  const a = start(small, 40),
    z = start(large, 3e8)
  const quick = a.trial!,
    slow = z.trial!
  const sections = conversionSections(3e8, 2, 'mining')
  expect(sections).toBeGreaterThan(15)
  expect(slow.duration).toBeCloseTo(quick.duration * sections)
  expect(slow.cost / slow.duration).toBeCloseTo(quick.cost / quick.duration)
  // Only one section is ever offline.
  expect(1 - retrofitRate(large.b, '浄水施設')).toBeCloseTo(
    (1 - retrofitRate(small.b, '浄水施設')) / sections,
  )
  const shop = large.b.businesses!.浄水施設
  shop.reserves = 0
  const before = slow.done
  large.review()
  expect(z.trial!.done).toBe(before)
  shop.reserves = 1e6
  let months = 0
  while (z.trial && months < 1000) {
    large.review()
    months++
  }
  expect(z.levels.mining).toBe(2)
  expect(months).toBeGreaterThan(15)
  // Every later generation takes longer, and more so for a large plant.
  for (let level = 3; level <= 5; level++) {
    expect(conversionSections(3e8, level, 'automation')).toBeGreaterThan(
      1.5 * conversionSections(3e8, level - 1, 'automation'),
    )
    expect(conversionSections(40, level, 'automation')).toBe(1)
    // Equipment of a single field reaches large sites sooner.
    expect(conversionSections(3e8, level, 'medicine')).toBeLessThan(
      conversionSections(3e8, level, 'automation'),
    )
  }
})
