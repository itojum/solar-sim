import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { closeDemography } from './demography'
import { coldWorld } from './index'
import * as population from './monthlyPopulation'
import { ageMonth, initializeAges, mortality } from './mortality'
import { careers } from './pension'
import type { Base } from './types'

it('受診実績と医薬品の供給を反映した生命表を使い、移住後の加齢は再計算する', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026)
  const sites = Object.values(w.bases)
  for (const b of sites) if (b.demography) {
    if (!b.demography.ages) initializeAges(b.demography)
    careers(b.demography)
  }
  const e = marketEngine()
  const { lifeTable, ageResidents } = population
  const tables: Base[] = []
  let aged = 0
  const table = vi.spyOn(population, 'lifeTable').mockImplementation((plan, b, f, d, drugs, attrition) => {
    const deaths = lifeTable(plan, b, f, d, drugs, attrition)
    if (deaths === undefined) return
    const copy = structuredClone(d)
    const daily = b.population * mortality(b, f, copy, drugs, attrition) / 365.2425
    expect(deaths).toBeCloseTo(daily, 8)
    for (let i = 0; i < 21; i++) expect(d.hazards![i]).toBeCloseTo(copy.hazards![i], 12)
    expect(d.healthyLife).toBeCloseTo(copy.healthyLife!, 9)
    expect(d.lifeExpectancy).toBeCloseTo(copy.lifeExpectancy!, 9)
    expect(d.standardMortality).toBeCloseTo(copy.standardMortality!, 12)
    tables.push(b)
    return deaths
  })
  const age = vi.spyOn(population, 'ageResidents').mockImplementation((plan, b, d) => {
    const before = structuredClone(d)
    const used = ageResidents(plan, b, d)
    if (used) {
      ageMonth(b, before)
      for (let i = 0; i < 21; i++) {
        expect(d.ages![i]).toBeCloseTo(before.ages![i], 12)
        expect(d.workYears![i]).toBeCloseTo(before.workYears![i], 10)
      }
      expect(ageResidents(plan, b, d)).toBe(false)
      aged++
    }
    return used
  })
  setEngine(e)
  onTestFinished(() => {
    age.mockRestore()
    table.mockRestore()
    setEngine(undefined)
  })
  const reports = productionMonth(w)
  const plans = reports?.population
  expect(plans?.size).toBeGreaterThan(0)
  expect(tables.length).toBeGreaterThan(0)
  const affected = tables[0]
  const changed = structuredClone(affected.demography!)
  changed.incoming += 1
  expect(ageResidents(plans!.get(affected)!, affected, changed)).toBe(false)
  expect(changed.ages).toEqual(affected.demography!.ages)
  closeDemography(sites, w.autonomyStudy, plans)
  expect(aged).toBeGreaterThan(0)
  expect(e.production.runs).toBe(1)
})

it('再実行やメモリ拡張の前に作った予約を再利用しない', ({ onTestFinished }) => {
  const e = marketEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const b = {} as Base
  const monthly = e.production
  const plan = {
    data: new Float64Array(e.memory.buffer, 0, 1),
    sites: [b],
    monthly,
    run: monthly.runs - 1,
  }
  const stage = plan.data[0]
  expect(population.populationSite(plan, b, stage)).toBeUndefined()
  plan.run = monthly.runs
  e.memory.grow(1)
  expect(population.populationSite(plan, b, stage)).toBeUndefined()
})
