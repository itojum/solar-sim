import { it, expect } from 'vitest'
import { createWorld, resources, techs } from './index'
import { found } from './economy'
import { operatingSites, withWorkplaces } from './workplaces'
import {
  factoryFor,
  factoryLayout,
  factorySites,
  factorySlots,
  landUsed,
  plantSize,
  registerFactories,
} from './factories'
import {
  buildFactory,
  developFactories,
  factoryDelay,
  reviewRecovery,
} from './industrialPolicy'
import { manufacture } from './products'
import { supplySite } from './siteFixture'
import { jobUnits } from './building'
import { material } from './materialId'
function setup() {
  const w = createWorld(2026),
    f = w.factions.f0
  for (const t of techs) f.tech[t] = 5
  const b = found(w, f, 'colony', 'mars', '工業区', 50000)
  b.status = 'stable'
  for (const r of resources) b.stock[r] = b.reserves[r]
  return { w, f, b, p: b.plant! }
}
it('requires physical industrial plants even on a populous high-tech world', () => {
  const { b, p, f } = setup()
  p.stock.fill(500)
  manufacture(b, f, p, false)
  // Settlers bring an air plant; everything else has to be built.
  expect(b.factories).toEqual(['酸素プラント'])
  expect(p.made.slice(15).every((v) => v === 0)).toBe(true)
  const types = new Set(p.made.map((_, i) => factoryFor(i)).slice(15))
  expect(types.has(undefined)).toBe(false)
  expect(types.size).toBeGreaterThan(factorySlots(b, f))
})
it('pays installments, holds on shortage, commissions once and retains the project across saves', () => {
  const { w, b, f } = setup()
  supplySite(b)
  b.plant!.stock[material] = 5000
  b.factories = []
  const month = (x: typeof b) => {
    developFactories(w, x, f)
    buildFactory(w, x, f)
  }
  month(b)
  const project = b.factoryProjects![0]
  expect(project.progress).toBe(1)
  expect(b.factories).toEqual([])
  const held = b.plant!.stock[material]
  b.plant!.stock[material] = 0
  expect(factoryDelay(b, f, project)).toContain('建材')
  month(b)
  expect(project.progress).toBe(1)
  b.plant!.stock[material] = held
  const copy = JSON.parse(JSON.stringify(b))
  // Follow this site alone; new ones would open beside it.
  for (let m = 1; m < project.months; m++) buildFactory(w, copy, f)
  expect(copy.plant.stock[material]).toBeCloseTo(5000 - jobUnits(project))
  expect(copy.factories).toEqual([project.name])
  expect(
    copy.factoryProjects?.find(
      (x: { name: string }) => x.name === project.name,
    ),
  ).toBeUndefined()
})
it('migrates actual output once with no grants or duplicate plants', () => {
  const { b, f, p } = setup()
  delete b.factories
  p.made[15] = 5
  p.made[16] = 7
  const before = JSON.stringify([b.stock, p])
  registerFactories(b, f)
  // Lines are kept in order of their output, plus the settlement's air.
  expect(b.factories).toEqual(['アルミ合金工場', '製鋼所', '酸素プラント'])
  expect(JSON.stringify([b.stock, p])).toEqual(before)
  p.made[24] = 2
  registerFactories(b, f)
  expect(b.factories).toEqual(['アルミ合金工場', '製鋼所', '酸素プラント'])
})
it('prioritizes shipbuilding after sustained freight inactivity and cancels on resumption', () => {
  const { w, b, f } = setup()
  const homes = [b, w.bases.b0]
  w.ships = {}
  f.lastFreightDay = w.day
  w.day += 179
  reviewRecovery(w, f, homes)
  expect(b.recovery).toBe(false)
  w.day++
  reviewRecovery(w, f, homes)
  expect(b.recovery).toBe(true)
  f.lastFreightDay = w.day
  reviewRecovery(w, f, homes)
  expect(b.recovery).toBe(false)
})

it('matches Wasm entry, credit eligibility and project ranking with a full local store', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, b, f } = setup()
  supplySite(b)
  b.kit = 0
  b.factories = []
  b.plant!.price.fill(100)
  b.plant!.target.fill(200)
  b.plant!.stock.fill(100)
  b.plant!.stock[material] = 5000
  b.recovery = true
  b.plant!.prospects = { 5: { volume: 1e5, price: 1e6 } }
  const copy = structuredClone(w)
  function advance(w: typeof copy) {
    const site = w.bases[b.id],
      owner = w.factions[f.id]
    developFactories(w, site, owner)
    buildFactory(w, site, owner)
    return site
  }
  const expected = advance(copy)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(advance(w)).toEqual(expected)
  expect(e.world!.counts[146]).toBe(1)
  expect(e.world!.counts[147]).toBeGreaterThan(0)
})

it('matches Wasm quarterly expansion without spending reserves held for payroll', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { reinvest, reinvestRegion } = await import('./industrialPolicy')
  const { START_DAY } = await import('./core')
  const { w, b, p, f } = setup()
  w.day = START_DAY + 90
  const name = factoryFor(15)!
  b.industry = 10
  b.factories = [name]
  b.businesses = {
    [name]: {
      state: '稼働',
      rate: 1,
      profit: 100,
      capacity: 100,
      reserves: 200,
      payroll: 60,
      losses: 0,
      reason: '',
    },
  }
  p.stock[material] = 200
  p.price[material] = 1
  p.price[15] = 4
  p.made[15] = 200
  p.stock[15] = 1
  p.target[15] = 200
  p.productionCost![15] = 1
  const copy = structuredClone(b)
  const poor = structuredClone(b)
  poor.businesses![name].payroll = 200
  const unchanged = structuredClone(poor)
  reinvest(w, copy, f)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  reinvestRegion(w, [b, poor], f)
  expect(b).toEqual(copy)
  expect(poor).toEqual(unchanged)
  expect(b.businesses[name].reinvested).toBeGreaterThan(0)
  expect(e.world!.counts[148]).toBe(1)
})

it('updates occupied land and the product list after an in-place conversion', () => {
  const { b } = setup()
  b.factories = ['製鋼所', '酸素プラント']
  const plans = [{ name: 'ガラス工場' }, { name: '銅鉱山' }]
  expect(landUsed(b, plans)).toBe(plantSize('製鋼所') + plantSize('ガラス工場'))
  expect(factoryLayout(b).installed[15]).toBe(1)
  b.factories[0] = '窒素プラント'
  expect(landUsed(b, plans)).toBe(plantSize('ガラス工場'))
  expect(factoryLayout(b).installed[15]).toBe(0)
  expect(factoryLayout(b).installed[6]).toBe(1)
  plans[0].name = '製鋼所'
  expect(landUsed(b, plans)).toBe(plantSize('製鋼所'))
})

it('uses current tools and the new owner in the production index', () => {
  const b = createWorld(2026).bases.b0
  const name = '製鋼所'
  const original = b.businesses![name]
  withWorkplaces(() => {
    expect(factorySites(operatingSites(b))[15]!.shop).toBe(original)
  })
  b.equipment![name] = { ...b.equipment![name], tools: 0 }
  withWorkplaces(() => {
    const row = factorySites(operatingSites(b))[15]!
    expect(row.gear).toBe(b.equipment![name])
    expect(row.shop).toBe(original)
  })
  b.businesses![name] = { ...original }
  withWorkplaces(() => {
    expect(factorySites(operatingSites(b))[15]!.shop).toBe(b.businesses![name])
  })
})
