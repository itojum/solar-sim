import { it, expect } from 'vitest'
import { createWorld, step } from './index'
import { YEAR } from './core'
import { fundAcademies, settleAcademy } from './labs'
import { recruit } from './labor'

it('funds research from the current workforce, posts real purchases and reconciles appropriations', () => {
  const w = createWorld(2026)
  const b = w.bases.b0,
    f = w.factions.f0
  expect(b.academy!.power).toBeGreaterThan(0)
  for (let i = 0; i < 12; i++) {
    for (let d = 0; d < 30; d++) step(w)
    const a = b.academy!,
      x = b.businesses!
    expect(a.spent).toBeLessThanOrEqual(a.allowance + 1e-6)
    expect(a.spent).toBeCloseTo(x.大学.revenue! + x.研究所.revenue!)
    const spent = Object.values(w.bases)
      .filter((site) => site.ownerId === f.id)
      .reduce((sum, site) => sum + (site.academy?.spent ?? 0), 0)
    expect((spent * YEAR) / 30).toBeCloseTo(f.budget!.research)
    expect(a.faculty + a.researchers).toBeLessThanOrEqual(a.scientists)
    expect(a.skilled + a.engineers + a.scientists).toBeLessThanOrEqual(a.force)
    expect(a.spent).toBeGreaterThan(x.大学.payroll! + x.研究所.payroll!)
    expect(x.大学.profit + x.研究所.profit).toBe(0)
    expect(b.labor!.employed).toBeLessThanOrEqual(b.labor!.force)
    expect(b.labor!.incomeTax).toBeCloseTo(b.labor!.payroll * b.incomeRate!)
  }
})

it('does not turn unspent appropriations, equipment without trained staff, or a blackout into science', () => {
  const w = createWorld(2026)
  const b = w.bases.b0,
    f = w.factions.f0
  for (let i = 0; i < 30; i++) step(w)
  f.budget!.researchLimit = 1e15
  fundAcademies(w)
  b.academy!.scientists = 100
  recruit(b, 1)
  b.plant!.stock[2] = 0
  settleAcademy(b)
  expect(b.academy!.power).toBe(0)
  expect(b.academy!.spent).toBeLessThan(b.academy!.allowance)
  expect(b.academy!.researchers + b.academy!.faculty).toBeLessThanOrEqual(100)
  b.academy!.scientists = 0
  b.plant!.stock[2] = 100
  recruit(b, 1)
  settleAcademy(b)
  expect(b.academy!.power).toBe(0)
  expect(b.academy!.spent).toBeCloseTo(
    b.businesses!.大学.payroll! + b.businesses!.研究所.payroll!,
  )
  expect(b.academy!.spent).toBeGreaterThan(0)
})

it('limits automatic production to available technical staff and shares a national ceiling across sites', () => {
  const w = createWorld(2026)
  const b = w.bases.b0,
    f = w.factions.f0,
    second = w.bases.b1
  for (let i = 0; i < 30; i++) step(w)
  second.ownerId = f.id
  f.budget!.researchLimit = 1000
  fundAcademies(w)
  const granted = Object.values(w.bases)
    .filter((site) => site.ownerId === f.id)
    .reduce((n, site) => n + (site.academy?.allowance ?? 0), 0)
  expect(granted).toBeCloseTo((1000 * 30) / YEAR)
  b.academy!.engineers = 0
  Object.assign(b.businesses!.採掘場, { state: '稼働', rate: 1 })
  // No new graduates during the review under test.
  b.serviceMarket!['教育・職業訓練'].served = 0
  delete b.equipment
  recruit(b, 5)
  expect(
    b.businesses!.採掘場.trainedLimit ?? b.businesses!.採掘場.workers,
  ).toBeLessThan(13)
  expect(b.businesses!.採掘場.openings).toBeGreaterThan(13)
})

it('transports real credentials once and opens a time-limited foreign knowledge channel on arrival', async () => {
  const { bookTrip, advanceTravel } = await import('./travel')
  const { relationKey } = await import('./core')
  const w = createWorld(2026),
    home = w.bases.b0,
    host = w.bases.b1
  w.relations[relationKey(home.ownerId, host.ownerId)] = 90
  const before = home.academy!.engineers + host.academy!.engineers
  const ship = bookTrip(w, home, host, 'migration')!
  expect(ship.credentials!.engineers).toBeGreaterThan(0)
  expect(
    home.academy!.engineers +
      host.academy!.engineers +
      ship.credentials!.engineers,
  ).toBe(before)
  const copy = JSON.parse(JSON.stringify(w)) as typeof w
  copy.day = ship.route!.arrive
  advanceTravel(copy)
  expect(
    copy.bases.b0.academy!.engineers + copy.bases.b1.academy!.engineers,
  ).toBe(before)
  expect(copy.factions.f1.knowledge!.immigrants!.f0).toBe(copy.day + 720)
})

it('expands the qualified workforce through teaching and charges households no government tuition', async () => {
  const { closeAccounts } = await import('./accounts')
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const b = w.bases.b0
  const advanced = structuredClone(b)
  const paid = b.plant!.household,
    before = b.academy!.scienceSeats!,
    carried = b.academy!.training
  settleAcademy(b, 1)
  settleAcademy(advanced, 16)
  expect(advanced.academy!.scientists).toBeGreaterThan(b.academy!.scientists)
  // Whole cohorts can leave the same fractional place as last month.
  const seats = Math.floor(
    carried + b.academy!.faculty * b.academy!.uptime * 0.2,
  )
  expect(seats).toBeGreaterThan(0)
  expect(b.academy!.scienceSeats).toBeCloseTo((before + seats * 0.08) % 1, 8)
  expect(b.plant!.household).toBe(paid)
  const g = b.academy!.spent
  closeAccounts(w)
  const value = b.accounts!.gdp
  b.academy!.spent = 0
  closeAccounts(w)
  expect(((value - b.accounts!.gdp) * 30) / YEAR).toBeCloseTo(g)
})
