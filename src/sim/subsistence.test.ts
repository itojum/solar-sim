import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { weather } from './weather'
import { found } from './economy'
import { YEAR } from './core'
import { closeAccounts } from './accounts'
import { closeOccupations } from './occupations'
import { reconcileWorkforce, renewShifts } from './labor'
import { assignPlots, collectedWater, harvest } from './subsistence'
import { layOutWorld } from './shapes'
import { rations } from './materialId'

function distress(seed = 2026) {
  const w = createWorld(seed)
  const b = w.bases.b0
  for (const x of Object.values(b.businesses!)) x.workers = 0
  reconcileWorkforce(b)
  b.stock.water = 1e6
  b.damage = 0
  b.localLimits!.food = b.normalFood + 10
  b.balance.food = 0
  b.households!.realized = 0.5
  b.households!.duration = 6
  return { w, b, l: b.labor! }
}

it('reserves only idle land, releases growers before payroll and respects physical limits', () => {
  const { b, l } = distress()
  const pay = l.paidWorkers
  assignPlots(b)
  closeOccupations(b)
  expect(l.growers).toBe(Math.floor(10 / 0.001725))
  expect(l.paidWorkers).toBe(pay)
  expect(l.employed + l.unemployed).toBe(l.force)
  expect(b.occupations!.employed[0]).toBe(l.growers)
  expect(b.occupations!.wages[0]).toBe(0)
  assignPlots(b)
  expect(l.employed).toBe(l.growers)
  b.stock.water = 0
  b.weather.precipitation = 0
  b.foodDelta = 0
  expect(harvest(b, 10)).toBeCloseTo(l.growers! * 0.001725 * 0.5)
  renewShifts(b, l.automation)
  expect(l.employed).toBe(0)
  expect(l.paidWorkers).toBe(0)
  b.stock.water = 1
  b.localLimits!.food = b.normalFood
  assignPlots(b)
  expect(l.employed).toBe(0)
  b.localLimits!.food += 10
  b.kind = 'station'
  assignPlots(b)
  expect(l.employed).toBe(0)
})

it('responds to shortages after allowing for preserved food even at low unemployment', () => {
  const { b, l } = distress()
  Object.assign(l, {
    force: 1000,
    employed: 950,
    unemployed: 50,
    unemployment: 0.05,
  })
  b.households!.realized = 1
  b.stock.food = 0
  b.balance.food = -0.01
  b.plant!.stock[rations] = 1
  assignPlots(b)
  expect(l.employed).toBe(950)
  b.plant!.stock[rations] = 0
  assignPlots(b)
  expect(l.growers).toBe(6)
  expect(l.employed).toBe(956)
})

it('posts one harvest to GDP and consumption without cash, inventory or receivable changes', () => {
  const { w, b } = distress()
  const p = b.plant!
  p.unpaid = Array.from(p.made, (_, i) => (i === 3 ? 10 : 0))
  closeAccounts(w)
  expect(b.occupations!.inKind).toBe(0)
  const cash = p.household,
    stock = b.stock.food,
    sales = b.businesses!.農場.revenue
  const before = b.accounts!,
    made = p.made[3],
    used = p.used[3]
  const claims = w.factions[b.ownerId].accounts!.audit!.receivables
  b.foodDelta = 0
  expect(harvest(b, 3)).toBe(3)
  closeAccounts(w)
  closeAccounts(w)
  const value = 3 * p.price[3]
  expect(p.made[3]).toBeCloseTo(made + 3)
  expect(p.used[3]).toBeCloseTo(used + 3)
  expect(b.accounts!.gdp - before.gdp).toBeCloseTo((value * YEAR) / 30, 0)
  expect(b.accounts!.household! - before.household!).toBeCloseTo(
    (value * YEAR) / 30,
    0,
  )
  expect(b.occupations!.inKind).toBe(value)
  expect(p.household).toBe(cash)
  expect(b.stock.food).toBe(stock)
  expect(b.businesses!.農場.revenue).toBe(sales)
  expect(w.factions[b.ownerId].accounts!.audit!.receivables).toBe(claims)
})

it.each([2026, 0])(
  'preserves actual daily harvest across a mid-month save (%i)',
  (seed) => {
    const { w, b } = distress(seed)
    b.localLimits!.food += b.normalFood
    assignPlots(b)
    step(w)
    expect(b.meter!.homeFood).toBeGreaterThan(0)
    const copy = JSON.parse(JSON.stringify(w))
    layOutWorld(copy)
    for (let day = 1; day < 30; day++) {
      step(w)
      step(copy)
    }
    expect(b.plant!.homeFood).toBeGreaterThan(0)
    expect(copy.bases.b0.plant.homeFood).toBe(b.plant!.homeFood)
    expect(copy.bases.b0.occupations).toEqual(b.occupations)
  },
)

