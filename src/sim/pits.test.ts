import { expect, it } from 'vitest'
import { depreciate } from './capital'
import { creditMonth, openBank } from './credit'
import { START_DAY } from './core'
import { surveyExports } from './exports'
import { createWorld, step } from './index'
import { installed } from './industry'
import { material } from './materialId'
import { plantLines } from './pitLines'
import { displaced, shortage, type Port } from './portQuotes'
import { normal } from './products'
import { layOutBusiness } from './shapes'
import { laborEfficiency } from './staffingFactor'

const copper = 9
const mine = '銅鉱山'

// A busy mine on Mars and one city on Earth that digs copper at a high cost.
function pair(cityCost: number) {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const [city, town] = Object.values(w.bases) as Port[]
  for (const b of Object.values(w.bases) as Port[]) {
    if (!b.plant) continue
    b.plant.stock[copper] = 2 * b.plant.target[copper]
    b.plant.used[copper] = b.plant.made[copper] = 0
  }
  town.bodyId = 'mars'
  town.plant.productionCost![copper] = 1.5
  town.plant.price[copper] = 1.6
  city.plant.target[copper] = 1000
  city.plant.stock[copper] = 1000
  city.plant.made[copper] = city.plant.used[copper] = 1e8
  city.plant.price[copper] = 20
  city.plant.productionCost![copper] = cityCost
  const p = town.plant
  const output = installed(town) * normal[copper]
  p.available![copper] = p.made[copper] = p.target[copper] = output
  p.stock[copper] = 0.1 * output
  p.stock[material] = 1e12
  p.price[material] = 6.7
  town.damage = 0
  town.maintenancePaid = 1
  town.status = 'stable'
  if (!town.factories!.includes(mine)) town.factories!.push(mine)
  const x = (town.businesses![mine] = layOutBusiness({
    state: '稼働',
    rate: 1,
    profit: 100,
    earningsTrend: 100,
    reserves: 0,
    losses: 0,
    reason: '',
    workers: 10,
    openings: 10,
    capacity: 100,
  }))
  const f = w.factions[town.ownerId]
  const bank = (f.bank = openBank())
  bank.cash = bank.equity = 1e9
  return { w, city, town, x, f, bank }
}

it('replaces its own ore only with what is cheaper than digging', () => {
  const { city } = pair(15)
  // The store is full, yet the city takes a cheaper cargo in place of its own.
  expect(displaced(city, copper)).toBe(1e8)
  expect(shortage(city, copper)).toBeGreaterThan(0)
  city.plant.made[copper] = 0
  expect(shortage(city, copper)).toBe(0)
})

it('opens a pit for orders from abroad and pays for all of it', () => {
  const { w, town, x, f, bank } = pair(15)
  const funds = () =>
    Object.values(w.factions).reduce(
      (n, y) => n + (y.budget?.finance?.cash ?? 0),
      0,
    )
  const stock = town.plant.stock[material]
  const before = bank.cash + funds()
  surveyExports(w)
  expect(x.pit!.units).toBeGreaterThan(0)
  const bought = stock - town.plant.stock[material]
  expect(x.pit!.value / (bought * 6.7)).toBeCloseTo(1, 6)
  expect((before - bank.cash - funds()) / x.pit!.value).toBeCloseTo(1, 4)
  expect(bank.book.some((l) => l.pit && l.name === mine)).toBe(true)
  // At most a 24th in a month, recorded exactly once in the common equipment pool.
  expect(plantLines(town, x)).toBeLessThanOrEqual(1 + 1 / 24 + 1e-9)
  expect(x.expansion).toBeCloseTo(x.pit!.units / installed(town))
  expect(f.id).toBe(town.ownerId)
})

it('opens no pit where the city digs cheaply or the mine is not busy', () => {
  const cheap = pair(1.5)
  surveyExports(cheap.w)
  expect(cheap.x.pit).toBeUndefined()
  for (const change of [
    { arrears: 1 },
    { earningsTrend: -1 },
    { workers: 5 },
    { state: '減産' as const },
  ]) {
    const { w, x } = pair(15)
    Object.assign(x, change)
    surveyExports(w)
    expect(x.pit).toBeUndefined()
  }
  const full = pair(15)
  full.town.plant.stock[copper] = 5 * full.town.plant.target[copper]
  surveyExports(full.w)
  expect(full.x.pit).toBeUndefined()
})

