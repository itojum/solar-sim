import { methodTech } from './methods'
import { fundProcessing } from './recoveryCapital'
import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { surveyExports } from './exports'
import { factoryFor } from './factories'
import { developFactories } from './industrialPolicy'
import { shortage, surplus, type Port } from './portQuotes'
import type { Ship } from './types'

const glass = 17,
  silica = 8,
  name = factoryFor(glass)!
const initial = createWorld(2026)
for (let i = 0; i < 30; i++) step(initial)
function market() {
  const w = structuredClone(initial)
  const [buyer, source, rival] = Object.values(w.bases) as Port[]
  for (const b of Object.values(w.bases) as Port[]) {
    const p = b.plant
    p.stock[glass] = p.target[glass] * 2
    p.made[silica] = 0
    p.made[glass] = 0
    if (b !== buyer && b !== source && b !== rival) b.blockade = 'f0'
  }
  source.bodyId = 'mars'
  source.plant.made[silica] = 1e9
  source.plant.stock[silica] = 1e9
  source.supplyOrders = undefined
  buyer.plant.stock[glass] = 0
  buyer.plant.price[glass] = 100
  buyer.plant.target[glass] = 1e6
  return { w, buyer, source, rival }
}

it('splits the actual shortage between processors without duplicating orders or changing inventories', () => {
  const { w, buyer, source, rival } = market()
  rival.bodyId = 'moon'
  rival.plant.made[silica] = 1e9
  // Both processors have idle lines, independent of the opening market's
  // contracts. Their combined capacity must cover the shortage under test.
  rival.supplyOrders = undefined
  for (const b of [source, rival])
    (b.plant.available ??= Array(40).fill(0))[glass] = 1e6
  const gap = shortage(buyer, glass)
  const before = source.plant.stock.slice()
  surveyExports(w)
  const a = source.plant.inquiries![glass],
    b = rival.plant.inquiries![glass]
  expect(a).toBeGreaterThan(0)
  expect(b).toBeGreaterThan(0)
  expect(a + b).toBeCloseTo(gap)
  expect(source.plant.stock).toEqual(before)
  expect(source.plant.netback![glass]).toBeLessThan(100)
  w.ships.test = {
    targetId: buyer.id,
    parcels: [{ contract: { item: glass, quantity: gap } }],
  } as unknown as Ship
  surveyExports(w)
  expect(source.plant.inquiries![glass]).toBe(0)
  expect(rival.plant.inquiries![glass]).toBe(0)
})
it('needs local extraction, a destination on another body and a profitable delivered price', () => {
  const { w, buyer, source } = market()
  const order = () => {
    surveyExports(w)
    return source.plant.inquiries?.[glass] ?? 0
  }
  expect(order()).toBeGreaterThan(0)
  source.plant.made[silica] = 0
  expect(order()).toBe(0)
  source.plant.made[silica] = 1e9
  source.bodyId = buyer.bodyId
  expect(order()).toBe(0)
  source.bodyId = 'mars'
  buyer.plant.price[glass] = 0.1
  expect(order()).toBe(0)
})
it('lets export margins support entry without stocking goods for a factory that does not exist', () => {
  const { w, buyer, source } = market()
  const p = source.plant
  source.factories = ['ケイ石鉱山']
  source.factoryProjects = []
  delete source.businesses![name]
  // Isolate entry from unrelated projects for the district.
  // Exclude competing mining investments as well as unrelated factories.
  p.price.fill(0.01, 5)
  p.target[glass] = p.used[glass] = p.stock[glass] = 0
  p.forecast![glass] = 0
  buyer.plant.target[glass] = 1e10
  buyer.plant.price[glass] = 1000
  surveyExports(w)
  expect(p.prospects?.[glass]?.volume).toBeGreaterThan(0)
  expect(p.inquiries?.[glass] ?? 0).toBe(0)
  // Only glass has an export opportunity in this comparison.
  p.prospects = { [glass]: p.prospects![glass] }
  const control = structuredClone(w)
  const other = control.bases[source.id]
  delete other.plant!.prospects
  developFactories(control, other, control.factions[other.ownerId])
  expect(other.factoryProjects?.some((j) => j.name === name)).toBe(false)
  developFactories(w, source, w.factions[source.ownerId])
  expect(source.factoryProjects?.[0]?.name).toBe(name)
  expect(source.factories).not.toContain(name)
  buyer.blockade = 'f1'
  surveyExports(w)
  expect(p.prospects?.[glass]).toBeUndefined()
})

