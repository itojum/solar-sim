import { expect, it } from 'vitest'
import { closeMonths, fixtures } from './damageFixture'
import { handlingCapacity } from './ground'
import { fundAcademies, settleAcademy } from './labs'
import { recruit } from './labor'
import { createWorld } from './index'
import { manufacture, productionRestriction } from './products'
import { researchCapacity } from './technology'
import { utilityBid } from './utilityService'
import { workout } from './credit'
import type { Port } from './portQuotes'

const steps = [0, 0.3, 0.6, 0.649999, 0.65, 0.650001, 0.8, 0.95, 0.999999, 1]

it('reduces factory output with damage and stops only at total destruction or without power', () => {
  const { b, f, item } = fixtures.factory()
  const run = (damage: number, energy?: number) => {
    const site = structuredClone(b)
    site.damage = damage
    if (energy !== undefined) site.stock.energy = energy
    manufacture(site, f, site.plant!, false)
    return site.plant!.made[item]
  }
  const made = steps.map((d) => run(d))
  for (let i = 1; i < made.length; i++) expect(made[i]).toBeLessThanOrEqual(made[i - 1])
  expect(made.every(Number.isFinite)).toBe(true)
  expect(made[4]).toBeGreaterThan(0)
  expect(made[4]).toBeCloseTo(made[3], 3)
  expect(made[5]).toBeCloseTo(made[4], 3)
  expect(made[8]).toBeGreaterThan(0)
  expect(made[8]).toBeLessThan(made[0] * 1e-3)
  expect(made[9]).toBe(0)
  expect(run(0.65, 0)).toBe(0)
  b.damage = 1
  expect(productionRestriction(b, f, item)).toContain('修復')
})

it('quotes supply contracts from what the damaged plant still makes', () => {
  const { w, b, f, x, p } = fixtures.utility()
  const quote = (damage: number) => {
    b.damage = damage
    return utilityBid({ world: w }, b, f, x, 0)?.contract.request
  }
  const before = quote(0.649999)
  expect(before).toBeGreaterThan(0)
  for (const d of [0.65, 0.650001, 0.95]) expect(quote(d)).toBe(before)
  expect(quote(1)).toBeUndefined()
  p.made[0] = 0
  expect(quote(0.65)).toBeUndefined()
})

it('lets several investors rebuild a damaged business only while the quote still pays', () => {
  const rescue = (damage: number, price = 10) => {
    const { w, b, x, p } = fixtures.rescue()
    b.damage = damage
    p.used[3] = p.available![3] = 5
    p.price[3] = price
    const cash = () =>
      Object.values(b.businesses!).reduce((n, v) => n + v.reserves, 0)
    const before = cash()
    workout(w, b)
    return { kind: x.turnaround?.kind, spent: before - cash() }
  }
  const before = rescue(0.649999)
  expect(before.kind).toBe('追加出資')
  // Only the wage debt leaves the firms. Shares are a transfer between them.
  expect(before.spent).toBeCloseTo(12)
  for (const d of [0.65, 0.650001, 0.95]) expect(rescue(d)).toEqual(before)
  expect(rescue(1).kind).not.toBe('追加出資')
  expect(rescue(0.65, 1).kind).not.toBe('追加出資')
})

it('scales manual receipts with the crew and never receives less at a better terminal', () => {
  const { b } = fixtures.factory()
  const port = b as Port
  const room = (population: number, damage = 1, force = population) => {
    port.population = population
    port.damage = damage
    port.labor = { force } as NonNullable<typeof port.labor>
    return handlingCapacity(port)
  }
  for (const [n, units] of [[0, 0], [1, 0.05], [79, 3.95], [80, 4], [81, 4.05]])
    expect(room(n).manualRoom).toBeCloseTo(units)
  expect(room(80, 1, 0).manualRoom).toBe(0)
  expect(room(1e6, 1, 3).manualRoom).toBe(3)
  let last = Infinity
  for (const d of [0.9, 0.949999, 0.95, 0.950001, 0.98, 0.999999, 1]) {
    const { manualRoom, capacity } = room(1e6, d)
    expect(manualRoom + capacity).toBeLessThanOrEqual(last + 1e-6)
    last = manualRoom + capacity
    expect(last).toBeGreaterThanOrEqual(0.05e6 - 1e-6)
  }
  port.blockade = 'f1'
  expect(room(1e6).manualRoom).toBe(0)
  port.blockade = undefined
  port.kind = 'colony'
  port.maintenancePaid = 0
  expect(room(1000, 0.5).manualRoom).toBeCloseTo(25)
  expect(room(1000, 1).manualRoom).toBe(0)
})

it('keeps research done on power that the closing used up, but not through the next blackout', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions.f0
  closeMonths(w, 1)
  fundAcademies(w)
  recruit(b, 1)
  const a = b.academy!
  const supplied = (energy: number) => {
    const site = structuredClone(b)
    site.plant!.stock[2] = site.stock.energy = energy
    site.plant!.used[2] = 0
    settleAcademy(site)
    return { site, result: researchCapacity(f, [site]), rate: f.knowledge!.rate }
  }
  const need = (Math.min(a.seats, a.scientists) * 0.018) / 2
  const short = supplied(need)
  expect(short.site.stock.energy).toBe(0)
  expect(short.result.effective).toBeGreaterThan(0)
  expect(short.site.academy!.apprenticeship).not.toBe(a.apprenticeship)
  const more = supplied(need * 1.1)
  expect(more.result.effective).toBeGreaterThan(short.result.effective)
  expect(supplied(need * 1.000001).result.effective).toBeCloseTo(
    short.result.effective, -2)
  const dark = supplied(0)
  expect(dark.result.effective).toBe(0)
  expect(dark.rate).toBe(0)
  expect(dark.site.academy!.apprenticeship).toBe(a.apprenticeship)
  // A suspended institute cannot report the previous closing again.
  short.site.academy!.active = false
  settleAcademy(short.site)
  expect(researchCapacity(f, [short.site]).effective).toBe(0)
})
