import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { jobUnits, siteUnits } from './building'
import { installment } from './construction'
import { coldWorld } from './index'
import * as jobs from './monthlyConstruction'

it('建設順が変わっても工期と建材の見積りを各案件に結び付ける', ({ onTestFinished }) => {
  const w = coldWorld(0)
  const b = w.bases.b0
  const cost = { water: 4, metal: 1, energy: 2, food: 3, fuel: 0 }
  const house = { name: '住宅', cost, capacityAdded: 100, target: -1, months: 12, spentMonths: 11.75 }
  const plant = { name: '製鋼所', cost, standing: 0.25, months: 4, progress: 1, units: 10 }
  b.homesite = house
  b.factoryProjects = [plant]
  const { prepareConstruction } = jobs
  let expected: number[][]
  let plan: jobs.ConstructionQuotes
  const spy = vi.spyOn(jobs, 'prepareConstruction').mockImplementation((sites, monthly) => {
    const rows = prepareConstruction(sites, monthly)
    if (sites.includes(b)) {
      plan = rows
      const h = installment(b, house.months, house.spentMonths)
      const f = installment(b, plant.months, plant.progress)
      expected = [[h, jobUnits(house) * h / house.months], [f, siteUnits(plant) * f / plant.months]]
    }
    return rows
  })
  const e = marketEngine()
  setEngine(e)
  onTestFinished(() => {
    spy.mockRestore()
    setEngine(undefined)
  })
  productionMonth(w)
  expect(e.production.runs).toBe(1)
  expect([...plan!.quote(plant)!]).toEqual(expected![1])
  expect([...plan!.quote(house)!]).toEqual(expected![0])
  expect(plan!.quote({ ...house })).toBeUndefined()
})

it('建材工場の入札が原価を更新した場合は住宅修繕を新しい原価で再計算する', async ({ onTestFinished }) => {
  const { material } = await import('./materialId')
  const housing = await import('./monthlyHousing')
  const building = await import('./building')
  const industry = await import('./industrialPolicy')
  const w = coldWorld(0)
  const b = w.bases.b0
  b.homesite = b.construction = undefined
  b.factoryProjects = [{
    name: '建材工場', months: 12, progress: 0, units: 1,
    cost: { water: 1, metal: 1, energy: 1, food: 0, fuel: 0 },
  }]
  const quote = vi.spyOn(housing, 'applyHomeOrder')
  const repair = vi.spyOn(building, 'repairHomes')
  const build = industry.buildFactory
  const auction = vi.spyOn(industry, 'buildFactory').mockImplementation((...args) => {
    build(...args)
    const site = args[1]
    if (site === b) site.plant!.productionCost![material] *= 2
  })
  setEngine(marketEngine())
  onTestFinished(() => {
    setEngine(undefined)
    auction.mockRestore()
    repair.mockRestore()
    quote.mockRestore()
  })
  productionMonth(w)
  expect(auction.mock.calls.some(([, site]) => site === b)).toBe(true)
  expect(quote.mock.calls.some(([, site]) => site === b)).toBe(false)
  expect(repair.mock.calls.some(([site]) => site === b)).toBe(true)
})
