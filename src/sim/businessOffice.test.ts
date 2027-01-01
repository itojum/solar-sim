import { expect, it } from 'vitest'
import {
  clearOffices,
  deductOfficeInputs,
  officeWork,
  openOfficeBook,
  orderOfficeWork,
  remoteRate,
} from './businessOffice'
import { createWorld, relationKey, step } from './index'
import { settleInvoices } from './invoices'
import { supplies } from './services'
import type { Base } from './types'

function office(b: Base, workers: number) {
  b.businessOffice = undefined
  b.stock.energy = 100
  b.dividends = 0
  b.damage = 0
  b.businesses!.オフィス = {
    state: '稼働',
    workers,
    rate: 1,
    losses: 0,
    profit: 0,
    wage: 1,
    payroll: workers,
    reason: '',
    reserves: 0,
  }
  const network = b.serviceMarket!.情報通信
  network.served = network.need = 1
}

it('uses only the paid part of overhead after goods and wages and settles unfilled work once', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  office(b, 0)
  expect(settleInvoices(b, 50, 110, 0, 30, 20)).toBe(0)
  expect(b.dividends).toBe(10)
  expect(settleInvoices(b, 50, 88, 0, 30, 20)).toBe(0)
  expect(settleInvoices(b, 50, 75, 0, 30, 20)).toBe(5)
  clearOffices(w, [b], supplies)
  expect(b.businessOffice).toMatchObject({ demand: 28, sales: 0, purchases: 0 })
  expect(b.dividends).toBe(38)
  clearOffices(w, [b], supplies)
  expect(b.dividends).toBe(38)
  expect(officeWork(b, 1, 40).demand).toBe(28)
})

it('keeps the bill at the originating plants and posts matched domestic and foreign sales exactly once', () => {
  const w = createWorld(0)
  const a = w.bases.b0,
    b = w.bases.b1
  office(a, 100)
  office(b, 0)
  w.relations[relationKey(a.ownerId, b.ownerId)] = 90
  settleInvoices(a, 0, 80, 0, 0, 80, [
    { site: a, shop: a.businesses!.製鋼所, weight: 0.25 },
    { site: b, shop: b.businesses!.製鋼所, weight: 0.75 },
  ])
  b.serviceMarket!.情報通信.served = 0.5
  b.businessOffice!.requests = { 製鋼所: 60 }
  b.businesses!.製鋼所 = { ...a.businesses!.製鋼所, valueAdded: 100 }
  const householdBill = b.serviceSales
  clearOffices(w, [a, b], supplies)
  const source = a.businessOffice!,
    buyer = b.businessOffice!
  expect(source).toMatchObject({
    sales: 50,
    purchases: 20,
    exports: 30,
    remoteSales: 30,
  })
  expect(buyer).toMatchObject({
    sales: 0,
    purchases: 30,
    imports: 30,
    remotePurchases: 30,
  })
  expect(source.outputVolume).toBeCloseTo(
    source.inputVolume + buyer.inputVolume,
  )
  expect(a.businesses!.オフィス.revenue).toBe(50)
  expect(b.dividends).toBe(30)
  deductOfficeInputs(b)
  expect(b.businesses!.製鋼所.valueAdded).toBe(70)
  expect(b.serviceSales).toBe(householdBill)
})

it('blocks remote work under embargo, outage or blockade and loses capacity to interplanetary latency', () => {
  const w = createWorld(2026)
  const a = w.bases.b0,
    b = w.bases.b1
  office(a, 10)
  office(b, 0)
  b.bodyId = 'mars'
  const key = relationKey(a.ownerId, b.ownerId)
  function sales() {
    orderOfficeWork(a, 0)
    orderOfficeWork(b, 1000)
    clearOffices(w, [a, b], supplies)
    return a.businessOffice!.sales
  }
  w.relations[key] = -100
  expect(sales()).toBe(0)
  w.relations[key] = 80
  b.blockade = 'f1'
  expect(sales()).toBe(0)
  delete b.blockade
  b.stock.energy = 0
  expect(sales()).toBe(0)
  b.stock.energy = 1
  const delivered = sales()
  expect(delivered).toBeGreaterThan(0)
  expect(delivered).toBeCloseTo(
    a.businessOffice!.capacity * remoteRate(a, b, w.day),
  )
  b.bodyId = 'earth'
  expect(sales()).toBeGreaterThan(delivered)
  openOfficeBook(a)
  clearOffices(w, [a], supplies)
  expect(a.businessOffice!.sales).toBe(0)
})

