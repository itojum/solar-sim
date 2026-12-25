import { expect, it } from 'vitest'
import { createWorld, resources } from './index'
import { found, refresh } from './economy'
import {
  monthlyMaintenance,
  nextInvestment,
  operateFacilities,
} from './facilities'
import { canGrow } from './stability'
import { YEAR } from './core'

function outpost() {
  const w = createWorld(2026),
    f = w.factions.f0
  const b = found(w, f, 'colony', 'mars', '火星第一基地', 10000)
  const pay = () => {
    const due = monthlyMaintenance(b, f)
    const before = { ...b.stock }
    w.day += 30
    operateFacilities(w, b, f)
    return { due, before }
  }
  return { w, b, f, pay }
}

it('funds equipment in installments and pauses construction during an input shortage', () => {
  const { b, f, pay } = outpost()
  const quote = nextInvestment(b, f)!
  const level = b.facilities[quote.target].level
  const { before, due } = pay()
  expect(b.construction?.spentMonths).toBe(1)
  for (const r of resources)
    expect(before[r] - b.stock[r]).toBeCloseTo(
      due[r] + quote.cost[r] / quote.months,
    )
  const snapshot = structuredClone(b.construction)
  const fuel = b.stock.fuel
  b.stock.fuel = b.reserves.fuel * 0.07
  const pause = pay()
  expect(b.construction).toEqual(snapshot)
  expect(b.stock.metal).toBeCloseTo(pause.before.metal - pause.due.metal)
  b.stock.fuel = fuel
  for (let i = 1; i < quote.months; i++) pay()
  expect(b.facilities[quote.target].level).toBe(level + 1)
  expect(b.construction).toBeUndefined()
  expect(b.lastInvestment?.cost).toEqual(quote.cost)
  expect(monthlyMaintenance(b, f).metal).toBeGreaterThan(due.metal)
})

it('reduces output when maintenance fails and uses automation to reduce overhead', () => {
  const { b, f, pay } = outpost()
  const before = b.production
  const lowTech = monthlyMaintenance(b, f)
  f.tech.automation = 5
  for (const line of Object.values(b.equipment!)) line.levels.automation = 5
  expect(monthlyMaintenance(b, f).metal).toBeLessThan(lowTech.metal)
  b.stock.metal = 0
  pay()
  refresh(b, f)
  expect(b.maintenancePaid).toBe(0)
  expect(b.damage).toBeGreaterThan(0)
  expect(b.production).toBeLessThan(before)
  expect(b.construction).toBeUndefined()
})

it('expands a full habitat repeatedly through local investment and restarts family formation', () => {
  const { b, f, pay } = outpost()
  b.status = 'stable'
  b.stability = 90
  for (const v of b.facilities) v.level = 5
  for (let cycle = 1; cycle <= 2; cycle++) {
    b.population = b.capacity
    refresh(b, f)
    for (const r of resources) b.stock[r] = b.reserves[r]
    const initial = b.capacity
    expect(canGrow(b)).toBe(false)
    const quote = nextInvestment(b, f)!
    expect(quote.capacityAdded).toBeGreaterThan(0)
    for (let i = 0; i < quote.months; i++) pay()
    expect(b.housingProjects).toBe(cycle)
    expect(b.capacity).toBe(initial + quote.capacityAdded)
    expect(b.stock.metal).toBeLessThan(b.reserves.metal - quote.cost.metal)
    expect(canGrow(b)).toBe(true)
    refresh(b, f)
    expect((b.growth * YEAR) / b.population).toBeGreaterThan(0.01)
    expect((b.growth * YEAR) / b.population).toBeLessThan(0.03)
  }
})
