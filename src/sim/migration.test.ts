import { expect, it } from 'vitest'
import { createWorld, relationKey } from './index'
import { appeal, migrate } from './migration'
import { recruitment } from './immigration'
import { census } from './demography'
import { advanceTravel, bookTrip } from './travel'

function fixture() {
  const w = createWorld(2026),
    a = w.bases.b0,
    b = w.bases.b1
  for (const base of Object.values(w.bases))
    if (base !== a && base !== b && base.kind === 'city') base.blockade = 'f3'
  w.relations[relationKey(a.ownerId, b.ownerId)] = 70
  for (const base of [a, b]) {
    census(base)
    base.labor ??= {
      force: 500000000,
      employed: 400000000,
      unemployed: 100000000,
      payroll: 40000000,
      reference: 0.1,
      unemployment: 0.2,
      automation: 0.2,
      incomeTax: 8000000,
    }
    base.labor.unemployment = base === a ? 0.35 : 0
    base.labor.staffingGapRate = base === b ? 0.12 : 0
    base.unrest = base === a ? 85 : 0
  }
  return { w, a, b }
}
it('moves qualified workers and dependents across a friendly border without generating ships or residents', () => {
  const { w, a, b } = fixture()
  const start = a.population + b.population,
    occupants = b.population
  const skills = () =>
    [a, b].reduce(
      (n, x) =>
        n + x.academy!.engineers + x.academy!.scientists + x.academy!.skilled,
      0,
    )
  const initial = skills()
  migrate(w)
  expect(a.population + b.population).toBe(start)
  expect(b.population).toBeGreaterThan(occupants)
  expect(skills()).toBe(initial)
  expect(b.demography!.incoming).toBe(a.demography!.outgoing)
  expect(a.demography?.groundMove).toMatchObject({
    to: b.id,
    people: b.demography?.incoming,
  })
  expect(b.demography!.incoming).toBe(b.population - occupants)
  expect(Object.keys(w.ships)).toHaveLength(0)
  expect(w.chronicle.at(-1)?.text).toContain('集団移住')
})
it('keeps domestic migration open under hostile foreign relations and respects available housing', () => {
  const { w, a, b } = fixture()
  w.relations[relationKey(a.ownerId, b.ownerId)] = -100
  const before = a.population
  migrate(w)
  expect(a.population).toBe(before)
  b.ownerId = a.ownerId
  b.infrastructure!.coverage = b.housing!.condition = 1
  b.capacity = b.population + 13
  migrate(w)
  expect(b.demography!.incoming).toBe(13)
  expect(a.population).toBe(before - 13)
})
it('prefers higher real wages and vacancies but rejects blockaded hosts', () => {
  const { w, a, b } = fixture()
  const start = appeal(a, 0.2)
  a.labor!.payroll *= 2
  a.labor!.staffingGapRate = 0.1
  expect(appeal(a, 0.2)).toBeGreaterThan(start)
  b.blockade = 'f0'
  migrate(w)
  expect(a.demography!.outgoing).toBe(0)
})
it('ignores tourism but records actual passenger migration on boarding and arrival', () => {
  const w = createWorld(2026),
    a = w.bases.b0,
    b = Object.values(w.bases).find((x) => x.kind === 'station')!
  const origin = census(a),
    host = census(b)
  expect(bookTrip(w, a, b, 'tour')).toBeDefined()
  for (let i = 0; i < 16; i++) {
    w.day++
    advanceTravel(w)
  }
  expect(
    origin.incoming + origin.outgoing + host.incoming + host.outgoing,
  ).toBe(0)
  const ship = bookTrip(w, a, b, 'migration')!
  expect(origin.outgoing).toBe(ship.passengers)
  expect(host.incoming).toBe(0)
  w.day++
  advanceTravel(w)
  expect(host.incoming).toBe(ship.passengers)
})