it('scales take-up with unmet needs and duration without targeting unemployment', () => {
  const { b, l } = distress()
  b.localLimits!.food += l.force
  b.households!.duration = 3
  assignPlots(b)
  expect(l.growers).toBe(Math.floor(l.force / 4))
  b.households!.realized = 1
  assignPlots(b)
  expect(l.growers).toBe(0)
})

it('allows rain-fed work on spare land when all machinery fails', () => {
  const { b, l } = distress()
  b.damage = 1
  b.foodDelta = 0
  assignPlots(b)
  expect(l.growers).toBe(Math.floor(10 / 0.001725))
  expect(harvest(b, 12)).toBeCloseTo(l.growers! * 0.001725)
  b.localLimits!.food = b.normalFood
  expect(harvest(b, 12)).toBe(0)
})

it('limits hand collection to unused catchment and local household needs', () => {
  const { b, l } = distress()
  b.stock.water = 0
  b.balance.water = -10
  b.industrialInputs = undefined
  b.localLimits!.water = 8
  b.weather.precipitation = 0
  b.foodDelta = 0
  assignPlots(b)
  expect(l.growers).toBeGreaterThan(0)
  expect(collectedWater(b, 10, 10)).toBe(2)
  b.weather.precipitation = 1
  expect(collectedWater(b, 10, 10)).toBe(4)
  expect(collectedWater(b, 1, 10)).toBe(1)
  b.balance.water = 0
  expect(collectedWater(b, 10, 10)).toBe(0)
  b.balance.water = -10
  b.kind = 'colony'
  expect(collectedWater(b, 10, 10)).toBe(0)
  expect(b.stock.water).toBe(0)
})

it('collects only liquid rain after global warming on a Martian surface site', () => {
  const w = createWorld(168)
  const b = found(w, w.factions.f0, 'colony', 'mars', '雨水試験', 10000)
  b.weather.lat = 90
  b.cooling = 0
  b.stock.water = 0
  b.balance.water = -10
  b.industrialInputs = undefined
  b.localLimits!.water = 8
  b.climate = { oxygen: 0.02, nitrogen: 0.08, water: 25000, warming: 0 }
  weather(b, 344)
  expect(collectedWater(b, 10, 10)).toBe(0)
  b.climate.warming = 200
  weather(b, 344)
  expect(b.weather.name).toBe('弱い雨')
  const wet = collectedWater(b, 10, 10)
  expect(wet).toBeGreaterThan(0)
  expect(wet).toBeLessThan(3)
  expect(b.stock.water).toBe(0)
  b.climate.water = 12000
  const less = collectedWater(b, 10, 10)
  expect(less).toBeGreaterThan(0)
  expect(less).toBeLessThan(wet)
  b.weather.temp = 50
  expect(collectedWater(b, 10, 10)).toBe(0)
  b.weather.temp = 0
  expect(collectedWater(b, 10, 10)).toBe(0)
})

it('limits rain-fed plots to wet days and excludes other kinds of rain', () => {
  const { b, l } = distress()
  b.kind = 'colony'
  b.bodyId = 'mars'
  b.weather.temp = 15
  b.weather.precipitation = 0.5
  b.climate = { oxygen: 0.02, nitrogen: 0.08, water: 25000, warming: 200 }
  b.foodDelta = 0
  b.balance.water = -10
  b.industrialInputs = undefined
  b.localLimits!.water = 8
  assignPlots(b)
  expect(l.growers).toBeGreaterThan(0)
  expect(harvest(b, 10)).toBeGreaterThan(0)
  b.weather.precipitation = 0
  expect(harvest(b, 10)).toBe(0)
  assignPlots(b)
  expect(l.growers).toBe(0)
  b.weather.precipitation = 0.5
  b.kind = 'station'
  expect(collectedWater(b, 10, 10)).toBe(0)
  b.kind = 'colony'
  b.climate = undefined
  for (const body of ['venus', 'titan', 'europa']) {
    b.bodyId = body
    expect(collectedWater(b, 10, 10)).toBe(0)
    assignPlots(b)
    expect(l.growers).toBe(0)
  }
})
