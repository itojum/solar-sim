import { expect, it, vi } from 'vitest'
import { productionMonth } from './accounts'
import { invalidateBases, productionAreas } from './baseIndex'
import { resources } from './core'
import { coldWorld, createWorld, step } from './index'
import { factoryFor } from './factories'
import * as production from './products'
import * as households from './households'
import * as industry from './industrialPolicy'
import { openDistrict, distributeProduction } from './regionalProduction'
import { surfaceStores } from './region'

it('closes one factory and household book per market, with a separate station', () => {
  const w = createWorld(2026)
  const areas = productionAreas(w)
  expect(areas.filter((s) => s[0].kind === 'city')).toHaveLength(10)
  expect(areas.flat().filter((b) => b.kind === 'city')).toHaveLength(45)
  const manufacture = vi.spyOn(production, 'manufacture')
  const close = vi.spyOn(households, 'settleHouseholds')
  const review = vi.spyOn(industry, 'reviewFactories')
  try {
    productionMonth(w)
    expect(manufacture).toHaveBeenCalledTimes(areas.length)
    expect(close).toHaveBeenCalledTimes(areas.length)
    expect(review).toHaveBeenCalledTimes(areas.length)
    let lines = 0
    for (const sites of areas) {
      if (sites.length === 1) continue
      for (const b of sites) {
        const p = b.plant!
        expect(p.price.slice(5)).toEqual(sites[0].plant!.price.slice(5))
        for (let i = 5; i < 40; i++) {
          if (p.made[i] > 0) {
            expect(b.factories).toContain(factoryFor(i))
            lines++
          }
          expect(p.stock[i]).toBeGreaterThanOrEqual(0)
        }
      }
    }
    expect(lines).toBeGreaterThan(0)
  } finally {
    vi.restoreAllMocks()
  }
})

it('charges a processor for another city’s raw material without duplicating output or using emergency reserves', () => {
  const w = coldWorld(2026)
  const [store, works] = surfaceStores(w, 'f0', 'earth')
  const sites = [store, works]
  for (const b of sites) {
    b.plant!.made.fill(0)
    b.plant!.used.fill(0)
    b.plant!.inputs.fill(0)
    b.plant!.stock.fill(0)
    b.plant!.inputLots = [5, 1, 8, 6, 1, 9, 7, 1, 10]
    for (const r of resources) b.stock[r] = b.reserves[r] = 0
    b.reserves.water = 100
  }
  store.stock.water = store.plant!.stock[0] = 20
  works.stock.water = works.plant!.stock[0] = 100
  store.plant!.stock[7] = 75
  store.plant!.price[0] = 2
  works.plant!.price[0] = 4
  const d = openDistrict(sites)
  const p = d.market.plant!
  p.stock[7] -= 25
  p.used[7] = p.inputs[7] = 25
  p.stock[0] -= 5
  p.used[0] = p.inputs[0] = 5
  p.inputLots = [15, 7, 25, 15, 0, 5]
  p.stock[15] = p.made[15] = 10
  d.capacity[15] = 10
  d.output[1][15] = 1
  p.plan = p.made.slice()
  p.available = p.made.slice()
  p.forecast = p.made.slice()
  p.salePrice = p.price.slice()
  distributeProduction(d)
  expect(store.plant!.inputLots).toEqual([])
  expect(works.plant!.inputLots).toEqual([15, 7, 25, 15, 0, 5])
  expect(store.plant!.price[0]).toBe(2)
  expect(works.plant!.price[0]).toBe(4)
  expect(store.stock.water).toBe(20)
  expect(works.stock.water).toBe(95)
  expect(store.plant!.stock[7]).toBe(50)
  expect(works.plant!.stock[7]).toBe(0)
  expect(works.plant!.inputs[7]).toBe(25)
  expect(store.plant!.inputs[7]).toBe(0)
  expect(store.plant!.made[15]).toBe(0)
  expect(works.plant!.made[15]).toBe(10)
  expect(store.plant!.price).not.toBe(works.plant!.price)
  expect(store.plant!.stock).not.toBe(works.plant!.stock)
})

it('regroups owners, isolates blockades and reproduces a closing across a save', () => {
  const w = coldWorld(2026)
  const a = w.bases.b0,
    b = w.bases.b19
  const group = () => productionAreas(w).find((s) => s.includes(a))!
  const original = surfaceStores(w, a.ownerId, 'earth')
  const remaining = original.filter((site) => site !== b)
  const destination = surfaceStores(w, 'f1', 'earth')
  expect(group()).toEqual(original)
  b.blockade = 'war'
  expect(group()).toEqual(remaining)
  delete b.blockade
  b.ownerId = 'f1'
  invalidateBases(w)
  expect(group()).toEqual(remaining)
  expect(productionAreas(w).find((s) => s.includes(b))).toEqual(
    expect.arrayContaining([...destination, b]),
  )
  for (let i = 0; i < 29; i++) step(w)
  const copy = JSON.parse(JSON.stringify(w))
  for (let i = 0; i < 32; i++) {
    step(w)
    step(copy)
  }
  expect(JSON.parse(JSON.stringify(w))).toEqual(
    JSON.parse(JSON.stringify(copy)),
  )
})

