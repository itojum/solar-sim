import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { coldWorld, START_DAY } from './index'
import { recruit, settleEmployment } from './labor'
import { productionAreas } from './baseIndex'
import { regionalHiring } from './regionalHiring'
import { openDistrict } from './regionalProduction'

function pair() {
  const w = coldWorld(2026)
  const sites = productionAreas(w).find(s => s.length >= 2)!.slice(0, 2)
  for (const [i, b] of sites.entries()) {
    b.population = 10000 * (i + 1)
    b.kind = 'colony'
    b.status = 'stable'
    b.founded = START_DAY - 600
    b.damage = 0
    Object.assign(b.stock, b.reserves)
    recruit(b, 1)
    const l = b.labor!
    l.settledDay = START_DAY - 30
    l.unemployed = 0
    l.unemployment = 0
    l.vacancyRate = i * 0.15
  }
  return sites
}

it('weights vacancy signals by workforce and freezes the quote before matching', () => {
  const sites = pair()
  const [a, b] = sites
  const quote = regionalHiring(sites, a, START_DAY)!
  expect(quote.premium).toBeCloseTo(0.09 * (0.3 + 0.7 * 2 / 3))
  b.labor!.unemployed = b.labor!.force
  expect(quote.premium).toBeGreaterThan(0)
  expect(regionalHiring(sites, a, START_DAY)!.premium).toBe(0)
  b.blockade = 'f1'
  expect(regionalHiring(sites, a, START_DAY)).toBeUndefined()
  b.blockade = undefined
  b.stock.water = 0
  expect(regionalHiring(sites, a, START_DAY)).toBeUndefined()
  b.stock.water = b.reserves.water
  const city = { ...a, kind: 'city' as const }
  const mixed = regionalHiring([...sites, city], a, START_DAY)!
  expect(mixed.members.has(city)).toBe(false)
  expect(mixed.market).toBeUndefined()
  expect(regionalHiring(sites, a, START_DAY + 30)).toBeUndefined()
})

it('shares a district price benchmark while posting wages locally in TS and Wasm', ({ onTestFinished }) => {
  const sites = pair()
  sites[1].plant!.price[3] *= 2
  const copy = structuredClone(sites)
  const live = testEngine()
  onTestFinished(() => setEngine(undefined))
  const results = [sites, copy].map(group => {
    setEngine(group === sites ? undefined : live)
    const { market } = openDistrict(group)
    const region = regionalHiring(group, market, START_DAY)!
    for (const b of group) {
      const population = b.population
      settleEmployment(b, 1, undefined, START_DAY, region)
      expect(b.population).toBe(population)
      const l = b.labor!
      expect(l.employed + l.unemployed).toBe(l.force)
      const paid = Object.values(b.businesses!).reduce((sum, x) => sum + (x.payroll ?? 0), 0)
      expect(paid).toBeCloseTo(l.payroll)
    }
    expect(region.essentials).toBeGreaterThan(0)
    expect(region.benchmark).toBeGreaterThan(0)
    return [region.essentials, region.benchmark, ...group.map(b => b.labor)]
  })
  expect(results[0]).toEqual(results[1])
})

it('transmits remote shortages to open offers without importing workers', () => {
  const [a, b] = pair()
  const control = structuredClone(a)
  // Use the same price benchmark for both runs to isolate vacancy pressure.
  const region = regionalHiring([a, b], a, START_DAY)!
  const remote = structuredClone(b.labor)
  settleEmployment(a, 1, undefined, START_DAY, region)
  settleEmployment(control, 1, undefined, START_DAY)
  expect(a.labor!.force).toBe(control.labor!.force)
  expect(b.labor).toEqual(remote)
  expect(Object.entries(a.businesses!).some(([name, x]) =>
    (x.wage ?? 0) > (control.businesses![name].wage ?? 0),
  )).toBe(true)
})
