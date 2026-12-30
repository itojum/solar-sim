import { residentLedger } from '../wasm/resident'
import { marketEngine, testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { initializeMethods } from './methods'
import { expect, it, vi } from 'vitest'
import * as finance from './productionFinance'
import * as production from './products'
import * as costing from './costing'
import { factoryFor } from './factories'
import { grade } from './quality'
import { cooperative, splitLot } from './plots'
import { initializePlant, productionMonth } from './accounts'
import { createWorld, resources, step } from './index'
import { productionAreas } from './baseIndex'
import { found } from './economy'
import { manufacture, products, retention } from './products'

function home() {
  const w = createWorld(51)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  initializePlant(w, b)
  const p = b.plant!
  return { w, b, f, p }
}

it('uses the current plant and equipment for costs and quality after switching sites', () => {
  const { b, f } = home()
  const other = structuredClone(b)
  other.id = 'second'
  initializeMethods(other, f)
  for (const gear of Object.values(other.equipment!)) gear.levels.automation = 2
  const update = costing.updateProductionCost
  const spy = vi
    .spyOn(costing, 'updateProductionCost')
    .mockImplementation((site, owner, i, line, inputs) => {
      const name = factoryFor(i)!
      expect(line?.shop).toBe(site.businesses?.[name])
      expect(line?.gear).toBe(site.equipment?.[name])
      const detail = costing.costBreakdown(site, owner, i, line)
      expect(detail).toEqual(costing.costBreakdown(site, owner, i))
      expect(inputs).toEqual({
        materials: detail.materials,
        energy: detail.energy,
        freight: detail.freight,
      })
      expect(grade(site, i, line)).toBe(grade(site, i))
      return update(site, owner, i, line, inputs)
    })
  try {
    for (const site of [b, other, b]) {
      spy.mockClear()
      manufacture(site, f, site.plant!, false)
      expect(spy).toHaveBeenCalled()
    }
  } finally {
    spy.mockRestore()
  }
})

it('keeps the 40 cargo types in dependency order with physical shipment properties', () => {
  expect(products).toHaveLength(40)
  expect(products.slice(0, 5).map((x) => x.name)).toEqual([
    '水',
    '金属',
    'エネルギー',
    '食料',
    '燃料',
  ])
  expect(new Set(products.map((x) => x.name)).size).toBe(40)
  for (let i = 0; i < 40; i++) {
    const x = products[i]
    expect(x.price * x.mass * x.volume).toBeGreaterThan(0)
    expect(x.storage.length).toBeGreaterThan(0)
    expect(x.recipe.length > 0).toBe(i >= 5)
    let cost = 0
    for (const [j, need] of x.recipe) {
      expect(j).toBeLessThan(i)
      expect(need).toBeGreaterThan(0)
      cost += products[j].price * need
    }
    expect(x.price).toBeGreaterThan(cost)
  }
  expect(retention(28, 360)).toBeLessThan(retention(28, 90))
  expect(retention(31, 90)).toBeCloseTo(retention(31, 30) ** 3)
  expect(retention(15, 300)).toBe(1)
  expect(products[39].hazard).toBe(true)
})

it('closes all production areas in a single Wasm call', () => {
  const w = createWorld(2026)
  const areas = productionAreas(w)
  const count = areas.length
  expect(count).toBeGreaterThan(1)
  const zig = testEngine()
  const fund = vi.spyOn(finance, 'productionFinance')
  const close = vi.spyOn(zig.production, 'run')
  const settle = vi.spyOn(production, 'finishProduction')
  setEngine(zig)
  try {
    productionMonth(w)
    expect(fund).toHaveBeenCalledTimes(1)
    expect(fund.mock.calls[0][2].map(b => b.id)).toEqual(areas.flat().map(b => b.id))
    expect(zig.world!.counts[245]).toBe(1)
    expect(zig.world!.counts[247]).toBeGreaterThan(0)
    expect(zig.world!.counts[248]).toBe(zig.world!.counts[247])
    expect(zig.world!.counts[252]).toBeGreaterThan(0)
    expect(close).toHaveBeenCalledTimes(1)
    expect(settle).toHaveBeenCalledTimes(count)
    expect(fund.mock.invocationCallOrder.at(-1)).toBeLessThan(
      close.mock.invocationCallOrder[0],
    )
    expect(close).toHaveBeenCalledBefore(settle)
    expect(zig.production.processed).toBe(count)
  } finally {
    setEngine(undefined)
    fund.mockRestore()
    close.mockRestore()
    settle.mockRestore()
  }
})

it('records each physical input once, keeps legacy balances and reconciles gross production with stock', () => {
  // A fresh plant, independent of the 24-period Earth opening rehearsal.
  const { w, f } = home()
  const b = found(w, f, 'city', 'earth', '試験都市', 1e6),
    p = b.plant!
  const before = { ...b.stock }
  const stocks = p.stock.slice()
  manufacture(b, f, p, true)
  expect(b.stock).toEqual(before)
  expect(p.stock).toEqual(stocks)
  p.used[0] = 8
  p.inputs[0] = 5
  p.made[0] = 14
  p.warrant = { owner: f.id, arms: 0, works: 1e12 }
  // Both engines receive the same upstream freight. The charge to a
  // downstream line must reflect the actual mix after production.
  p.embeddedFreight![2] = 0.01
  const [site, owner] = structuredClone([b, f] as const)
  const copy = site.plant!
  manufacture(b, f, p, false)
  const zig = testEngine()
  setEngine(zig)
  try {
    manufacture(site, owner, copy, false)
  } finally {
    setEngine(undefined)
  }
  expect(zig.production.runs).toBe(1)
  expect(copy).toEqual(p)
  const gross = (plant: typeof p) =>
    plant.made.reduce((sum, made, i) => sum + made * plant.price[i], 0)
  expect(gross(copy)).toBe(gross(p))
  expect(gross(copy)).toBeGreaterThan(0)
  expect(copy.productionFreight!.some((value, i) => i >= 5 && value > 0)).toBe(
    true,
  )
  const needed = products.map(() => 0)
  for (let i = 5; i < 40; i++) {
    for (const [j, need] of products[i].recipe) needed[j] += need * p.made[i]
    expect(p.stock[i]).toBeCloseTo(stocks[i] + p.made[i] - p.used[i], 5)
  }
  for (let i = 0; i < 40; i++) {
    if (i !== 20)
      expect(p.inputs[i]).toBeCloseTo(needed[i] + (i === 0 ? 5 : 0), 6)
    expect(p.stock[i]).toBeGreaterThanOrEqual(0)
    expect(p.used[i]).toBeGreaterThanOrEqual(p.inputs[i])
  }
  for (let i = 0; i < 5; i++) {
    const r = resources[i]
    expect(p.stock[i]).toEqual(b.stock[r])
    expect(p.stock[i]).toBeCloseTo(before[r] - needed[i], 5)
  }
  expect(p.made[0]).toBe(14)
  expect(p.used[0] - p.inputs[0]).toBeCloseTo(3, 9)
  expect(p.made[26]).toBeGreaterThan(0)
})

it('clears prior orders and inactive production lines when a market slot is reused', () => {
  const { b, f } = home()
  const engine = marketEngine()
  const run = (busy: boolean) => {
    const site = structuredClone(b)
    const owner = structuredClone(f)
    const p = site.plant!
    if (busy) {
      site.supplyOrders = Array(40).fill(2)
      p.inquiries = Array(40).fill(3)
      p.warrant = { owner: f.id, arms: 1000, works: 2000 }
    } else {
      site.supplyOrders = undefined
      p.inquiries = undefined
      p.warrant = undefined
      site.factories = []
      site.unmanned = true
      site.households = undefined
    }
    const expected = structuredClone(site)
    // An independent arena is the reference for the same month's inputs.
    try {
      setEngine(marketEngine())
      manufacture(expected, structuredClone(owner), expected.plant!, false)
      setEngine(engine)
      manufacture(site, owner, p, false)
    } finally {
      setEngine(undefined)
    }
    expect(p).toEqual(expected.plant)
    expect(site.stock).toEqual(expected.stock)
    expect(site.businesses).toEqual(expected.businesses)
  }
  run(true)
  run(false)
  run(true)
  expect(engine.production.runs).toBe(3)
})

it('halts processing without operating surplus and feeds shortages into local prices and household welfare', () => {
  const { b, f, p } = home()
  for (const r of resources) b.stock[r] = 0.32 * b.reserves[r]
  const before = { ...b.stock }
  // Opening prices reflect trade during calibration. Compare this exact
  // plant before and after the shock, not the catalogue reference price.
  const openingPrice = p.price[28]
  p.stock.fill(0, 5)
  manufacture(b, f, p, false)
  expect(b.stock).toEqual(before)
  expect(p.made.every((x) => x === 0)).toBe(true)
  expect(p.price[28]).toBeGreaterThan(openingPrice)
  expect(p.welfare).toBe(0)
})

it('varies domestic industrial clusters, specializes in local resources, and reproduces monthly accounts after save and reload', () => {
  const { w, b, f, p } = home()
  const titan = found(w, f, 'colony', 'titan', 'タイタン', 10000)
  const lunar = found(w, f, 'colony', 'moon', '月', 10000)
  for (const base of [titan, lunar]) {
    for (const r of resources) base.stock[r] = base.reserves[r]
    // Both have the plant; only Titan has the deposit.
    base.factories = ['炭化水素採取場']
    base.supplyOrders = Array(40).fill(0)
    base.supplyOrders[14] = 1
  }
  const copy = JSON.parse(JSON.stringify(w))
  for (let i = 0; i < 3; i++) {
    productionMonth(w)
    productionMonth(copy)
  }
  expect(copy.bases[b.id].plant).toEqual(p)
  // Compare what is in store: a plant that has filled its orders stops.
  expect(titan.plant!.stock[14]).toBeGreaterThan(lunar.plant!.stock[14] + 1)
  const prices = Object.values(w.bases)
    .filter((x) => x.kind === 'city')
    .map((x) => x.plant!.price[28])
  expect(new Set(prices).size).toBeGreaterThan(1)
})

it('quotes pilot inputs for missing local electronics without stacking export lots', () => {
  const { b, f, p } = home()
  b.kind = 'colony'
  b.status = 'stable'
  b.bodyId = 'moon'
  b.industry = 100
  b.labor = undefined
  b.stock.energy = 1e6
  b.factories = [factoryFor(25)!]
  b.businesses = {}
  b.equipment = {}
  f.tech.automation = 10
  p.stock.fill(0)
  p.price.fill(1)
  p.warrant = { owner: b.ownerId, arms: 0, works: 1e6 }
  function resin(price: number, stock = 0, volume = 0) {
    const site = structuredClone(b)
    const plant = site.plant!
    plant.price[24] = price
    plant.stock[24] = stock
    if (volume) plant.prospects = { 24: { price: 10000, volume } }
    manufacture(site, f, plant, false)
    if (price === 100 && !stock && !volume && !site.blockade)
      expect(plant.pilotOrder?.inputs.map(([i]) => i)).toEqual([21, 9, 18])
    return plant.forecast![18]
  }
  const local = resin(100)
  expect(local).toBeGreaterThan(0)
  expect(resin(1)).toBe(0)
  expect(resin(100, 1000)).toBe(0)
  expect(resin(100, 0, 0.01)).toBeCloseTo(local, 8)
  expect(resin(100, 0, 100)).toBe(resin(1, 0, 100))
  b.blockade = 'enemy'
  expect(resin(100)).toBe(0)
})

it('keeps resident monthly ledgers identical across closes and JSON restore', () => {
  const initial = JSON.stringify(createWorld(2026))
  const run = (resident?: ReturnType<typeof residentLedger>) => {
    let w = JSON.parse(initial)
    const out: string[] = []
    const zig = testEngine(resident)
    setEngine(zig)
    try {
      for (let i = 1; i <= 6; i++) {
        for (let day = 0; day < 30; day++) step(w)
        out.push(JSON.stringify(w))
        if (i === 3) w = JSON.parse(out[2])
      }
    } finally {
      setEngine(undefined)
    }
    expect(zig.production.runs).toBe(6)
    return out
  }
  const ref = run()
  const ledger = residentLedger()
  const actual = run(ledger)
  expect(ledger.stats.hits).toBeGreaterThan(0)
  for (let i = 0; i < ref.length; i++) {
    expect(actual[i] === ref[i], 'closing ' + (i + 1)).toBe(true)
  }
}, 120000)

it('releases resident views before slot swaps and memory growth', () => {
  const a = home()
  const b = structuredClone(a.b)
  const ledger = residentLedger()
  const { production: batch, memory } = testEngine(ledger)
  const sites = [[a.b], [b]]
  ledger.align(sites)
  batch.begin(2, 2)
  function bind() {
    for (const [i, group] of sites.entries())
      ledger.bind(i, group, group[0].plant!, batch.area(i))
  }
  bind()
  const first = batch.area(0).production
  a.p.stock[7] = 42
  expect(first.stock[7]).toBe(42)
  batch.area(1).production.stock[7] = 18
  expect(b.plant!.stock[7]).toBe(18)
  sites.reverse()
  ledger.align(sites)
  bind()
  expect(first.stock[7]).toBe(18)
  expect(a.p.stock[7]).toBe(42)
  const size = memory.buffer.byteLength
  batch.begin(100, 100)
  expect(memory.buffer.byteLength).toBeGreaterThan(size)
  expect(Array.isArray(a.p.stock)).toBe(true)
  expect(a.p.stock[7]).toBe(42)
  expect(b.plant!.stock[7]).toBe(18)
})

it('refreshes production snapshots when an equal-sized list is reordered and retooled', () => {
  const { b, f } = home()
  b.factories = ['製鋼所', 'ガラス工場']
  manufacture(b, f, b.plant!, false)
  b.factories.splice(0, 2, 'ガラス工場', '食品工場')
  initializeMethods(b, f)
  b.equipment!.ガラス工場.levels.automation = 5
  const fresh = structuredClone(b)
  const owner = structuredClone(f)
  manufacture(b, f, b.plant!, false)
  manufacture(fresh, owner, fresh.plant!, false)
  expect(b.plant).toEqual(fresh.plant)
  expect(b.businesses).toEqual(fresh.businesses)
})

it('preserves an earlier power-adjusted recipe after a production mode switch', () => {
  const { b } = home()
  const plot = cooperative(15)
  splitLot(plot, '', 'a', 2)
  b.plots = { 製鋼所: plot }
  const full = production.processRecipe(b, 15)
  plot.lots[1].method = '省電力'
  const first = production.processRecipe(b, 15)
  const quoted = structuredClone(first)
  expect(first).not.toEqual(full)
  expect(production.processRecipe(b, 15)).toBe(first)
  plot.lots[0].method = '省電力'
  expect(production.processRecipe(b, 15)).not.toEqual(first)
  expect(first).toEqual(quoted)
})
