import type { Business } from './types'
import { extension } from './basicCatalog'
import { install } from './capital'
import { it, expect } from 'vitest'
import { createWorld, resources } from './index'
import { usage } from './households'
import data from '../data/economy.json'
import { basicDemand } from './planning'
import { economy, found, refresh } from './economy'
import { industrySummary, shipyardLevel } from './industry'
import { nextInvestment } from './facilities'
import { buildMonth, supplySite } from './siteFixture'

it('keeps installed plant through a workforce loss and runs it with automation', () => {
  const w = createWorld(77),
    f = w.factions.f0
  const b = found(w, f, 'colony', 'mercury', '精錬所', 10000)
  const initial = industrySummary(b, f)
  b.population /= 4
  refresh(b, f)
  const manual = industrySummary(b, f)
  expect(manual.capacity).toBe(initial.capacity)
  expect(manual.output.metal).toBeLessThan(initial.output.metal)
  f.tech.automation = 5
  for (const line of Object.values(b.equipment!)) line.levels.automation = 5
  refresh(b, f)
  const automated = industrySummary(b, f)
  expect(automated.output.metal).toBeGreaterThan(manual.output.metal)
  expect(automated.inputs.energy).toBeGreaterThan(manual.inputs.energy)
  b.stock.energy = 0
  const before = b.stock.metal
  economy(b, w.day + 1)
  // No power, so no refining. Metal is only withdrawn on actual orders.
  expect(b.stock.metal).toBeCloseTo(before)
  expect(b.meter!.used[1]).toBe(0)
  expect(b.meter!.made[1]).toBeCloseTo(0)
})

it('installs new lines through paid projects and enlarges yards like any other firm', () => {
  const w = createWorld(77),
    f = w.factions.f0
  f.tech.automation = f.tech.shipbuilding = 4
  const b = found(w, f, 'colony', 'moon', '造船基地', 10000)
  // Mature fixture with trained staff and commissioned local equipment.
  Object.assign(b.local!.levels, f.tech)
  for (const x of Object.values(b.equipment!)) Object.assign(x.levels, f.tech)
  for (const v of b.facilities) v.level = 4
  b.habitat!.level = 4
  b.facilities.push({ type: '造船所', level: 1 })
  supplySite(b)
  const before = b.industry!
  const quote = nextInvestment(b, f)!
  expect(quote.industryAdded).toBeGreaterThan(0)
  for (let i = 0; i < quote.months; i++) buildMonth(w, b, f)
  expect(b.industry).toBeCloseTo(before + quote.industryAdded!)
  expect(b.plant!.publicOrders).toBeGreaterThan(0)
  refresh(b, f)
  for (const r of resources) b.stock[r] = b.reserves[r]
  const firm = ((b.businesses ??= {}).造船所 = {
    rate: 1,
    state: '稼働',
    reserves: 0,
    profit: 0,
    losses: 0,
    reason: '',
  } as Business)
  const alone = shipyardLevel(b)
  install(b, firm, 1, extension)
  expect(shipyardLevel(b) / alone).toBeCloseTo(1 + extension)
  b.blockade = 'f1'
  expect(shipyardLevel(b)).toBe(0)
})

it('reduces metal and power requirements only at the departure yard', async () => {
  const { costForLeg } = await import('./shipCosts')
  const { transfer } = await import('./logistics')
  const w = createWorld(77),
    f = w.factions.f0
  const b = found(w, f, 'colony', 'moon', '月面港', 4000)
  const route = transfer(w, 'moon', 'earth', f)!
  const bare = costForLeg(f, route, 'warship', { port: b })
  b.facilities.push({ type: '造船所', level: 3 })
  const local = costForLeg(f, route, 'warship', { port: b })
  expect(local.metal).toBeLessThan(bare.metal)
  expect(local.energy).toBeLessThan(bare.energy)
  b.blockade = 'f1'
  expect(costForLeg(f, route, 'warship', { port: b })).toEqual(bare)
})

it('charges only delivered water and scales distress to the uncovered fraction', () => {
  const w = createWorld(77)
  const b = w.bases.b0
  b.population = 1000
  b.growth = 0
  b.stock.water = 0
  const demand = data.resources.water.demand * usage(b, 0)
  b.balance.water = -0.1 * demand
  b.industrialInputs = undefined
  b.meter!.made.fill(0)
  b.meter!.used.fill(0)
  const full = structuredClone(b)
  full.balance.water = -demand
  const limited = structuredClone(b)
  const unavailable = structuredClone(full)
  limited.localLimits!.water = unavailable.localLimits!.water = 0
  economy(limited, w.day + 1)
  economy(unavailable, w.day + 1)
  economy(b, w.day + 1)
  economy(full, w.day + 1)
  expect(b.meter!.used[0]).toBeCloseTo(0.9 * demand)
  expect(b.meter!.made[0]).toBeCloseTo(0.9 * demand)
  expect(full.meter!.used[0]).toBe(0)
  expect(full.meter!.made[0]).toBe(0)
  // Collection covers the small shortfall without billing the household.
  expect(b.population).toBe(1000)
  expect(full.population).toBeLessThan(1000)
  expect(full.population).toBeGreaterThan(unavailable.population)
  expect(1000 - limited.population).toBeCloseTo((1000 - unavailable.population) / 10, 8)
})

it('meters only residential withdrawals plus operating inputs and separately plans metal orders', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  const people = b.population / 1000
  const m = b.meter!
  m.used.fill(0)
  m.inputs.fill(0)
  m.spoiled = 0
  expect(basicDemand(b, 1, 32)).toBeCloseTo(32 + (b.maintenance?.metal ?? 0))
  economy(b, w.day + 1)
  for (let i = 0; i < 5; i++) {
    const expected = people * data.resources[resources[i]].demand * usage(b, i)
    const lost = i === 3 ? m.spoiled! : 0
    expect(m.used[i] - m.inputs[i] - lost).toBeCloseTo(expected)
  }
  expect(m.used[1]).toBe(0)
})
