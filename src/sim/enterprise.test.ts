import { maxEfficiency } from '../data/efficiency'
import { buyMaterial } from './building'
import { material } from './materialId'
import { it, expect } from 'vitest'
import { coldWorld } from './index'
import { settleCash } from './business'
import { cargoShare, consign, deliver, recordSales, sellOutput } from './sales'
import { bookCargoes } from './migrate'
import { recruit } from './labor'
import { reviewServices, services } from './services'
import { acquire, expandPlant, fundEntry, commission } from './investment'
import { reviewBasics } from './basicFacilities'
import { monthlyMaintenance } from './facilities'

// These unit cases specify every sale or employment contract explicitly.
// Do not carry historical lots or contracts from the opening rehearsal.

it('releases historical cost on sale, stripping spoilage and imported stock from revenue', () => {
  const b = coldWorld(17).bases.b0,
    p = b.plant!
  const i = 31
  p.made[i] = 10
  p.used[i] = 2
  p.stock[i] = 108
  p.price[i] = 8
  p.productionCost![i] = 4
  const first = sellOutput(b, '食品工場', [i])
  expect(first).toMatchObject({
    revenue: 16,
    soldCost: 8,
    inventory: 32,
    stockChange: 32,
  })
  const shop = (b.businesses ??= {})
  const x = (shop.食品工場 = {
    state: '稼働',
    profit: 8,
    rate: 1,
    losses: 0,
    reserves: 100,
    capacity: 1000,
    reason: '',
  })
  recordSales(x, first)
  settleCash(b, x)
  expect(x.reserves).toBeCloseTo(100 + 16 - 40 - 1.6)
  p.made[i] = 0
  p.used[i] = 3
  p.spoiled = Array(40).fill(0)
  p.spoiled![i] = 1
  p.productionCost![i] = 10
  b.enterpriseStock!.shipped[i] = 1
  const second = sellOutput(b, '食品工場', [i])
  expect(second).toMatchObject({
    revenue: 24,
    soldCost: 12,
    inventory: 16,
    stockChange: -16,
    cost: 16,
  })
  p.used[i] = 1000
  p.spoiled![i] = 0
  expect(sellOutput(b, '食品工場', [i]).revenue).toBe(32)
  expect(sellOutput(b, '食品工場', [i]).revenue).toBe(0)
})
it('restricts service sales to both cleared household orders and actual labor capacity', () => {
  const b = coldWorld(2026).bases.b0
  b.serviceDemand = b.population * 0.01
  recruit(b, 1)
  const old = b.businesses!.浄水施設
  expect(old.hours).toBe(40)
  const headcount = old.jobs!
  b.labor!.unemployment = 0.25
  b.equipment!.浄水施設.levels.automation = maxEfficiency
  recruit(b, maxEfficiency)
  expect(old.hours).toBe(30)
  // Water automation cuts hours required by 95%. A shorter 30-hour
  // workweek requires one third more staff than 40 hours at the same technology.
  expect(Math.abs(old.jobs! - (headcount * 0.05 * 40) / 30)).toBeLessThan(1)
  const teams = services.map((name) => b.businesses![name])
  expect(teams.every((t) => t.workers! > 0)).toBe(true)
  teams[0].workers = 0
  reviewServices(b)
  expect(b.serviceSales).toBeGreaterThan(0)
  expect(b.serviceSales).toBeLessThan(b.serviceDemand)
  expect(b.serviceSales).toBeCloseTo(teams.reduce((a, t) => a + t.revenue!, 0))
  b.serviceDemand = 0
  reviewServices(b)
  expect(b.serviceSales).toBe(0)
  expect(teams.every((t) => t.state === '休止')).toBe(true)
})
it('spends retained funds on plant extensions, rescues and venture capital once', () => {
  const w = coldWorld(2026),
    b = w.bases.b0,
    p = b.plant!
  b.industry = 10
  b.stock = { ...b.reserves }
  b.factories = ['食品工場']
  recruit(b, 1)
  const x = b.businesses!.食品工場
  Object.assign(x, {
    capacity: 1000,
    reserves: 1000,
    profit: 300,
    payroll: 100,
  })
  p.stock[material] = 1000
  const before = p.stock[material]
  p.made[31] = 2
  p.target[31] = 100
  p.stock[31] = 1
  p.productionCost![31] = 1
  p.price[31] = 5
  // First quote cannot repay the extension within 120 periods.
  expandPlant(b)
  expect(p.stock[material]).toBe(before)
  p.made[31] = 20
  expandPlant(b)
  expect(x.expansion).toBeCloseTo(0.05)
  expect(p.stock[material]).toBeLessThan(before)
  expect(x.reserves + x.reinvested!).toBeCloseTo(1000)
  const project: NonNullable<typeof b.factoryProjects>[number] = {
    name: '医薬品工場',
    months: 10,
    progress: 0,
    cost: { water: 1, food: 0, metal: 1, energy: 1, fuel: 1 },
  }
  const savings = x.reserves
  fundEntry(b, project)
  expect(project.investor).toBe('食品工場')
  // No fund has money to spare here, so the sponsor is the only owner.
  delete w.factions[b.ownerId].budget
  commission(w, b, w.factions[b.ownerId], project)
  const target = b.businesses!.医薬品工場
  expect(target.reserves + x.reserves).toBeCloseTo(savings)
  Object.assign(target, {
    state: '休止',
    losses: 12,
    reserves: 0,
    capacity: 50,
    investor: undefined,
  })
  const prior = x.reserves
  expect(acquire(w, b, project.name, target)).toBe(true)
  expect(x.reserves + target.reserves).toBeCloseTo(prior)
  expect(acquire(w, b, project.name, target)).toBe(false)
})
it('posts public support separately from sales and taxes only actual distributions', () => {
  const w = coldWorld(17),
    b = w.bases.b0,
    f = w.factions.f0
  b.incomeRate = 0.12
  b.maintenance = monthlyMaintenance(b, f)
  recruit(b, 1)
  expect(b.labor!.incomeTax).toBeCloseTo(b.labor!.payroll * 0.12)
  const tap = b.businesses!.浄水施設
  Object.assign(tap, { reserves: 0, newHire: false })
  reviewBasics(w, b, f)
  expect(tap.subsidy).toBeGreaterThan(0)
  expect(tap.revenue).toBe(0)
  expect(tap.profit).toBe(-tap.cost!)
  expect(b.subsidy).toBeCloseTo(
    Object.values(b.businesses!).reduce(
      (total, x) => total + (x.subsidy ?? 0),
      0,
    ),
  )
  // Limited aid leaves unpaid wages. Isolate the full-reserve dividend case
  // after clearing them, since arrears otherwise have first claim on cash.
  expect(tap.arrears).toBeGreaterThan(0)
  tap.arrears = 0
  tap.reserves = tap.capacity!
  tap.profit = 100
  tap.subsidy = 0
  b.dividends = 0
  settleCash(b, tap)
  expect(b.dividends).toBeCloseTo(80)
})

