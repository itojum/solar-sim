import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { YEAR, empty } from './core'
import { repairSites, repairUnits } from './facilities'
import { createWorld, step } from './index'
import { prepareInfrastructure } from './infrastructure'
import { material } from './materialId'
import { siteUpkeep } from './siteUpkeep'
import type { Base, World } from './types'
import { surveyBuildings } from './vintage'

function compare(w: World, sites: Base[]) {
  const expected = structuredClone(sites)
  const { rows, positions, post } = siteUpkeep(w, sites)
  const live = testEngine().world!
  const out = live
    .ledger(247, 2 + rows.length, (d) => {
      d.set([rows.length, 0])
      d.set(rows, 2)
    })
    .subarray(2)
  for (const [i, b] of sites.entries()) {
    const { held, due } = positions.get(b)!
    expect(rows[held]).toBe(b.plant?.stock[material] ?? 0)
    const f = w.factions[b.ownerId]
    expect(out[due]).toBe(repairUnits(b, f))
    prepareInfrastructure(expected[i])
    repairSites(expected[i], f)
  }
  post(out)
  for (const [i, b] of sites.entries()) {
    const ref = expected[i]
    expect(b.repairs).toEqual(ref.repairs)
    expect(b.damage).toBe(ref.damage)
    expect(b.infrastructure).toEqual(ref.infrastructure)
    expect(b.plant?.stock).toEqual(ref.plant?.stock)
    expect(b.plant?.used).toEqual(ref.plant?.used)
  }
  expect(live.counts[247]).toBe(1)
}

it('quotes and performs upkeep across cities, stations and remote sites using the pre-repair handling demand', () => {
  const w = createWorld(168)
  for (let i = 0; i < 30; i++) step(w)
  const b = w.bases.b0,
    p = b.plant!
  surveyBuildings(b, w.day + 70 * YEAR)
  const shop = b.businesses!.製鋼所
  shop.expansion = 0.85
  shop.pit = { units: 7.2, value: 10 }
  p.warrant = { owner: b.ownerId, works: 400, civil: 100, arms: 0 }
  p.used[2] = 1e12
  p.used[material] = 12
  p.stock[material] = 100
  ;(p.spoiled ??= Array(40).fill(0))[material] = 7
  b.infrastructure!.capital = 10
  b.infrastructure!.coverage = 0.72
  b.stock.fuel = 0
  const abandoned = structuredClone(b)
  abandoned.status = 'abandoned'
  const missing = structuredClone(b)
  missing.plant = undefined
  const unmanned = structuredClone(b)
  unmanned.unmanned = true
  unmanned.industry = undefined
  unmanned.damage = 0.91
  const legacy = structuredClone(b)
  legacy.vintage = legacy.infrastructure = undefined
  legacy.maintenancePaid = legacy.industry = undefined
  legacy.plant!.warrant!.owner = 'other'
  legacy.plant!.stock[material] = 0
  compare(w, [...Object.values(w.bases), abandoned, missing, unmanned, legacy])
  expect(b.infrastructure!.investment).toBeGreaterThan(0)
  expect(legacy.infrastructure!.investment).toBe(0)
  expect(abandoned.repairs).toBeUndefined()
})

it('credits only paid emergency or staffed auxiliary repairs and records wear on partial delivery', () => {
  const w = createWorld(2026)
  const sites = Array.from({ length: 7 }, () => {
    const b = structuredClone(w.bases.b0)
    b.stock.energy = 0
    b.damage = 0.5
    b.maintenancePaid = 0.8
    b.maintenance = { ...empty(), fuel: 1 }
    b.standbyIndustry = 1
    b.labor!.force = 1
    b.plant!.stock[material] = 1e8
    return b
  })
  sites[1].blockade = 'f1'
  sites[2].labor!.force = 0
  sites[3].standbyIndustry = 0
  sites[4].standbyIndustry = 0
  sites[4].damage = 0.75
  sites[5].maintenancePaid = undefined
  sites[6].plant!.stock[material] =
    repairUnits(sites[6], w.factions[sites[6].ownerId]) / 2
  compare(w, sites)
  expect(sites[0].damage).toBeLessThan(0.5)
  expect(sites[1].damage).toBe(0.5)
  expect(sites[4].damage).toBeLessThan(0.75)
  expect(sites[6].damage).toBeGreaterThan(sites[0].damage)
})
