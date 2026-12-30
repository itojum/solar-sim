import { expect, it } from 'vitest'
import { commission } from './investment'
import { outsideShare, payFunds, pensions, subscribe } from './equity'
import { settleCash } from './business'
import { buyMaterial, jobUnits, materialUnits } from './building'
import { material } from './materialId'
import { materialBills } from './invoices'
import { equipKilns } from './migrate'
import { design } from './industrialPolicy'
import { factoryFor, kiln } from './factories'
import { operatingSites, withWorkplaces } from './workplaces'
import { createWorld, relationKey, step } from './index'
import { buildMonth, supplySite } from './siteFixture'

const seeded = createWorld(2026)
const world = () => structuredClone(seeded)

it('uses the material the settlers brought before it pays for any', () => {
  const w = world(),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  supplySite(b)
  b.kit = 10
  const stock = b.plant!.stock[material]
  expect(buyMaterial(w, b, f, { district: true }, 4)).toBe(1)
  expect(b.kit).toBeCloseTo(6)
  expect(b.plant!.stock[material]).toBe(stock)
  expect(b.plant!.publicOrders ?? 0).toBe(
    seeded.bases.b0.plant!.publicOrders ?? 0,
  )
  b.plant!.stock[material] = 0
  expect(buyMaterial(w, b, f, { district: true }, 12)).toBeCloseTo(0.5)
  expect(b.kit).toBeUndefined()
})

it('stops work that nobody can pay for', () => {
  const w = world(),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  b.plant!.stock[material] = 1e6
  b.plant!.buildGrant = 0
  expect(buyMaterial(w, b, f, { district: true }, 10)).toBe(0)
  expect(b.plant!.stock[material]).toBe(1e6)
})

it('charges the site exactly for the materials it drew', () => {
  const w = world()
  for (let i = 0; i < 30; i++) step(w)
  for (const id of ['b0', 'b1', 'b2']) {
    const b = w.bases[id],
      p = b.plant!
    let value = 0
    const lots = p.inputLots!
    for (let k = 0; k < lots.length; k += 3) {
      const item = lots[k + 1]
      value += lots[k + 2] * (p.salePrice?.[item] || p.price[item])
    }
    // Upkeep is bought straight from the port.
    expect(b.repairs!.used).toBeGreaterThan(0)
    value += b.repairs!.used * (p.salePrice?.[material] || p.price[material])
    let billed = 0
    for (const sum of Object.values(materialBills(b))) billed += sum
    expect(value).toBeGreaterThan(0)
    expect(billed / value).toBeCloseTo(1, 6)
  }
})

it('finishes a project saved before material had a unit count', () => {
  const w = world(),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  const cost = { water: 1, metal: 20, energy: 9, food: 0, fuel: 2 }
  delete b.factoryProjects
  b.construction = {
    name: '浄水施設 Lv.3',
    target: 0,
    cost,
    months: 1,
    spentMonths: 0,
    capacityAdded: 0,
    industryAdded: 0,
  }
  expect(jobUnits(b.construction)).toBe(materialUnits(cost))
  const level = b.facilities[0].level
  supplySite(b)
  for (let i = 0; i < 3 && b.facilities[0].level === level; i++) {
    supplySite(b)
    buildMonth(w, b, f)
  }
  expect(b.facilities[0].level).toBeGreaterThan(level)
})

it('gives old colonies without a kiln one kit made from their own stores', () => {
  const w = world()
  const b = Object.values(w.bases).find((x) => x.kind === 'colony' && x.plant)
  const site = b ?? w.bases.b0
  // A new world has cities only; treat one of them as an old outpost.
  site.kind = 'colony'
  site.status = 'stable'
  site.factories = site.factories!.filter((x) => x !== kiln)
  delete site.kit
  delete w.kits
  const before = { ...site.stock }
  const need = materialUnits(design(site, kiln).cost)
  equipKilns(w)
  expect(site.kit).toBeGreaterThan(0)
  expect(site.kit!).toBeLessThanOrEqual(1.03 * need * (1 + 1e-9))
  const value =
    (before.metal - site.stock.metal) * 2.1 +
    (before.energy - site.stock.energy) * 0.55
  expect(site.kit! * 6.7).toBeCloseTo(value, 3)
  const kit = site.kit
  equipKilns(w)
  expect(site.kit).toBe(kit)
})

