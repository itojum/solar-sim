import { afterEach, expect, it, vi } from 'vitest'
import { roll } from '../sim/core'
import { testEngine } from '../test/wasm'
import { setEngine } from './engine'
import { plan, isRouteSafe, closestSolarAU, solveRoute } from '../orbit'
import { nationStats } from '../worker/nationStats'

afterEach(() => setEngine(undefined))

it('matches the unsigned stream across wrap, memory growth and a cold restore', () => {
  const a = { day: 9496.5, rngState: 0xffffffff }
  const b = { ...a }
  const expected = Array.from({ length: 600 }, () => roll(a))
  const engine = testEngine()
  setEngine(engine)
  for (let i = 0; i < expected.length; i++) {
    if (i === 10) engine.memory.grow(1)
    if (i === 265) setEngine(testEngine())
    expect(roll(b)).toBe(expected[i])
  }
  expect(b.rngState).toBe(a.rngState)
})
it('initializes a randomized world and compares the first national totals without a tape', async () => {
  const sim = await vi.importActual<typeof import('../sim')>('../sim')
  const baseline = sim.createWorld(2026, true)
  const expected = nationStats(baseline)
  const engine = testEngine()
  setEngine(engine)
  const actual = sim.createWorld(2026, true)
  expect(actual.rngState).toBe(baseline.rngState)
  expect(Object.keys(actual.bases)).toEqual(Object.keys(baseline.bases))
  expect(nationStats(actual)).toEqual(expected)
  expect(engine.world!.counts[0]).toBeGreaterThan(0)
  expect(engine.world!.counts[20]).toBe(1)
}, 30000)
it('uses the live trajectory, keeps returned vectors private and rejects impossible journeys', () => {
  const a = plan('earth', 'mars', 9720.5, 75)!
  setEngine(testEngine())
  const b = plan('earth', 'mars', 9720.5, 75)!
  expect(b.depart).toBe(a.depart)
  expect(b.arrive).toBe(a.arrive)
  expect(b.dv).toBeCloseTo(a.dv, 7)
  expect(isRouteSafe(b)).toBe(true)
  b.v1.fill(0)
  expect(isRouteSafe(plan('earth', 'mars', 9720.5, 75)!)).toBe(true)
  expect(plan('earth', 'mars', 9720.5, 0.0001)).toBeNull()
})

it('agrees on a thermal detour and keeps Mercury reachable in both directions', () => {
  // The former 62-day Venus transfer passed at 0.154 AU.
  expect(solveRoute('earth', 'venus', 20000, 62)).toBeNull()
  const pairs = [['earth', 'venus'], ['earth', 'mercury'], ['mercury', 'earth']]
  const expected = pairs.map(([from, to]) => plan(from, to, 20000, 75)!)
  setEngine(testEngine())
  for (const [i, [from, to]] of pairs.entries()) {
    const path = plan(from, to, 20000, 75)!
    expect(path.depart).toBe(expected[i].depart)
    expect(path.arrive).toBe(expected[i].arrive)
    expect(path.dv).toBeCloseTo(expected[i].dv, 7)
    expect(closestSolarAU(path)).toBeGreaterThan(0.3)
    expect(isRouteSafe(path)).toBe(true)
  }
})

it('integrates and checks a tug flight in Zig and restores its knots in TS', async () => {
  const { liveCruise, solveCruise, verifyCruise } =
    await import('../orbit/lowThrust')
  const reference = solveCruise('earth', 'mars', 9720.5, 401, 3)!
  const e = testEngine()
  setEngine(e)
  const actual = liveCruise('earth', 'mars', 9720.5, 3, 401)!
  const mercury = solveCruise('venus', 'mercury', 20000, 190, 5)!
  const tug = liveCruise('venus', 'mercury', 20000, 5, 190)!
  expect(closestSolarAU(tug)).toBeGreaterThan(0.3)
  expect(closestSolarAU(tug)).toBeCloseTo(closestSolarAU(mercury), 8)
  expect(actual.dv).toBeCloseTo(reference.dv, 8)
  expect(actual.cruise!.samples.length).toBe(reference.cruise!.samples.length)
  expect(liveCruise('earth', 'mars', 9720.5, 3, 12)).toBeNull()
  expect(verifyCruise(actual)).toBe(true)
  const stored = JSON.parse(JSON.stringify(actual))
  actual.cruise!.samples[1].p[0] += 0.0001
  expect(verifyCruise(actual)).toBe(false)
  setEngine(undefined)
  expect(verifyCruise(stored)).toBe(true)
  stored.cruise.peakPower *= 0.9
  expect(verifyCruise(stored)).toBe(false)
})

