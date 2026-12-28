import { newHouseholds } from './households'
import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { demographicMonth, planPopulation } from './demography'
import { livingServices, prepareServices, services } from './services'
import {
  livingStandard,
  localLivingScore,
  purchasingPower,
  settleAmenities,
} from './living'

function fixture() {
  const w = coldWorld(2026)
  const b = w.bases.b0
  prepareServices(b)
  const market = b.serviceMarket!
  for (const key of services) market[key].served = market[key].need = 100
  return { b, market, f: w.factions[b.ownerId] }
}

it('scores visits even when high prices mask missed appointments', () => {
  const { b, market } = fixture()
  expect(livingServices(b)).toBe(1)
  for (const key of services) market[key].served = 68
  market.介護.served = 43.4
  market.情報通信.served += 24.6
  market.介護.price *= 10
  expect(livingServices(b)).toBeCloseTo(0.68)
  expect(settleAmenities(b).care).toBeCloseTo(Math.sqrt(0.434 * 0.68) * 0.75)
  const limited = livingStandard([b])!.score
  market.介護.served = 68
  market.情報通信.served = 68
  expect(livingStandard([b])!.score).toBeGreaterThan(limited)
  market.情報通信.served += 24.6
  market.介護.need = market.介護.served = 0
  expect(livingServices(b)).toBeGreaterThan(0.68)
  for (const key of services) market[key].need = 0
  expect(livingServices(b)).toBeUndefined()
})

it.each(['医療', '介護'] as const)(
  'tracks family strain and cumulative deaths during a %s shortage and recovery',
  (name) => {
    const { b, market, f } = fixture()
    function month(coverage: number) {
      market[name].served = 100 * coverage
      planPopulation(b, f, 0.4, 1, 1, 0)
      const d = b.demography!
      const row = {
        stress: d.stress,
        healthy: d.healthyLife!,
        deaths: 30 * d.dailyDeath,
        births: d.dailyBirth,
      }
      demographicMonth(b)
      return row
    }
    const full = month(1)
    const mild = month(0.8)
    const severe = month(0.4)
    expect(mild.stress).toBeGreaterThan(full.stress)
    expect(severe.stress).toBeGreaterThan(mild.stress)
    expect(severe.healthy).toBeLessThan(mild.healthy)
    expect(severe.births).toBeLessThan(full.births)
    let excess = severe.deaths - full.deaths
    for (let i = 1; i < 12; i++) excess += month(0.4).deaths - full.deaths
    expect(excess).toBeGreaterThan(severe.deaths - full.deaths)
    const recovered = month(1)
    expect(recovered.stress).toBeCloseTo(full.stress)
    expect(recovered.healthy).toBeGreaterThan(severe.healthy)
  },
)

it('rewards real income and care quality above basic coverage with diminishing returns', () => {
  expect(purchasingPower(2)).toBeGreaterThan(purchasingPower(1))
  expect(purchasingPower(3) - purchasingPower(2)).toBeLessThan(
    purchasingPower(2) - purchasingPower(1),
  )
  const { b, market } = fixture()
  const before = livingStandard([b])!
  market.医療.quality = market.介護.quality = 3
  const after = livingStandard([b])!
  expect(after.care).toBeGreaterThan(before.care)
  expect(after.score).toBeGreaterThan(before.score)
  expect(after.score).toBeLessThan(100)
  market.介護.served = 0
  expect(livingStandard([b])!.leisure).toBeLessThan(before.leisure)
  b.blockade = 'f1'
  expect(livingStandard([b])!.safety).toBeLessThan(before.safety)
})

it('leaves room above the reference standard and rewards balanced access', () => {
  const { b, market } = fixture()
  b.capacity = b.population
  b.unrest = b.damage = 0
  b.basicCoverage = b.maintenancePaid = 1
  const reference = livingStandard([b])!.score
  expect(reference).toBeGreaterThan(70)
  expect(reference).toBeLessThan(80)
  const h = (b.households = newHouseholds())
  h.income = purchasingPower(12)
  h.serviceCoverage = 1
  b.capacity *= 5
  b.plant!.welfare = 1
  b.plant!.quality = Array(40).fill(1)
  for (const i of [30, 31, 32]) {
    b.plant!.quality![i] = 6
    b.plant!.used[i] = 100
  }
  for (const key of services) market[key].quality = 6
  const high = livingStandard([b])!.score
  expect(high).toBeGreaterThan(90)
  expect(high).toBeLessThan(100)
  b.basicCoverage = 0.5
  expect(livingStandard([b])!.score).toBeCloseTo(high / 2)
  b.basicCoverage = 1
  b.plant!.used[31] = 0
  expect(livingStandard([b])!.score).toBeLessThan(high)
})

it('uses exactly the reported local score for migration', () => {
  const { b } = fixture()
  for (const population of [0, 73, 1050203]) {
    b.population = population
    expect(localLivingScore(b)).toBe(livingStandard([b])?.score ?? 0)
  }
  b.status = 'abandoned'
  expect(localLivingScore(b)).toBe(0)
})