it('works a pit with the same staffing as other lines and wears it out', () => {
  const { town, x } = pair(15)
  const base = laborEfficiency(town, mine)
  x.pit = { units: 2 * town.industry!, value: 1000 }
  expect(laborEfficiency(town, mine) / base).toBeGreaterThan(2)
  expect(plantLines(town, x)).toBeCloseTo(3, 9)
  depreciate(town)
  expect(x.pit!.value).toBeCloseTo(981.75, 6)
  expect(plantLines(town, x)).toBeCloseTo(1 + 2 * 0.98175, 9)
  x.state = '閉鎖'
  depreciate(town)
  expect(x.pit).toBeUndefined()
})

it('loses the unpaid part of a pit when its loan fails', () => {
  const { w, town, x, bank } = pair(15)
  x.pit = { units: 2, value: 1000 }
  bank.loans = 400
  bank.book.push({
    name: mine,
    base: town.id,
    principal: 400,
    balance: 400,
    rate: 0.05,
    missed: 3,
    stake: 0,
    age: 0,
    term: 40,
    pit: true,
  })
  x.arrears = 1
  w.day = START_DAY
  creditMonth(w)
  expect(bank.book.some((l) => l.pit)).toBe(false)
  // 60% is left, less a quarter's wear.
  expect(x.pit!.units).toBeCloseTo(2 * 0.6 * 0.98175, 2)
})

it('scales a busy export pit against recent paid purchases, never a stale agreement', () => {
  const fixture = pair(15)
  const { town, w, x } = fixture
  const output = town.plant.available![copper]
  x.turnoverTrend = 12 * output
  town.mineAgreements = {
    [copper]: {
      seller: town.ownerId,
      price: 12,
      monthly: output,
      last: w.day - 30,
      expires: w.day + 300,
    },
  }
  const expired = structuredClone(w)
  expired.bases[town.id].mineAgreements![copper].last = w.day - 120
  surveyExports(w)
  surveyExports(expired)
  const other = expired.bases[town.id]
  const size = plantLines(town, x)
  expect(size).toBeGreaterThan(1 + 1 / 24)
  expect(size).toBeLessThanOrEqual(1 + 1 / 6 + 1e-9)
  expect(plantLines(other, other.businesses![mine])).toBeCloseTo(1 + 1 / 24)
})

it('reduces nominal inquiry capacity with ore quality without discounting actual capacity twice', () => {
  const { w, town, city } = pair(15)
  const p = town.plant
  const nominal = installed(town) * normal[copper]
  city.plant.target[copper] = 1e10
  city.plant.stock[copper] = 0
  p.digging![copper] = 4
  p.available![copper] = nominal / 8
  surveyExports(w)
  expect(p.inquiries![copper]).toBeCloseTo((1.5 * nominal) / 4)
  p.available![copper] = nominal / 2
  surveyExports(w)
  expect(p.inquiries![copper]).toBeCloseTo((1.5 * nominal) / 2)
})

it('pays for an export line from free cash before raising debt or outside shares', () => {
  const { w, x, bank } = pair(15)
  x.reserves = 1e9
  const before = x.reserves
  surveyExports(w)
  expect(x.pit!.value).toBeGreaterThan(0)
  expect(before - x.reserves).toBeCloseTo(x.pit!.value, 4)
  expect(bank.book.some((l) => l.pit)).toBe(false)
  expect(x.outside).toBeUndefined()
  expect(x.reinvested).toBeCloseTo(x.pit!.value)
})
it('does not spend customer deposits on export equipment', () => {
  const { town, w, x } = pair(15)
  x.reserves = x.customerFunds = 1e8
  surveyExports(w)
  expect(x.pit!.value).toBeGreaterThan(0)
  expect(x.reserves).toBe(1e8)
  expect(town.plant.stock[material]).toBeLessThan(1e12)
})

it('converts an old pit only once across JSON saves, without charging for it again', () => {
  const { town, x } = pair(15)
  x.pit = { units: 2 * installed(town), value: 1000 }
  delete town.capital
  const old = JSON.parse(JSON.stringify(town)) as Port
  expect(plantLines(old, old.businesses![mine])).toBeCloseTo(3)
  depreciate(old)
  expect(old.capital!.pending).toBe(0)
  const resumed = JSON.parse(JSON.stringify(old)) as Port
  depreciate(old)
  depreciate(resumed)
  const shop = resumed.businesses![mine]
  expect(plantLines(resumed, shop)).toBeCloseTo(
    plantLines(old, old.businesses![mine]),
  )
  expect(plantLines(resumed, shop)).toBeLessThan(3)
  expect(shop.pit!.value).toBeCloseTo(500 * (plantLines(resumed, shop) - 1))
  expect(resumed.capital!.pending).toBe(0)
})
