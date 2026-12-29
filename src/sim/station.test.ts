import { expect, it } from 'vitest'
import { createWorld, step, type World } from './index'
import { material } from './materialId'
import { updateColony } from './stability'
import { serveStations } from './station'

const station = (w: World) =>
  Object.values(w.bases).find((b) => b.kind === 'station')!
const advance = (w: World, months: number) => {
  for (let i = 0; i < months * 30; i++) step(w)
}

it('relieves the crew from the home city and keeps the station supplied', () => {
  const w = createWorld(2026)
  advance(w, 60)
  const b = station(w),
    d = b.demography!
  expect(b.status).not.toBe('abandoned')
  expect(b.population).toBeGreaterThan(11)
  expect(d.elder).toBeLessThan(0.05)
  expect(b.cycles!.oxygenCoverage).toBeCloseTo(1)
  expect(b.repairs!.used).toBeCloseTo(b.repairs!.due)
  expect(b.damage).toBeLessThan(0.05)
  // Everybody aboard came up from somewhere. Nobody was born here.
  expect(d.trend[4]).toBeGreaterThan(20)
  expect(d.trend[0]).toBe(0)
}, 60_000)

it('lets a station without a ferry run down and stand empty', () => {
  const w = createWorld(2026)
  const b = station(w)
  advance(w, 1)
  // Nobody below: the owner keeps only the station.
  for (const x of Object.values(w.bases))
    if (x.kind === 'city' && x.ownerId === b.ownerId) x.blockade = 'test'
  b.population = 12
  for (let i = 0; i < 24; i++) {
    // Keep foreign visitors away as well.
    b.unrest = 80
    advance(w, 1)
  }
  expect(b.population).toBeLessThan(12)
  expect(b.plant!.stock[material]).toBe(0)
  const cash = b.households!.groups.reduce((sum, g) => sum + g.savings, 0)
  expect(cash).toBeGreaterThan(0)
  const f = w.factions[b.ownerId],
    reserves = f.budget!.reserves
  b.population = 0.5
  updateColony(w, b)
  expect(f.budget!.reserves - reserves).toBeCloseTo(cash, 6)
  expect(b.status).toBe('abandoned')
  expect(b.population).toBe(0)
  const damage = b.damage
  advance(w, 12)
  expect(b.population).toBe(0)
  expect(b.damage).toBeGreaterThan(damage)
}, 60_000)

it('moves residents without creating or losing any', () => {
  const w = createWorld(0)
  advance(w, 2)
  const b = station(w)
  b.population = 5
  // A crew-only rotation is free of supply charges. Request a real delivery.
  b.cycles!.oxygenReserve = 0
  w.bases.b0.plant!.stock[5] = 1
  const total = () =>
    Object.values(w.bases).reduce((sum, x) => sum + x.population, 0)
  const before = total(),
    f = w.factions[b.ownerId],
    cash = f.budget!.reserves,
    bill = f.settlementBill ?? 0
  serveStations(w)
  expect(b.population).toBeCloseTo(12)
  expect(Math.abs(total() - before)).toBeLessThan(1e-3)
  expect(cash - f.budget!.reserves).toBeCloseTo(f.settlementBill! - bill, 7)
  expect(f.settlementBill!).toBeGreaterThan(bill)
})

it('matches the monthly Wasm ferry manifest and cash transfer', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const w = createWorld(0)
  advance(w, 2)
  const b = station(w)
  b.population = 5
  b.cycles!.oxygenReserve = 0
  w.bases.b0.plant!.stock[5] = 1
  const reference = structuredClone(w)
  serveStations(reference)
  const wasm = testEngine()
  setEngine(wasm)
  onTestFinished(() => setEngine(undefined))
  serveStations(w)
  expect(wasm.world!.counts[232]).toBeGreaterThan(0)
  expect(b.population).toBeCloseTo(12)
  expect(b.cycles).toEqual(reference.bases[b.id].cycles)
  expect(b.plant!.stock).toEqual(reference.bases[b.id].plant!.stock)
  expect(w.bases.b0.plant!.stock).toEqual(reference.bases.b0.plant!.stock)
  expect(w.factions[b.ownerId].budget).toEqual(
    reference.factions[b.ownerId].budget,
  )
})

it('rechecks a second rotation against the same treasury and leaves an unfuelled shuttle on the ground', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const w = createWorld(0)
  advance(w, 2)
  const first = station(w)
  first.population = 6
  first.cycles!.oxygenReserve = 0
  first.plant!.stock[material] = 0
  first.damage = 0.81
  first.households!.groups[0].fundUnits = { z: 11, a: 1 }
  first.households!.groups[2].fundUnits = { cross: 3 }
  const home = w.bases.b0
  home.households!.groups[0].fundUnits = { a: 10, c: 21 }
  home.plant!.stock[5] = 1
  home.plant!.stock[material] = 100
  const treasury = w.factions[first.ownerId].budget!
  treasury.reserves = 1000
  const quote = structuredClone(w)
  serveStations(quote)
  const bill =
    treasury.reserves - quote.factions[first.ownerId].budget!.reserves
  expect(bill).toBeGreaterThan(0)
  treasury.reserves = 1.5 * bill
  const second = structuredClone(first)
  second.id = 'another-station'
  w.bases[second.id] = second
  const grounded = structuredClone(w)
  for (const p of Object.values(grounded.bases)) p.stock.fuel = 0
  const denied = structuredClone(grounded)
  const ref = structuredClone(w)
  serveStations(ref)
  expect(ref.bases[first.id].population).toBeCloseTo(12)
  expect(ref.bases[second.id].population).toBe(6)
  const wasm = testEngine()
  setEngine(wasm)
  onTestFinished(() => setEngine(undefined))
  serveStations(w)
  expect(wasm.world!.counts[232]).toBe(2)
  expect(w.factions[first.ownerId].budget).toEqual(
    ref.factions[first.ownerId].budget,
  )
  expect(w.movementHistory).toEqual(ref.movementHistory)
  for (const p of [first, second, home]) {
    const expected = ref.bases[p.id]
    expect(p.population).toBe(expected.population)
    expect(p.households).toEqual(expected.households)
    expect(p.academy).toEqual(expected.academy)
    expect(p.demography).toEqual(expected.demography)
    expect(p.stock).toEqual(expected.stock)
    expect(p.plant!.stock).toEqual(expected.plant!.stock)
    expect(p.enterpriseStock?.shipped).toEqual(
      expected.enterpriseStock?.shipped,
    )
    expect(p.cycles).toEqual(expected.cycles)
  }
  serveStations(grounded)
  expect(grounded.factions[first.ownerId].budget).toEqual(
    denied.factions[first.ownerId].budget,
  )
  for (const p of [first, second, home]) {
    expect(grounded.bases[p.id].population).toBe(denied.bases[p.id].population)
    expect(grounded.bases[p.id].stock).toEqual(denied.bases[p.id].stock)
    expect(grounded.bases[p.id].plant!.stock).toEqual(
      denied.bases[p.id].plant!.stock,
    )
  }
})
