import { expect, it } from 'vitest'
import { createWorld, resources } from './index'
import { found, refresh } from './economy'
import {
  monthlyMaintenance,
  nextInvestment,
  repairSites,
  repairUnits,
} from './facilities'
import { buildMonth, supplySite } from './siteFixture'
import { jobUnits } from './building'
import { material } from './materialId'
import { canGrow } from './stability'
import { YEAR } from './core'

function outpost() {
  const w = createWorld(2026),
    f = w.factions.f0
  const b = found(w, f, 'colony', 'mars', '火星第一基地', 10000)
  supplySite(b)
  const pay = () => {
    const due = monthlyMaintenance(b, f)
    const before = { ...b.stock }
    w.day += 30
    buildMonth(w, b, f)
    return { due, before }
  }
  return { w, b, f, pay }
}

it('funds equipment in installments and pauses construction during an input shortage', () => {
  const { b, f, pay } = outpost()
  const quote = nextInvestment(b, f)!
  const level = b.facilities[quote.target].level
  const p = b.plant!,
    works = p.publicOrders ?? 0,
    shelf = 500
  p.stock[material] = shelf
  const { before, due } = pay()
  expect(b.construction?.spentMonths).toBe(1)
  for (const r of resources) expect(before[r] - b.stock[r]).toBeCloseTo(due[r])
  const units = jobUnits(quote) / quote.months
  expect(shelf - p.stock[material]).toBeCloseTo(units)
  // The owner's own cash, the bank and the public purse add up to the price.
  expect(p.publicOrders! + p.privateOrders! - works).toBeCloseTo(
    units * (p.salePrice?.[material] || p.price[material]),
  )
  const snapshot = structuredClone(b.construction)
  p.stock[material] = 0
  const pause = pay()
  expect(b.construction).toEqual(snapshot)
  expect(b.stock.metal).toBeCloseTo(pause.before.metal - pause.due.metal)
  supplySite(b)
  for (let i = 1; i < quote.months; i++) pay()
  expect(b.facilities[quote.target].level).toBe(level + 1)
  expect(b.construction).toBeUndefined()
  expect(b.lastInvestment?.cost).toEqual(quote.cost)
  expect(monthlyMaintenance(b, f).energy).toBeGreaterThan(due.energy)
})

it('reduces output when maintenance fails and uses automation to reduce overhead', () => {
  const { b, f, pay } = outpost()
  const before = b.production
  const lowTech = monthlyMaintenance(b, f)
  f.tech.automation = 5
  for (const line of Object.values(b.equipment!)) line.levels.automation = 5
  expect(monthlyMaintenance(b, f).energy).toBeLessThan(lowTech.energy)
  b.stock.water = 0
  pay()
  refresh(b, f)
  expect(b.maintenancePaid).toBe(0)
  expect(b.damage).toBeGreaterThan(0)
  expect(b.production).toBeLessThan(before)
  expect(b.construction).toBeUndefined()
})

it('mends the site with material and lets it wear out over forty years without', () => {
  const { b, f } = outpost()
  const p = b.plant!
  b.damage = 0
  const due = repairUnits(b, f)
  expect(due).toBeGreaterThan(0)
  p.stock[material] = 3 * due
  repairSites(b, f)
  expect(p.stock[material]).toBeCloseTo(2 * due)
  expect(b.repairs).toEqual({ due, used: due })
  expect(b.damage).toBe(0)
  p.stock[material] = 0
  for (let i = 0; i < 240; i++) repairSites(b, f)
  expect(b.damage).toBeCloseTo(0.5)
})

it('expands a full habitat repeatedly through local investment and restarts family formation', () => {
  const { b, f, pay } = outpost()
  b.status = 'stable'
  b.stability = 90
  for (const v of b.facilities) v.level = 5
  b.habitat!.level = 5
  for (let cycle = 1; cycle <= 2; cycle++) {
    b.population = b.capacity
    refresh(b, f)
    for (const r of resources) b.stock[r] = b.reserves[r]
    const initial = b.capacity
    expect(canGrow(b)).toBe(false)
    // Homes have a building site of their own at a colony.
    pay()
    const quote = b.homesite!
    expect(quote.capacityAdded).toBeGreaterThan(0)
    for (let i = 1; i < quote.months; i++) pay()
    expect(b.housingProjects).toBe(cycle)
    expect(b.capacity).toBe(initial + quote.capacityAdded)
    expect(canGrow(b)).toBe(true)
    refresh(b, f)
    expect((b.growth * YEAR) / b.population).toBeGreaterThan(0.005)
    expect((b.growth * YEAR) / b.population).toBeLessThan(0.03)
  }
})