it('opens labour migration when employers report sustained shortages but keeps borders and beds binding', () => {
  function move(pressure: number, relation = 70) {
    const { w, a, b } = fixture()
    a.unrest = b.unrest = 5
    a.labor!.unemployment = 0.12
    b.demography!.laborPressure = pressure
    w.relations[relationKey(a.ownerId, b.ownerId)] = relation
    migrate(w)
    return b.demography!.incoming
  }
  expect(move(0.8)).toBeGreaterThan(move(0))
  expect(move(0.8, -60)).toBe(0)
  const { w, b } = fixture()
  b.demography!.laborPressure = 1
  expect(recruitment(w, b)).toBeGreaterThan(0)
  b.labor!.unemployment = 0.25
  expect(recruitment(w, b)).toBe(0)
})

function peerCountries() {
  const { w, a, b } = fixture()
  a.unrest = 0
  a.labor!.unemployment = 0
  a.labor!.staffingGapRate = 0
  a.labor!.payroll = (a.labor!.contractedWorkers ?? a.labor!.employed) * 0.15
  a.labor!.incomeTax = a.labor!.payroll * 0.2
  a.basicCoverage = 1
  delete a.insurance
  Object.assign(b, structuredClone(a), { id: b.id, ownerId: b.ownerId })
  return { w, a, b }
}
it('attracts people across a border for higher disposable purchasing power even when local wage norms also rise', () => {
  const { w, a, b } = peerCountries()
  b.labor!.payroll *= 1.5
  b.labor!.incomeTax *= 1.5
  b.labor!.reference *= 1.5
  migrate(w)
  expect(a.demography!.groundMove?.cause).toBe('実質手取り賃金の差')
  expect(b.demography!.incoming).toBeGreaterThan(0)
})
it('does not reward a nominal wage premium erased by local prices', () => {
  const { w, a, b } = peerCountries()
  b.labor!.payroll *= 1.5
  b.labor!.incomeTax *= 1.5
  b.labor!.reference *= 1.5
  for (let i = 0; i < b.plant!.price.length; i++) b.plant!.price[i] *= 1.5
  migrate(w)
  expect(a.demography!.outgoing + b.demography!.outgoing).toBe(0)
})
it('allows an international move for better living conditions at identical wages', () => {
  const { w, a, b } = peerCountries()
  a.basicCoverage = 0.7
  migrate(w)
  expect(a.demography!.groundMove?.cause).toBe('生活水準の差')
  expect(b.demography!.incoming).toBeGreaterThan(0)
})

function competingHosts() {
  const { w, a, b } = fixture()
  for (let i = 0; i < 8; i++) {
    const host = structuredClone(b)
    host.id = 'b' + (100 + i)
    w.bases[host.id] = host
  }
  // The domestic town is ninth by score, but would win on border access.
  b.ownerId = a.ownerId
  b.unrest = 1
  return { w, a, b }
}

it('stops after eight reachable towns but does not charge closed borders against this limit', () => {
  const { w, a, b } = competingHosts()
  const closed = structuredClone(w)
  closed.relations[relationKey(a.ownerId, w.bases.b100.ownerId)] = -100
  migrate(w)
  expect(a.demography!.groundMove?.to).toBe('b100')
  migrate(closed)
  expect(closed.bases[a.id].demography!.groundMove?.to).toBe(b.id)
})

function shortage() {
  const { w, a, b } = fixture()
  a.basicCoverage = 0
  a.stock.water = 0
  // No open positions, but the host can provide safe accommodation.
  b.labor!.unemployment = 0.45
  b.labor!.staffingGapRate = 0
  b.basicCoverage = 1
  b.stock.water = b.reserves.water
  b.stock.food = b.reserves.food
  b.stock.energy = b.reserves.energy
  b.infrastructure!.coverage = b.housing!.condition = 1
  b.capacity = b.population + 16
  return { w, a, b }
}

it('moves residents to safe spare rooms without requiring vacancies or double-booking arriving passengers', () => {
  const { w, a, b } = shortage()
  const before = a.population + b.population
  w.ships.arriving = {
    travel: 'migration',
    passengers: 9,
    targetId: b.id,
    route: {},
  } as (typeof w.ships)[string]
  migrate(w)
  expect(a.demography!.groundMove).toMatchObject({
    cause: '生活物資不足による緊急移住',
    to: b.id,
    people: 7,
  })
  expect(a.population + b.population).toBe(before)
  expect(b.demography!.incoming).toBe(7)
})