it('shares one shortage across at most 16 processors and rotates access', () => {
  const { w, buyer, source } = market()
  const suppliers = Array.from({ length: 40 }, (_, index) => {
    const b = structuredClone(source)
    b.id = 'b' + (100 + index)
    w.bases[b.id] = b
    return b
  })
  source.blockade = 'f1'
  const gap = shortage(buyer, glass)
  const seen = new Set<string>()
  for (let month = 0; month < 32; month++) {
    surveyExports(w)
    const selected = suppliers.filter((b) => b.plant.inquiries?.[glass])
    expect(selected).toHaveLength(16)
    const total = selected.reduce(
      (sum, b) => sum + b.plant.inquiries![glass],
      0,
    )
    expect(total).toBeCloseTo(gap)
    for (const b of selected) seen.add(b.id)
    w.day += 30
  }
  expect(seen.size).toBe(suppliers.length)
})

it('can export solar panels from a site making glass, without credit for imported glass alone', () => {
  const { w, buyer, source } = market()
  const i = 23
  methodTech(source, factoryFor(i)!, w.factions[source.ownerId]).energy = 3
  const p = source.plant
  source.factories!.push(factoryFor(i)!)
  source.supplyOrders = undefined
  buyer.plant.target[i] = 1000
  buyer.plant.stock[i] = 0
  buyer.plant.price[i] = 10000
  p.stock[17] = 1000
  p.made[17] = p.made[21] = p.made[16] = 0
  surveyExports(w)
  expect(p.inquiries?.[i] ?? 0).toBe(0)
  p.made[17] = 1000
  // Another product's bids and orders must not carry into this one.
  const withoutGlassOrder = structuredClone(w)
  withoutGlassOrder.bases[buyer.id].plant!.target[glass] = 0
  surveyExports(w)
  surveyExports(withoutGlassOrder)
  const control = withoutGlassOrder.bases[source.id].plant!
  expect(p.inquiries![i]).toBeGreaterThan(0)
  expect(p.inquiries![i]).toBe(control.inquiries![i])
  expect(p.netback![i]).toBe(control.netback![i])
})

it('funds a viable local batch from supplier surplus and records an equal claim', () => {
  const { source } = market()
  const p = source.plant
  p.price.fill(1)
  p.inquiries = Array(40).fill(0)
  p.netback = Array(40).fill(0)
  p.inquiries![glass] = 100
  p.productionCost![glass] = 2
  p.netback![glass] = 1
  source.stock.energy = source.reserves.energy = 10000
  const active = {
    state: '稼働' as const,
    rate: 1,
    capacity: 20,
    profit: 1,
    reserves: 109,
    losses: 0,
    reason: '',
  }
  source.businesses = {
    ケイ石鉱山: { ...active },
    [name]: { ...active, reserves: 0 },
  }
  const seller = source.businesses['ケイ石鉱山'],
    buyer = source.businesses[name]
  fundProcessing(source)
  expect(buyer.reserves).toBe(0)
  p.netback![glass] = 5
  seller.arrears = 1
  fundProcessing(source)
  expect(buyer.reserves).toBe(0)
  seller.arrears = 0
  p.stock[silica] = 0
  fundProcessing(source)
  expect(buyer.reserves).toBe(0)
  p.stock[silica] = 100
  fundProcessing(source)
  expect(buyer.reserves).toBeCloseTo(2)
  expect(buyer.raised).toBeCloseTo(2)
  expect(seller.reserves).toBeCloseTo(107)
  expect(buyer.recoveryShares).toEqual([
    { site: source.id, owner: 'ケイ石鉱山', amount: 2 },
  ])
})

it.each([25, 26])('trades one period of capital good %i, net of cargo and local use', (i) => {
  const { source, buyer } = market()
  const p = source.plant
  p.target[i] = buyer.plant.target[i] = 400
  p.stock[i] = 200
  p.made[i] = p.used[i] = 0
  if (p.inquiries) p.inquiries[i] = 0
  if (buyer.plant.inquiries) buyer.plant.inquiries[i] = 0
  buyer.plant.stock[i] = 0
  expect(shortage(buyer, i, 30)).toBe(70)
  expect(shortage(buyer, i, 100)).toBe(0)
  expect(surplus(source, i)).toBe(100)
  p.used[i] = 175
  expect(surplus(source, i)).toBe(25)
  p.stock[i] = 500
  expect(surplus(source, i)).toBe(100)
})