it('reopens the same ledger and takes balances from the current lots', () => {
  const w = coldWorld(2026)
  const [a, b] = surfaceStores(w, 'f0', 'earth')
  const sites = [a, b]
  const d = openDistrict(sites, w)
  const p = d.market.plant!
  const prices = p.price
  const plan = p.plan
  const residentStock = a.plant!.stock[7]
  p.stock[7] = 0
  p.warrant = { owner: 'other', works: 44, arms: 12 }
  p.prospects = { 7: { volume: 1, price: 900000 } }
  p.quality = Array(40).fill(4)
  p.plan![7] = 90
  p.available![15] = 100
  p.inputLots!.push(16, 7, 32)
  d.rates[12] = 4
  d.output[0][11] = 1
  d.capacity[17] = 42
  d.market.supplyOrders![15] = 523
  d.market.merchants = -400
  expect(a.plant!.stock[7]).toBe(residentStock)
  b.plant!.stock[7] += 38
  a.merchants = 1200
  a.supplyOrders = Array(40).fill(0)
  b.supplyOrders = Array(40).fill(0)
  a.supplyOrders[15] = 10
  b.supplyOrders[15] = 3
  a.plant!.stock[15] = 25
  b.plant!.stock[15] = 0
  b.damage = 0.2
  a.plant!.consumerBase = 120
  const before = JSON.stringify(w)
  const next = openDistrict([a, b], w)
  expect(next).toBe(d)
  expect(next.market.plant).toBe(p)
  expect(next.market.plant!.price).toBe(prices)
  expect(next.market.plant!.plan).toBe(plan)
  expect(next.market.supplyOrders![15]).toBe(13)
  expect(next).toEqual(openDistrict(sites))
  expect(JSON.stringify(w)).toBe(before)
})

it('isolates ledgers by world, site order and regional membership', () => {
  const w = coldWorld(2026)
  const [a, b] = surfaceStores(w, 'f0', 'earth')
  const d = openDistrict([a, b], w)
  const copy = structuredClone(w)
  const separate = openDistrict([copy.bases[a.id], copy.bases[b.id]], copy)
  expect(separate.market).not.toBe(d.market)
  const changed = openDistrict([b, a], w)
  expect(changed).not.toBe(d)
  expect(changed.market.id).toBe(b.id)
  invalidateBases(w)
  expect(openDistrict([b, a], w)).not.toBe(changed)
})

it('agrees with a new ledger every month across a blockade and reopening', () => {
  const normal = coldWorld(2026)
  const fresh = structuredClone(normal)
  for (let month = 0; month < 5; month++) {
    for (const w of [normal, fresh]) {
      if (month === 2) w.bases.b19.blockade = 'war'
      if (month === 3) w.bases.b19.blockade = undefined
      if (w === fresh) invalidateBases(w)
      for (let day = 0; day < 30; day++) step(w)
    }
    expect(JSON.stringify(normal) === JSON.stringify(fresh)).toBe(true)
  }
})

it('uses local ore work for each mine and balances shared inputs', () => {
  const w = coldWorld(2026)
  const [a, b] = surfaceStores(w, 'f0', 'earth')
  a.plant!.digging = Array(15).fill(1)
  b.plant!.digging = Array(15).fill(2)
  const d = openDistrict([a, b])
  d.capacity[9] = 20
  d.output[0][9] = d.output[1][9] = 10
  production.normalizeOre(d, 9)
  expect(d.output[0][9]).toBeCloseTo(2 / 3)
  expect(d.output[1][9]).toBeCloseTo(1 / 3)
  expect(d.market.plant!.digging![9] * 15).toBeCloseTo(20)
  expect(a.plant!.digging[9]).toBe(1)
  expect(b.plant!.digging[9]).toBe(2)
})