it('checks emergency shelter beyond the ordinary search limit', () => {
  const { w, a, b } = shortage()
  for (let i = 0; i < 18; i++) {
    const host = structuredClone(b)
    host.id = 'extra' + i
    host.capacity = host.population + 2
    w.bases[host.id] = host
  }
  // Lower attractiveness but more shelter than any of the first 18 towns.
  b.unrest = 40
  migrate(w)
  expect(a.demography!.groundMove).toMatchObject({ to: b.id, people: 16 })
})

it('keeps a safe route open for small populations but respects hostile borders and insufficient supplies', () => {
  const { w, a, b } = shortage()
  a.population = 80
  w.relations[relationKey(a.ownerId, b.ownerId)] = -50
  migrate(w)
  expect(a.population).toBe(80)
  w.relations[relationKey(a.ownerId, b.ownerId)] = 70
  b.stock.water = 0
  migrate(w)
  expect(a.population).toBe(80)
  b.stock.water = b.reserves.water
  migrate(w)
  expect(a.population).toBe(79)
  expect(b.demography!.incoming).toBe(1)
})

it('does not treat just-in-time supplies as grounds for emergency relocation', () => {
  const { w, a, b } = shortage()
  a.basicCoverage = 1
  migrate(w)
  expect(b.demography!.incoming).toBe(0)
})

it('settles Zig migration in one ledger, preserving border rules, booked beds and transfer history', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const e = testEngine()
  onTestFinished(() => setEngine(undefined))
  for (const setup of [fixture, shortage, competingHosts]) {
    setEngine(undefined)
    const { w, a, b } = setup()
    if (setup === shortage)
      w.ships.arriving = {
        travel: 'migration',
        passengers: 9,
        targetId: b.id,
        route: {},
      } as (typeof w.ships)[string]
    const actual = structuredClone(w)
    const before = e.world!.counts[84]
    migrate(w)
    setEngine(e)
    migrate(actual)
    expect(e.world!.counts[84]).toBe(before + 1)
    for (const base of [a, b]) {
      const other = actual.bases[base.id]
      expect(other.population).toBe(base.population)
      expect(other.demography).toEqual(base.demography)
      expect(other.labor).toEqual(base.labor)
      expect(other.balance).toEqual(base.balance)
      expect(other.growth).toBe(base.growth)
      expect(other.academy).toEqual(base.academy)
      expect(other.households).toEqual(base.households)
    }
    expect(actual.chronicle).toEqual(w.chronicle)
    expect(actual.movementHistory).toEqual(w.movementHistory)
  }
})

it('moves ordered holdings and redistributes savings from unoccupied groups in the same migration pass', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { newHouseholds } = await import('./households')
  onTestFinished(() => setEngine(undefined))
  setEngine(undefined)
  const { w, a, b } = fixture()
  const src = (a.households ??= newHouseholds()).groups
  const dst = (b.households ??= newHouseholds()).groups
  src[0].fundUnits = { c: 7, a: 12, zero: 0 }
  src[0].savings = 150
  src[1].fundUnits = { b: 9, a: 5 }
  dst[0].population = 0
  dst[3].population = 0
  dst[0].fundUnits = { old: 0, c: 8 }
  dst[1].population = 40
  dst[2].population = 60
  const copy = structuredClone(w)
  migrate(w)
  expect(a.demography!.outgoing).toBeGreaterThan(0)
  expect(dst[0].fundUnits).toBeUndefined()
  expect(dst[1].fundUnits?.c).toBeGreaterThan(3.2)
  setEngine(testEngine())
  migrate(copy)
  for (const base of [a, b]) {
    expect(JSON.stringify(copy.bases[base.id].households)).toBe(
      JSON.stringify(base.households),
    )
  }
})