it('quotes all stores in one opening and invalidates a changed lot before rebooking', async () => {
  const { coldWorld } = await import('../sim')
  const { OrderBook } = await import('../sim/orderBook')
  const { open, shortage, surplus, bidPrice, askPrice } =
    await import('../sim/portQuotes')
  const w = coldWorld(2026)
  const ports = Object.values(w.bases).filter(open)
  expect(ports.length).toBeGreaterThan(7)
  const e = testEngine()
  setEngine(e)
  const book = OrderBook.begin(w)
  book.prepare(ports)
  function check(b: (typeof ports)[number], i: number) {
    const row = book.at(b)
    expect([row.wanted(i, 13), row.spare(i), row.bid(i), row.ask(i)]).toEqual([
      shortage(b, i, 13),
      surplus(b, i),
      bidPrice(b, i),
      askPrice(b, i),
    ])
  }
  for (const b of ports) for (let i = 0; i < 40; i++) check(b, i)
  expect(e.world!.counts[21]).toBe(1)
  const b = ports[0]
  b.plant.stock[28] *= 0.5
  b.stock.water = 0
  b.plant.unitCost![28] = 1e8
  check(b, 28)
  check(b, 0)
  expect(e.world!.counts[21]).toBe(3)
})

it('rechecks shared liquidity after a different borrower draws and rolls back a rejected second leg', async () => {
  const { openBank, financePurchase, purchaseRoom } =
    await import('../sim/credit')
  const { coldWorld } = await import('../sim')
  const w = coldWorld(2026)
  const a = w.bases.b0,
    b = w.bases.b19
  const f = w.factions[a.ownerId]
  f.budget = undefined
  const bank = (f.bank = openBank())
  bank.equity = 4000
  bank.cash = 1000
  const e = testEngine()
  setEngine(e)
  expect(purchaseRoom(f, a)).toBe(1000)
  expect(purchaseRoom(f, a)).toBe(1000)
  expect(e.world!.counts[220]).toBe(1)
  const prior = structuredClone(bank)
  expect(financePurchase(f, b, 700, undefined, () => false)).toBe(false)
  expect(bank).toEqual(prior)
  expect(financePurchase(f, b, 700)).toBe(true)
  expect(purchaseRoom(f, a)).toBe(300)
  expect(e.world!.counts[10]).toBe(0)
  expect(e.world!.counts[221]).toBe(2)
  bank.stress = 0.5
  expect(purchaseRoom(f, a)).toBe(150)
})

it('advances a siege from a common save, including capture, peace and the next draw', async () => {
  const { coldWorld } = await import('../sim')
  const { found } = await import('../sim/economy')
  const { declareWar, conflicts } = await import('../sim/politics')
  const { arrivals } = await import('../sim/logistics')
  const w = coldWorld(2026)
  const target = found(w, w.factions.f1, 'colony', 'moon', '月面港', 20000)
  declareWar(w, w.factions.f0, [w.bases.b0], target, '航路の支配権')
  const ship = w.ships[w.wars[0].shipId]
  w.day = ship.route!.arrive
  arrivals(w)
  ship.strength = 10000
  function settle() {
    const world = structuredClone(w)
    for (let i = 0; i < 12 && world.wars.length; i++) {
      world.day += 30
      conflicts(world)
    }
    const b = world.bases[target.id]
    return {
      owner: b.ownerId,
      damage: b.damage,
      unrest: b.unrest,
      events: world.chronicle,
      next: roll(world),
    }
  }
  const expected = settle()
  const e = testEngine()
  setEngine(e)
  expect(settle()).toEqual(expected)
  expect(expected.owner).toBe('f0')
  expect(e.world!.counts[111]).toBeGreaterThan(0)
})

it('runs daily weather, utilities, warehouses and population across 256-site blocks', async () => {
  const { coldWorld } = await import('../sim')
  const { economy } = await import('../sim/economy')
  const { dailyBatch } = await import('./utilities')
  const { moons } = await import('../data/moons')
  const w = coldWorld(2026)
  const ids = [
    'earth',
    'mars',
    'moon',
    'mercury',
    'venus',
    'pluto',
    ...Object.keys(moons),
  ]
  const sites = Array.from({ length: 257 }, (_, i) => {
    const b = structuredClone(w.bases.b0)
    b.climateSeed = (1234567 * (1 + i)) >>> 0
    if (i < ids.length) {
      b.bodyId = ids[i]
      if (i) b.kind = 'colony'
    }
    if (i % 7 === 0) b.stock.water = 0
    if (i % 5 === 0) b.stock.food = 0
    if (i % 3 === 0) b.stock.energy = 0
    if (i % 13 === 0) b.unmanned = true
    if (i % 17 === 0) b.status = 'abandoned'
    if (i === 2) b.grid = undefined
    return b
  })
  const reference = structuredClone(sites)
  const e = testEngine()
  const batch = dailyBatch(e.world)!
  for (let t = 1; t <= 8; t++) {
    const day = w.day + t
    if (t === 3) e.memory.grow(1)
    for (const b of reference) economy(b, day)
    for (const [i, b] of sites.entries()) {
      batch.prepare(sites, i, day)
      batch.apply(b, day)
    }
    for (const [i, b] of sites.entries()) {
      const old = reference[i]
      expect(b.climateSeed).toBe(old.climateSeed)
      expect(b.weather.name).toBe(old.weather.name)
      for (const x of [
        'production',
        'population',
        'energyDelta',
        'foodDelta',
        'damage',
      ] as const)
        expect(b[x], i + ' ' + x).toBeCloseTo(old[x], 4)
      for (const x of ['water', 'metal', 'energy', 'food', 'fuel'] as const)
        expect(b.stock[x], i + ' ' + x).toBeCloseTo(old.stock[x], 4)
      expect(b.operationBatch?.until).toBe(old.operationBatch?.until)
    }
  }
  expect(batch.blocks).toBe(16)
}, 30000)

