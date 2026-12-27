import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { demographicMonth, planPopulation } from './demography'
import { livingServices, prepareServices, services } from './services'
import { livingGoods } from './households'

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
  expect(livingGoods(1, livingServices(b))).toBeCloseTo(0.7588)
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
