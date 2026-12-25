import { expect, it } from 'vitest'
import { coldWorld, createWorld, step } from './index'
import {
  buyMaterial,
  homeRepairs,
  jobUnits,
  repairHomes,
  standing,
} from './building'
import { settleBusiness } from './business'
import { settlerKit } from './colonization'
import { YEAR } from './core'
import { found } from './economy'
import {
  facilityName,
  factoryFor,
  factoryItems,
  kiln,
  landUsed,
  plantSize,
} from './factories'
import { materialOrders } from './facilities'
import {
  buildFactory,
  clearRuins,
  design,
  developFactories,
} from './industrialPolicy'
import { fundOrders } from './investment'
import { chargeHomes } from './invoices'
import { dome } from './habitat'
import { recruit } from './labor'
import { material } from './materialId'
import { earthBlock, manufacture, products } from './products'
import type { Business } from './types'

const seeded = createWorld(2026)
const world = () => structuredClone(seeded)
const savings = (b: ReturnType<typeof world>['bases'][string]) =>
  b.households!.groups.reduce((n, g) => n + g.savings, 0)

it('gives every good a plant of its own', () => {
  const b = world().bases.b0
  const names = products.map((_, i) => facilityName(b, i))
  expect(names).not.toContain(undefined)
  expect(new Set(names).size).toBe(products.length)
  for (let i = 5; i < products.length; i++)
    expect(factoryItems(factoryFor(i)!)).toEqual([i])
})
it('measures city land by the size of plants and leaves mines out of it', () => {
  const b = world().bases.b0
  let total = 0
  for (let i = 15; i < products.length; i++) total += plantSize(factoryFor(i)!)
  expect(total).toBeCloseTo(13)
  b.factories = [factoryFor(9)!, factoryFor(15)!]
  expect(landUsed(b)).toBeCloseTo(plantSize(factoryFor(15)!))
})
it('starts several plants side by side only while material covers them', () => {
  const w = world(),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  b.factories = []
  b.businesses = {}
  b.plant!.stock[material] = 1e12
  developFactories(w, b, f)
  developFactories(w, b, f)
  const names = b.factoryProjects!.map((x) => x.name)
  expect(names).toHaveLength(2)
  expect(new Set(names).size).toBe(2)
  b.plant!.stock[material] = materialOrders(b) * 0.5
  developFactories(w, b, f)
  expect(b.factoryProjects).toHaveLength(2)
})
it('reopens a closed plant for the material its building has lost', () => {
  const w = world(),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  const full = jobUnits(design(b, kiln))
  const closed = (years: number, converted = false) =>
    standing(
      { state: '閉鎖', closedDay: w.day - years * YEAR, converted } as Business,
      w.day,
    )
  expect(closed(0)).toBe(1)
  expect(closed(10)).toBeCloseTo(0.75)
  expect(closed(60)).toBe(0)
  expect(closed(1, true)).toBe(0)
  b.factories = b.factories!.filter((name) => name !== kiln)
  b.factoryProjects = [
    { ...design(b, kiln), units: full, months: 1, standing: closed(4) },
  ]
  const p = b.plant!
  b.businesses!.農場 = {
    ...b.businesses!.農場,
    state: '稼働',
    arrears: 0,
    reserves: 1e15,
  }
  // Nothing opens without material, however good the building.
  p.stock[material] = 0
  buildFactory(w, b, f)
  expect(b.factories).not.toContain(kiln)
  p.stock[material] = full
  // A busy town takes more than one month over a month's work.
  for (let i = 0; i < 9; i++) buildFactory(w, b, f)
  expect(b.factories).toContain(kiln)
  expect((full - p.stock[material]) / full).toBeCloseTo(0.1)
})
it('clears a ruin and its books away', () => {
  const w = world(),
    b = w.bases.b0
  const shop = b.businesses![kiln]
  Object.assign(shop, { state: '閉鎖', closedDay: w.day - 39 * YEAR })
  clearRuins(b, w.day)
  expect(b.businesses).toHaveProperty(kiln)
  clearRuins(b, w.day + 2 * YEAR)
  expect(b.businesses).not.toHaveProperty(kiln)
})
it('gives settlers enough material to finish their first plant', () => {
  const w = world(),
    f = w.factions.f0
  for (const [body, people] of [
    ['mars', 1200],
    ['io', 0],
  ] as const) {
    const b = found(w, f, 'colony', body, '新基地', people)
    const need = jobUnits(design(b, kiln))
    expect(settlerKit(people)).toBeGreaterThan(need)
    expect(settlerKit(people)).toBeLessThan(need * 1.1)
  }
})
it('keeps a loss-making plant running while buyers wait for its goods', () => {
  const w = world(),
    b = w.bases.b0
  const run = (name: string, wanted: boolean) => {
    delete b.businesses![name]
    for (let i = 0; i < 6; i++)
      settleBusiness(
        w,
        b,
        name,
        -1,
        10,
        false,
        false,
        undefined,
        undefined,
        wanted,
      )
    return b.businesses![name].rate
  }
  expect(run('製鋼所', true)).toBe(1)
  expect(run('製鋼所', false)).toBeLessThan(1)
})
it('raises working capital for orders out of money that already exists', () => {
  const w = world(),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  for (let i = 0; i < 30; i++) step(w)
  const funds = f.budget!.finance!
  funds.cash = 100 * f.budget!.trend
  if (f.bank) f.bank.crisis = true
  const x = b.businesses!.製鋼所
  Object.assign(x, { reserves: 0, revenue: 0, capacity: 100 })
  delete x.outside
  const before = Object.values(w.factions).reduce(
    (n, y) => n + (y.budget?.finance?.cash ?? 0),
    0,
  )
  fundOrders(w, b, f, '製鋼所', x, 50)
  expect(x.reserves).toBeCloseTo(50)
  const after = Object.values(w.factions).reduce(
    (n, y) => n + (y.budget?.finance?.cash ?? 0),
    0,
  )
  expect((before - after) / x.reserves).toBeCloseTo(1, 3)
  // A firm with enough cash asks for nothing.
  x.reserves = 80
  fundOrders(w, b, f, '製鋼所', x, 50)
  expect(x.reserves).toBe(80)
})
it('bills residents for the upkeep of their own homes', () => {
  const b = world().bases.b0
  expect(b.habitat?.type).toBe(dome)
  const before = savings(b),
    due = before * 0.01
  chargeHomes(b, { [dome]: due })
  expect((before - savings(b)) / due).toBeCloseTo(1, 6)
})
it('opens with working capital at every plant still in business', () => {
  for (const b of Object.values(seeded.bases))
    for (const x of Object.values(b.businesses ?? {}))
      if (x.state !== '閉鎖' && x.capacity)
        expect(x.reserves).toBeGreaterThanOrEqual(x.capacity / 3 - 1e-9)
})
it('spreads a shrinking labour force over all workplaces', () => {
  const w = coldWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  for (let i = 0; i < 4; i++) recruit(b, f.tech.automation)
  const staffed = Object.entries(b.businesses!).filter(
    ([, x]) => (x.workers ?? 0) > 1000,
  )
  const before = Object.fromEntries(staffed.map(([n, x]) => [n, x.workers!]))
  b.population = Math.floor(b.population * 0.97)
  recruit(b, f.tech.automation)
  expect(b.labor!.employed).toBeLessThanOrEqual(b.labor!.force)
  for (const [name] of staffed)
    expect(b.businesses![name].workers! / before[name]).toBeGreaterThan(0.8)
})
it('sells material for home repairs, paid from savings, unless it is dear', () => {
  const w = world(),
    b = w.bases.b0,
    p = b.plant!
  delete p.salePrice
  p.price[material] = p.productionCost![material]
  p.stock[material] = 1e12
  const units = homeRepairs(b)
  expect(units).toBeCloseTo((b.population * 0.265) / 600)
  const before = savings(b)
  repairHomes(b)
  const bought = 1e12 - p.stock[material]
  expect(bought).toBeGreaterThan(0)
  expect(bought).toBeLessThanOrEqual(units * 1.0001)
  expect((before - savings(b)) / (bought * p.price[material])).toBeCloseTo(1, 3)
  p.price[material] *= 2
  expect(homeRepairs(b)).toBe(0)
})
it('sells scarce material to the site that earns most on it', () => {
  const w = world(),
    b = w.bases.b0,
    f = w.factions[b.ownerId],
    p = b.plant!
  const other = factoryFor(32)!
  b.factories = b.factories!.filter((name) => name !== kiln && name !== other)
  const site = (name: string, units: number) => ({
    ...design(b, name),
    units,
    months: 10,
  })
  // The household goods plant needs less, but material is what buyers miss.
  b.factoryProjects = [site(other, 900), site(kiln, 1000)]
  p.price[material] = 20 * p.productionCost![material]
  p.price[32] = 1.1 * p.productionCost![32]
  b.businesses!.農場.reserves = 1e15
  p.stock[material] = 20
  buildFactory(w, b, f)
  const [rest, first] = b.factoryProjects
  expect(first.name).toBe(kiln)
  expect(first.progress).toBeGreaterThan(0)
  expect(rest.progress).toBe(0)
})
it('presses poor blocks slowly from local soil when a kiln has no ingredients', () => {
  const run = (bare: boolean) => {
    const w = world(),
      b = w.bases.b0,
      f = w.factions[b.ownerId],
      p = b.plant!
    b.buildMethod = 0
    b.academy!.engineers *= 2
    recruit(b, f.tech.automation)
    b.stock = { ...b.reserves }
    b.businesses![kiln].reserves = 1e15
    p.price[material] = 3 * p.productionCost![material]
    p.stock[material] = 0
    delete p.quality
    for (const i of [15, 17, 18]) p.stock[i] = bare ? 0 : 1e12
    if (bare) {
      b.factories = [kiln]
      // Sintered blocks would still do with ore metal alone.
      b.stock.metal = 0
      for (const i of [15, 17, 18]) p.made[i] = 0
    }
    manufacture(b, f, p, false)
    return p
  }
  const full = run(false),
    bare = run(true)
  expect(full.made[material]).toBeCloseTo(full.plan![material])
  expect(bare.made[material] / bare.plan![material]).toBeCloseTo(
    earthBlock.yield,
  )
  expect(bare.quality![material]).toBe(earthBlock.grade)
  expect(bare.outputGrade![material]).toBe(earthBlock.grade)
  expect(bare.inputs[15]).toBe(0)
  expect(bare.stock[material]).toBeCloseTo(bare.made[material])
})
it('needs more of a weak material for the same work', () => {
  const w = world(),
    b = w.bases.b0,
    f = w.factions[b.ownerId],
    p = b.plant!
  b.businesses!.農場.reserves = 1e15
  const used = (quality: number) => {
    const c = structuredClone(b)
    c.plant!.quality = Array(products.length).fill(quality)
    c.plant!.stock[material] = 1e6
    c.factoryProjects = [design(c, kiln)]
    expect(buyMaterial(w, c, f, { factory: kiln }, 100)).toBeCloseTo(1)
    return 1e6 - c.plant!.stock[material]
  }
  expect(p.stock[material]).toBeGreaterThan(0)
  expect(used(1)).toBeCloseTo(100)
  expect(used(1.4)).toBeCloseTo(100)
  expect(used(0.5)).toBeCloseTo(200)
})