it('keeps a full opening period inside Wasm until the next delivery', async () => {
  const { coldWorld } = await import('../sim')
  const { dailyBatch } = await import('./utilities')
  const w = coldWorld(2026)
  const a = Object.values(w.bases).slice(0, 32),
    b = structuredClone(a)
  const batch = dailyBatch(testEngine().world)!
  batch.rehearse(a, w.day + 1, 30)
  expect(batch.blocks).toBe(1)
  const split = dailyBatch(testEngine().world)!
  for (let i = 1; i <= 30; i++) split.rehearse(b, w.day + i, 1)
  for (let i = 0; i < a.length; i++) expect(a[i]).toEqual(b[i])
})

it('matches research teams over the input limit and selection in Zig', async () => {
  const { coldWorld } = await import('../sim')
  const { researchCapacity, selectProject } = await import('../sim/technology')
  const w = coldWorld(2026)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  const homes = Array.from({ length: 700 }, () => b)
  const project = selectProject(w, f, [b])
  const expected = researchCapacity(f, homes)
  const rate = f.knowledge!.rate
  const e = testEngine()
  setEngine(e)
  expect(selectProject(w, f, [b])).toBe(project)
  const actual = researchCapacity(f, homes)
  expect(actual.head).toBeGreaterThan(0)
  expect(actual.effective).toBe(expected.effective)
  expect(actual.potential).toBeCloseTo(expected.potential, 12)
  expect(f.knowledge!.rate).toBeCloseTo(rate, 12)
  expect(e.world!.counts[27]).toBe(2)
  expect(e.world!.counts[28]).toBe(1)
})

it('retains a shared-bank draw while the second borrower overwrites the rule buffer', async () => {
  const { openBank, financePurchase } = await import('../sim/credit')
  const { coldWorld } = await import('../sim')
  const w = coldWorld(2026),
    a = w.bases.b0,
    b = w.bases.b19,
    f = w.factions[a.ownerId]
  f.budget = undefined
  const bank = (f.bank = openBank())
  bank.equity = 4000
  bank.cash = 1000
  const e = testEngine()
  setEngine(e)
  expect(financePurchase(f, a, 150)).toBe(true)
  expect(
    financePurchase(f, a, 100, w.day + 30, () => financePurchase(f, b, 250)),
  ).toBe(true)
  expect(financePurchase(f, a, 50, w.day + 30)).toBe(true)
  expect(bank.cash).toBe(450)
  expect(bank.loans).toBe(550)
  expect(bank.book[0]).toMatchObject({
    balance: 300,
    principal: 300,
    merchant: 150,
    imports: [{ amount: 150, due: w.day + 30 }],
  })
  expect(e.world!.counts[221]).toBe(4)
})

it('reviews deployed and waiting fleets together without consuming siege draws', async () => {
  const { coldWorld } = await import('../sim')
  const { found } = await import('../sim/economy')
  const { declareWar, conflicts } = await import('../sim/politics')
  const w = coldWorld(2026)
  const target = found(w, w.factions.f1, 'colony', 'moon', '月面港', 20000)
  declareWar(w, w.factions.f0, [w.bases.b0], target, '航路の支配権')
  const first = w.wars[0], ship = w.ships[first.shipId]
  const second = structuredClone(ship)
  second.id = 'waiting'
  second.route!.depart = ship.route!.depart + 30
  w.ships[second.id] = second
  w.wars.push({ ...first, shipId: second.id })
  w.day = ship.route!.depart
  const expected = structuredClone(w)
  conflicts(expected)
  const e = testEngine()
  setEngine(e)
  conflicts(w)
  expect(e.world!.counts[111]).toBe(1)
  expect(w.wars).toEqual(expected.wars)
  expect(w.rngState).toBe(expected.rngState)
  expect(w.wars[0].supply).toBeLessThan(w.wars[1].supply)
})
