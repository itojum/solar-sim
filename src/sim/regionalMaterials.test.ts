import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { prepareInfrastructure } from './infrastructure'
import { material } from './materialId'
import { repairSites, repairUnits } from './facilities'
import { openDistrict } from './regionalProduction'
import { reserveMaterials } from './regionalMaterials'
import { productionAreas } from './baseIndex'

function cities() {
  const w = coldWorld(2026)
  const f = w.factions.f0
  const sites = productionAreas(w).find((group) => group.includes(w.bases.b0))!
  const [a, b] = sites
  for (const site of sites) {
    site.plant!.used[material] = 0
    site.plant!.stock[material] = 0
  }
  const due = repairUnits(a, f) + repairUnits(b, f)
  expect(due).toBeGreaterThan(0)
  return { w, f, a, b, due }
}

it('repairs a city without a material plant before construction, charging only the supplier for withdrawals', () => {
  const { a, b, f, due } = cities()
  b.plant!.stock[material] = due * 3
  const d = openDistrict([a, b])
  d.works[0] = d.worksTotal = due
  const settle = reserveMaterials(d, f)!
  for (const site of d.sites) repairSites(site, f)
  // Construction has no funding, so the reserved material must stay put.
  settle()
  for (const site of d.sites) {
    expect(site.repairs!.used).toBe(site.repairs!.due)
    expect(site.damage).toBe(0)
  }
  expect(a.plant!.stock[material]).toBe(0)
  expect(a.plant!.used[material]).toBe(0)
  expect(b.plant!.stock[material]).toBeCloseTo(2 * due)
  expect(b.plant!.used[material]).toBeCloseTo(due)
})

it.each([false, true])(
  'shares an actual shortage by upkeep needs in either order (reversed %s)',
  (reversed) => {
    const { a, b, f, due } = cities()
    b.plant!.stock[material] = due / 2
    const d = openDistrict(reversed ? [b, a] : [a, b])
    d.works[0] = d.worksTotal = due * 10
    const settle = reserveMaterials(d, f)!
    for (const [i, site] of d.sites.entries()) repairSites(site, f, d.repairs[i])
    settle()
    for (const site of d.sites) {
      expect(site.repairs!.used / site.repairs!.due).toBeCloseTo(0.5)
      expect(site.plant!.stock[material]).toBeCloseTo(0)
    }
    expect(b.plant!.used[material]).toBeCloseTo(due / 2)
    expect(a.plant!.used[material]).toBe(0)
  },
)

it('refreshes repair quotes even when no stock is pooled', () => {
  const { a, b, f } = cities()
  const d = openDistrict([a, b])
  for (const site of d.sites) site.plant!.stock[material] = 1e12
  expect(reserveMaterials(d, f)).toBeUndefined()
  const old = d.repairs[0]
  a.facilities[0].level++
  expect(reserveMaterials(d, f)).toBeUndefined()
  expect(d.repairs[0]).toBeGreaterThan(old)
  for (const [i, site] of d.sites.entries()) {
    prepareInfrastructure(site)
    const expected = structuredClone(site)
    repairSites(expected, f)
    repairSites(site, f, d.repairs[i])
    expect(site.repairs).toEqual(expected.repairs)
    expect(site.damage).toBe(expected.damage)
    expect(site.plant!.stock[material]).toBe(expected.plant!.stock[material])
    expect(site.plant!.used[material]).toBe(expected.plant!.used[material])
  }
})

it('keeps a blockaded warehouse outside the repair pool', () => {
  const { w, a, b, f, due } = cities()
  const sites = productionAreas(w).find((group) => group.includes(a))!
  b.blockade = 'f1'
  b.plant!.stock[material] = due * 3
  expect(productionAreas(w).find((s) => s.includes(a))).toEqual(
    sites.filter((site) => site !== b),
  )
  repairSites(a, f)
  expect(a.damage).toBeGreaterThan(0)
  expect(b.plant!.stock[material]).toBe(due * 3)
})

it('matches Wasm limits and withdrawals after a cancelled building order', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { a, b, f, due } = cities()
  b.plant!.stock[material] = 2 * due
  const d = openDistrict([a, b])
  d.works[0] = d.worksTotal = due * 2
  function repair(district: typeof d) {
    const settle = reserveMaterials(district, f)!
    const limits = district.sites.map((s) => s.plant!.stock[material])
    for (const site of district.sites) repairSites(site, f)
    settle()
    return { limits, sites: district.sites }
  }
  const expected = repair(structuredClone(d))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(repair(d)).toEqual(expected)
  expect(e.world!.counts[143]).toBe(1)
  expect(e.world!.counts[144]).toBe(1)
})