it('月次の地域配分は各店の計量済み投入と未払・造船所の損耗を個別配分と同じ順で記帳する', async ({
  onTestFinished,
}) => {
  const { marketEngine, testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { prepareRegionalFirms } = await import('./regionalFirms')
  const w = coldWorld(2026)
  const [a, b] = surfaceStores(w, 'f0', 'earth')
  for (const site of [a, b]) {
    site.plant!.inputs.fill(0)
    site.plant!.inputLots = [15, 2, 90, 15, 7, 40]
  }
  a.plant!.inputs[0] = 3
  b.plant!.inputs[2] = 7
  a.dockParts = [7, 0, 0, 9]
  b.dockParts = [6, 2, 0, 1]
  a.plant!.rations = 5
  onTestFinished(() => setEngine(undefined))
  const run = (combined: boolean) => {
    const e = combined ? marketEngine() : testEngine(undefined, false)
    setEngine(e)
    const d = openDistrict(structuredClone([a, b]))
    const owner = structuredClone(w.factions[a.ownerId])
    const m = d.market, p = m.plant!
    prepareRegionalFirms(m, d.sites)
    production.regionalCapacity(d, owner)
    p.unpaid![31] = 11
    // The recycler charges the pooled plant before the regular auction.
    // This charge must reach the local oxygen supplier as its own posting.
    m.cycles = {
      oxygenUsed: 2,
      oxygenRecovery: 0.5,
      oxygenReserve: 0,
    } as NonNullable<typeof m.cycles>
    production.manufacture(m, owner, p, false, 0, d)
    expect(e.production.runs).toBe(1)
    expect(m.cycles.oxygenReturned).toBeGreaterThan(0)
    expect(!!d.allocation).toBe(combined)
    distributeProduction(d)
    expect(d.allocation).toBeUndefined()
    return d.sites.map(({ plant, stock, dockParts }) => ({ plant, stock, dockParts }))
  }
  const expected = run(false)
  const actual = run(true)
  expect(actual[0].plant!.inputLots!.slice(0, 3)).toEqual([1, 0, 3])
  expect(actual[1].plant!.inputLots!.slice(0, 3)).toEqual([1, 2, 7])
  expect(actual).toEqual(expected)
})

it('matches Wasm district distribution of physical lots, basic stores and pilot orders', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const w = coldWorld(2026)
  const d = openDistrict(surfaceStores(w, 'f0', 'earth'))
  const p = d.market.plant!
  p.stock[0] *= 0.1
  p.unpaid![31] = 123
  p.inputLots = [1, 2, 3, 15, 2, 7, 15, 7, 9]
  p.made[15] = p.stock[15] = 24
  p.plan = p.available = p.forecast = p.made.slice()
  p.salePrice = p.price.slice()
  d.capacity[15] = 1
  d.output[0][15] = 0.2
  d.output[1][15] = 0.8
  p.pilotOrder = { product: 18, margin: 12, inputs: [[7, 4]] }
  const reference = structuredClone(d)
  distributeProduction(reference)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  // Reusing scratch rows must never leak into a short unpaid demand row.
  e.world!.ledger(122, 560, (rows) => rows.fill(1))
  distributeProduction(d)
  expect(e.world!.counts[123]).toBe(1)
  expect(d.sites.map((b) => b.plant)).toEqual(
    reference.sites.map((b) => b.plant),
  )
  expect(d.sites.map((b) => b.stock)).toEqual(
    reference.sites.map((b) => b.stock),
  )
})

it('opens every connected district in one Wasm call and resets cached quantities', async ({
  onTestFinished,
}) => {
  const { openDistricts } = await import('./regionalProduction')
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const w = coldWorld(2026)
  const groups = productionAreas(w).filter((s) => s.length > 1)
  const [a, b] = groups[0]
  a.plant!.quality = Array(40).fill(1.25)
  a.plant!.warrant = { owner: a.ownerId, works: 22, arms: 5 }
  b.plant!.resinDays = 4
  b.plant!.inquiries = [1, 2, 3]
  b.plant!.netback = [7, 8, 9]
  const reference = groups.map((s) => openDistrict(s))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const first = openDistricts(groups, w)
  expect([...first.values()]).toEqual(reference)
  const second = openDistricts(groups, w)
  expect(second.get(groups[0])).toBe(first.get(groups[0]))
  expect([...second.values()]).toEqual(reference)
  expect(e.world!.counts[142]).toBe(2)
})

it('rebuilds only changed factory lists and overwrites empty regional lots', () => {
  const w = coldWorld(2026)
  const [a, b] = surfaceStores(w, 'f0', 'earth')
  const sites = [a, b]
  a.factories = ['製鋼所', 'ガラス工場']
  b.factories = ['ガラス工場']
  a.plant!.stock[15] = 0
  b.plant!.stock[15] = 4
  a.plant!.unitCost![15] = 7
  b.plant!.unitCost![15] = 9
  a.plant!.quality = Array(40).fill(2)
  b.plant!.quality = Array(40).fill(3)
  const d = openDistrict(sites, w)
  const p = d.market.plant!
  expect(p.unitCost![15]).toBe(9)
  expect(p.quality![15]).toBe(3)
  d.market.factories!.pop()
  expect(openDistrict(sites, w).market.factories).toEqual(a.factories)
  b.plant!.stock[15] = 0
  a.factories[0] = '樹脂工場'
  const again = openDistrict(sites, w)
  expect(again.market.factories).toEqual(['樹脂工場', 'ガラス工場'])
  expect(p.stock[15]).toBe(0)
  const share = b.population / (a.population + b.population)
  const weight = a.population / (a.population + b.population) + share
  expect(p.unitCost![15]).toBe(7 + (9 - 7) * (share / weight))
  expect(again).toEqual(openDistrict(sites))
})