it('recognizes no revenue for unpaid household deliveries or later resale of written off goods', () => {
  const b = coldWorld(17).bases.b0,
    p = b.plant!
  p.made[0] = 10
  p.used[0] = 10
  p.unpaid = [4, 0, 0, 0, 0]
  p.price[0] = 5
  p.productionCost![0] = 2
  const result = sellOutput(b, '浄水施設', [0])
  expect(result).toMatchObject({
    revenue: 30,
    soldCost: 12,
    cost: 20,
    inventory: 0,
  })
  p.made[0] = 0
  p.unpaid[0] = 0
  expect(sellOutput(b, '浄水施設', [0]).revenue).toBe(0)
})
it('expenses idle payroll when rounding leaves a subnormal spacecraft output', () => {
  const b = coldWorld(1).bases.b0,
    p = b.plant!
  b.businesses = {
    船体部材工場: {
      payroll: 18,
      profit: 0,
      reserves: 0,
      losses: 0,
      rate: 1,
      state: '稼働',
      reason: '',
    },
  }
  p.made.fill(0)
  p.made[35] = 7.89734e-319
  p.productionCost![35] = 8.3
  p.used[35] = 0
  const sale = sellOutput(b, '船体部材工場', [35])
  expect(sale).toMatchObject({
    inventory: 0,
    cost: 18,
    soldCost: 0,
    revenue: 0,
  })
  expect(b.enterpriseStock!.value[35]).toBe(0)
})