it('returns dividends to the funds that paid for a factory', () => {
  const w = world(),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  for (let i = 0; i < 30; i++) step(w)
  const p = b.plant!,
    funds = f.budget!.finance!
  funds.cash = 100 * f.budget!.trend
  p.stock[material] = 1e6
  p.buildGrant = 0
  for (const x of Object.values(b.businesses!)) x.reserves = 0
  const project: NonNullable<typeof b.factoryProjects>[number] = {
    name: '医薬品工場',
    months: 10,
    progress: 0,
    cost: { water: 1, food: 0, metal: 1, energy: 1, fuel: 1 },
  }
  b.factoryProjects = [project]
  const cash = funds.cash
  if (f.bank) f.bank.crisis = true
  expect(buyMaterial(w, b, f, { factory: project.name }, 10)).toBeCloseTo(1)
  expect(project.outside![f.id]).toBeGreaterThan(0)
  expect(cash - funds.cash).toBeCloseTo(project.outside![f.id], 3)
  const before = funds.cash
  commission(w, b, f, project)
  const x = b.businesses!.医薬品工場
  expect(before - funds.cash).toBeCloseTo(x.reserves, 3)
  expect(x.outside![f.id]).toBeCloseTo(cash - funds.cash, 3)
  // A year of good profits: owners and funds divide what is paid out.
  Object.assign(x, {
    capacity: 10,
    profit: 1000,
    reserves: 10,
    payroll: 0,
    arrears: 0,
    advanced: 0,
    float: 0,
    stockChange: 0,
    subsidy: 0,
  })
  b.dividends = 0
  settleCash(b, x)
  const share = outsideShare(x)
  expect(share).toBeGreaterThan(0)
  expect(
    b.fundDividends![f.id] / (b.fundDividends![f.id] + b.dividends!),
  ).toBeCloseTo(share)
  const held = funds.cash,
    due = b.fundDividends![f.id]
  payFunds(w, b)
  expect(funds.cash - held).toBeCloseTo(due, 3)
  expect(b.fundDividends).toBeUndefined()
})

it('brings in money from a friendly country when the own funds are empty', () => {
  const w = world(),
    b = w.bases.b0,
    f = w.factions[b.ownerId],
    other = Object.values(w.factions).find((x) => x !== f)!
  for (let i = 0; i < 30; i++) step(w)
  for (const x of Object.values(w.factions)) x.budget!.finance!.cash = 0
  const funds = other.budget!.finance!
  funds.cash = 100 * other.budget!.trend
  const key = relationKey(f.id, other.id),
    cash = funds.cash
  w.relations[key] = 0
  expect(subscribe(w, f, 10, undefined).paid).toBe(0)
  w.relations[key] = 60
  const sale = subscribe(w, f, 10, undefined)
  expect(sale.paid).toBeCloseTo(10)
  expect(sale.held).toEqual({ [other.id]: 10 })
  expect(cash - funds.cash).toBeCloseTo(10, 3)
})

it('retains three years of auctions and distributes idle funds to members', () => {
  const w = world(),
    f = w.factions[w.bases.b0.ownerId]
  for (let i = 0; i < 30; i++) step(w)
  const funds = f.budget!.finance!,
    trend = f.budget!.trend
  funds.cash = 0.45 * trend
  expect(pensions(f, 1)).toBe(0)
  funds.cash = 0.95 * trend
  expect(pensions(f, 1) / trend).toBeCloseTo(0.025)
  funds.cash = 1.95 * trend
  expect(pensions(f, 1) / trend).toBeCloseTo(0.125)
  expect(funds.cash / trend).toBeCloseTo(1.825)
})

it('apportions upkeep to the current owners even after a longer invoice', () => {
  const b = world().bases.b0
  b.maintenancePaid = 1
  b.maintenance = { water: 1, energy: 2, fuel: 4, food: 0, metal: 0 }
  b.plant!.inputLots = [1, 0, 1, 1, 2, 2, 1, 4, 4]
  b.repairs = { due: 3, used: 3 }
  b.factories = ['食品工場']
  const first = materialBills(b)
  b.factories.push('製鋼所', 'ガラス工場')
  expect(materialBills(b).製鋼所).toBeGreaterThan(0)
  b.factories.length = 1
  expect(materialBills(b)).toEqual(first)
})

it('posts the same material bills by product after a change of plant and rate', () => {
  const b = world().bases.b0
  const p = b.plant!
  b.maintenancePaid = 1
  b.maintenance = { water: 1, energy: 2, fuel: 4, food: 0, metal: 0 }
  b.repairs = { due: 3, used: 3 }
  b.factories = ['製鋼所', '食品工場']
  p.inputLots = [1, 0, 1, 15, 1, 7, 1, 2, 2, 31, 3, 4, 15, 2, 9]
  const charges = new Float64Array(40).fill(123)
  function compare() {
    const expected = materialBills(b)
    withWorkplaces(() => {
      operatingSites(b)
      const other = materialBills(b, charges)
      for (let i = 5; i < charges.length; i++) {
        const name = factoryFor(i)!
        expect(charges[i]).toBe(expected[name] ?? 0)
        delete expected[name]
      }
      expect(other).toEqual(expected)
    })
  }
  compare()
  expect(charges[15]).toBeGreaterThan(0)
  b.factories[0] = 'ガラス工場'
  b.businesses!.ガラス工場 = {
    reason: '', rate: 1, state: '稼働', profit: 0, reserves: 0, losses: 0,
  }
  p.inputLots = [1, 4, 4, 17, 2, 8]
  compare()
  expect(charges[15]).toBe(0)
  const previous = charges[17]
  b.businesses!.ガラス工場 = {
    reason: '', rate: 0, state: '休止', profit: 0, reserves: 0, losses: 0,
  }
  compare()
  expect(charges[17]).toBeLessThan(previous)
})