it('accepts a working machinery line supplied by imported parts without creating stock', () => {
  const { w, source, buyer, rival } = market()
  rival.blockade = 'f0'
  const p = source.plant
  const item = 25
  source.factories = [factoryFor(item)!]
  methodTech(source, factoryFor(item)!, w.factions[source.ownerId]).automation = 5
  p.made.fill(0)
  p.stock[item] = 0
  buyer.plant.target[item] = 10000
  buyer.plant.stock[item] = 0
  buyer.plant.price[item] = 10000
  p.available![item] = 20
  surveyExports(w)
  expect(p.inquiries?.[item]).toBeCloseTo(20)
  expect(p.stock[item]).toBe(0)
  p.available![item] = 0
  surveyExports(w)
  expect(p.inquiries?.[item] ?? 0).toBe(0)
})

it('surveys factories and mines once per ledger, including the active manifest', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, buyer, source, rival } = market()
  rival.bodyId = 'moon'
  rival.plant.made[silica] = 1e9
  buyer.plant.price[silica] = 100
  buyer.plant.stock[silica] = 0
  buyer.plant.target[silica] = 1000
  source.plant.productionCost![silica] = 1
  w.ships.test = {
    targetId: buyer.id,
    originId: source.id,
    parcels: [{ contract: { item: glass, quantity: 17, goodsCr: 23 } }],
  } as unknown as Ship
  const expected = structuredClone(w)
  surveyExports(expected)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  surveyExports(w)
  for (const rule of [80, 81, 83]) expect(e.world!.counts[rule]).toBe(1)
  expect(source.plant.afloat![glass]).toBeGreaterThanOrEqual(23)
  for (const port of [source, rival, buyer])
    expect(port.plant).toEqual(expected.bases[port.id].plant)
})

it('uses the cargo advance before requesting supplier capital in one production ledger', async () => {
  const { testEngine } = await import('../test/wasm')
  const { openBank, withLoanIndex, fundUntilPayment } = await import('./credit')
  const { productionFinance } = await import('./productionFinance')
  const { w, source } = market()
  const f = w.factions[source.ownerId]
  f.bank = openBank()
  f.bank.cash = f.bank.equity = 1e6
  const p = source.plant
  const row = () => Array<number>(40).fill(0)
  p.price.fill(1)
  p.inquiries = row()
  p.netback = row()
  p.inquiries[glass] = 100
  p.productionCost![glass] = 2
  p.netback[glass] = 5
  source.stock.energy = source.reserves.energy = 10000
  const active = {
    state: '稼働' as const, rate: 1, capacity: 20, profit: 1,
    reserves: 109, losses: 0, reason: '',
  }
  source.businesses = {
    ケイ石鉱山: { ...active },
    [name]: { ...active, reserves: 0, payroll: 100 },
  }
  const aboard = row()
  aboard[glass] = 100
  source.enterpriseStock = {
    quantity: row(), value: row(), shipped: row(), aboard, transit: aboard.slice(),
  }
  w.ships = {
    cargo: {
      originId: source.id,
      route: { arrive: w.day + 90 },
      contract: { item: glass, goodsCr: 1000, seller: f.id },
    } as Ship,
  }
  w.lines = {}
  const expected = structuredClone(w)
  const copy = expected.bases[source.id]
  const owner = expected.factions[source.ownerId]
  const withoutLoan = structuredClone(copy)
  fundProcessing(withoutLoan)
  expect(withoutLoan.businesses![name].raised).toBeGreaterThan(0)
  withLoanIndex(() => fundUntilPayment(copy, owner), expected)
  fundProcessing(copy)
  expect(copy.businesses![name].advanced).toBeGreaterThan(0)
  expect(copy.businesses![name].raised).toBeUndefined()
  const live = testEngine().world!
  withLoanIndex(() => productionFinance(live, w, [source]), w)
  expect(live.counts[245]).toBe(1)
  expect(source.businesses).toEqual(copy.businesses)
  expect(f.bank).toEqual(owner.bank)
})