it('employs office workers in the factory economy and balances the world accounts', () => {
  const w = createWorld(0)
  for (let i = 0; i < 90; i++) step(w)
  const bases = Object.values(w.bases)
  const total = (key: 'sales' | 'purchases' | 'outputVolume' | 'inputVolume') =>
    bases.reduce((n, b) => n + (b.businessOffice?.[key] ?? 0), 0)
  expect(total('sales')).toBeGreaterThan(0)
  expect(total('sales')).toBeCloseTo(total('purchases'), 6)
  expect(total('outputVolume')).toBeCloseTo(total('inputVolume'), 6)
  expect(bases.some((b) => (b.businesses?.オフィス?.workers ?? 0) > 0)).toBe(
    true,
  )
})

it('matches Wasm office allocation and cash closing across the client ticket pass', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const w = createWorld(2026)
  const a = w.bases.b0,
    b = w.bases.b1,
    c = w.bases.b2
  office(a, 100)
  office(b, 0)
  office(c, 8)
  b.bodyId = 'mars'
  w.relations[relationKey(a.ownerId, b.ownerId)] = 80
  const host = a.businesses!.オフィス
  host.reserves = 2000
  host.trainedLimit = 70
  host.outside = { f1: 500 }
  a.damage = 0.07
  orderOfficeWork(a, 10)
  orderOfficeWork(b, 60, '製鋼所')
  b.serviceMarket!.情報通信.served = 0.75
  b.businessOffice!.extra = 6
  c.businesses!.オフィス.losses = 2
  c.stock.energy = 0
  orderOfficeWork(c, 16)
  function close(sites: Base[]) {
    let passes = 0
    clearOffices(w, sites, supplies, () => {
      passes++
      expect(sites[1].businessOffice!.imports).toBeGreaterThan(0)
      for (const site of sites) {
        const o = site.businessOffice!,
          x = site.businesses!.オフィス
        x.clientCost = o.sales * 0.4 + 1
        x.reserves += 2
      }
    })
    expect(passes).toBe(1)
    return sites
  }
  const sites = [a, b, c]
  const expected = close(structuredClone(sites))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(close(sites)).toEqual(expected)
  expect(c.businesses!.オフィス.state).toBe('減産')
  expect(e.world!.counts[175]).toBe(1)
  expect(e.world!.counts[176]).toBe(1)
})

it('preserves unstaffed and embargoed Wasm orders and invokes the ticket pass once even on an empty month', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const w = createWorld(2026),
    a = w.bases.b0,
    b = w.bases.b1
  office(a, 30)
  office(b, 0)
  b.businesses!.オフィス.state = '閉鎖'
  w.relations[relationKey(a.ownerId, b.ownerId)] = -100
  orderOfficeWork(a, 0)
  orderOfficeWork(b, 42)
  const expected = structuredClone([a, b])
  clearOffices(w, expected, supplies)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  clearOffices(w, [a, b], supplies)
  expect([a, b]).toEqual(expected)
  let calls = 0
  clearOffices(w, [a, b], supplies, () => {
    calls++
  })
  expect(calls).toBe(1)
  expect(e.world!.counts[175]).toBe(1)
  expect(e.world!.counts[176]).toBe(1)
})

it('keeps restricted providers for later buyers while consuming other offices in order', () => {
  const w = createWorld(2026)
  const { b0: first, b1: second, b2: third, b3: buyer, b4: next } = w.bases
  for (const b of [first, second, third]) {
    office(b, 10)
    orderOfficeWork(b, 0)
    w.relations[relationKey(b.ownerId, buyer.ownerId)] = 90
    w.relations[relationKey(b.ownerId, next.ownerId)] = 90
  }
  w.relations[relationKey(first.ownerId, buyer.ownerId)] = -100
  office(buyer, 0)
  office(next, 0)
  orderOfficeWork(buyer, 1e6)
  orderOfficeWork(next, 1)
  clearOffices(w, [first, second, third, buyer, next], supplies)
  expect(first.businessOffice!.sales).toBe(1)
  expect(next.businessOffice!.purchases).toBe(1)
  for (const b of [second, third]) {
    expect(b.businessOffice!.capacity).toBeGreaterThan(0)
    expect(b.businessOffice!.sales).toBe(b.businessOffice!.capacity)
  }
  expect(buyer.businessOffice!.purchases).toBe(
    second.businessOffice!.sales + third.businessOffice!.sales,
  )
})