it('keeps goods at sea in the books until the buyer accepts them', () => {
  const b = coldWorld(17).bases.b0,
    p = b.plant!,
    i = 31
  p.used[i] = 0
  p.made[i] = 10
  p.stock[i] = 10
  p.price[i] = 8
  p.productionCost![i] = 4
  sellOutput(b, '食品工場', [i])
  // Eight leave on a ship; the port keeps two.
  consign(b, i, 8)
  p.made[i] = 0
  p.stock[i] = 2
  expect(sellOutput(b, '食品工場', [i])).toMatchObject({
    revenue: 0,
    soldCost: 0,
    inventory: 40,
    stockChange: 0,
    cost: 0,
  })
  expect(cargoShare(b, i)).toBe(1)
  // Two spoil on the way. The cost of all eight is charged on arrival.
  deliver(b, i, 8, 6)
  expect(sellOutput(b, '食品工場', [i])).toMatchObject({
    revenue: 48,
    soldCost: 32,
    inventory: 8,
    stockChange: -32,
  })
  expect(sellOutput(b, '食品工場', [i]).revenue).toBe(0)
})

it('splits a cargo between the maker and the merchants', () => {
  const b = coldWorld(17).bases.b0,
    p = b.plant!,
    i = 31
  p.used[i] = 0
  p.made[i] = 5
  p.stock[i] = 0
  p.price[i] = 8
  p.productionCost![i] = 4
  b.enterpriseStock = undefined
  p.made[i] = 0
  sellOutput(b, '食品工場', [i])
  p.made[i] = 5
  consign(b, i, 10)
  sellOutput(b, '食品工場', [i])
  p.made[i] = 0
  expect(cargoShare(b, i)).toBe(0.5)
  deliver(b, i, 10, 10)
  expect(sellOutput(b, '食品工場', [i]).revenue).toBe(40)
  // The other half waits for the merchants.
  expect(b.enterpriseStock!.paid![i]).toBe(5)
})

it('returns cargoes under way in older saves to their makers once', () => {
  const w = coldWorld(17),
    b = w.bases.b0,
    i = 31
  b.plant!.used[i] = b.plant!.made[i] = 0
  sellOutput(b, '食品工場', [i])
  delete w.cargoBooks
  b.businesses = {
    食品工場: {
      state: '稼働',
      profit: 0,
      rate: 1,
      losses: 0,
      reserves: 0,
      reason: '',
    },
  }
  w.ships.test = {
    originId: 'b0',
    contract: { item: i, quantity: 7 },
  } as never
  bookCargoes(w)
  bookCargoes(w)
  expect(b.enterpriseStock!.aboard![i]).toBe(7)
  expect(cargoShare(b, i)).toBe(1)
})

it('reopens a plant that needs no repairs', () => {
  const w = coldWorld(17),
    b = w.bases.b0
  expect(
    buyMaterial(w, b, w.factions[b.ownerId], { factory: '食品工場' }, 0),
  ).toBe(1)
})

it('bids for workers on promised orders when nobody is left to run a mine', () => {
  const wage = (orders: boolean) => {
    const b = coldWorld(17).bases.b0,
      p = b.plant!,
      i = 31
    recruit(b, 0)
    const x = b.businesses!.食品工場
    Object.assign(x, { workers: 0, profit: -1e6, reserves: 1e6, revenue: 0 })
    delete x.earningsTrend
    p.price[i] = 8
    p.productionCost![i] = 4
    p.target[i] = 100
    p.stock[i] = orders ? 0 : 100
    recruit(b, 0)
    return x.wage!
  }
  expect(wage(true)).toBeGreaterThan(wage(false))
})
