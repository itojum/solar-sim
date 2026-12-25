import { expect, it } from 'vitest'
import { coldWorld, createWorld, step } from './index'
import { jobUnits } from './building'
import { settleBusiness } from './business'
import { settlerKit } from './colonization'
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
import { design, developFactories } from './industrialPolicy'
import { fundOrders } from './investment'
import { chargeHomes } from './invoices'
import { dome } from './habitat'
import { recruit } from './labor'
import { material } from './materialId'
import { products } from './products'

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
