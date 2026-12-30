import { expect, it, vi } from 'vitest'
import { coldWorld } from './index'
import { commerce } from './commerce'
import { surveyExports } from './exports'
import { OrderBook } from './orderBook'
import * as quotes from './portQuotes'
import type { Port } from './portQuotes'

it('shares a physical order but applies each live manifest independently', () => {
  const w = coldWorld(2026)
  const b = w.bases.b0 as Port
  const p = b.plant
  const i = 15
  p.target[i] = 100
  p.stock[i] = 20
  p.used[i] = 15
  p.made[i] = 0
  p.inquiries = p.target.map(() => 0)
  const book = OrderBook.begin(w)
  const expected = quotes.shortage(b, i)
  const demand = vi.spyOn(quotes, 'shortage')
  const supply = vi.spyOn(quotes, 'surplus')
  try {
    const a = book.at(b)
    const c = book.at(b)
    expect(a.wanted(i, 4)).toBe(expected - 4)
    expect(c.wanted(i, 11)).toBe(expected - 11)
    expect(c.wanted(i)).toBe(expected)
    expect(a.spare(i)).toBe(c.spare(i))
    expect(demand).toHaveBeenCalledTimes(1)
    expect(supply).toHaveBeenCalledTimes(1)
    p.inquiries[i] = 25
    expect(c.wanted(i)).not.toBe(expected)
    expect(demand).toHaveBeenCalledTimes(2)
    p.inquiries[i] = 0
    expect(a.wanted(i)).toBe(expected)
  } finally {
    demand.mockRestore()
    supply.mockRestore()
  }
})

it('rechecks changed stores, replacement bids and acquisition costs within an auction', () => {
  const w = coldWorld(2026)
  const b = w.bases.b0 as Port
  const p = b.plant
  const i = 15
  p.target[i] = 100
  p.stock[i] = 10
  p.made[i] = p.used[i] = 15
  p.price[i] = 10
  p.productionCost![i] = 5
  p.unitCost![i] = 6
  const row = OrderBook.begin(w).at(b)
  expect(row.wanted(i)).toBe(quotes.shortage(b, i))
  expect(row.bid(i)).toBe(10)
  expect(row.ask(i)).toBe(10)
  expect(row.spare(i)).toBe(quotes.surplus(b, i))
  p.stock[i] = 90
  expect(row.bid(i)).toBe(5)
  expect(row.wanted(i)).toBe(quotes.shortage(b, i))
  expect(row.spare(i)).toBe(quotes.surplus(b, i))
  expect(row.ask(i)).toBe(10)
  p.unitCost![i] = 12
  expect(row.ask(i)).toBe(12)
  // A launch draws from the actual fuel store before the plant mirror is synchronized.
  p.target[4] = b.reserves.fuel = 100
  p.price[4] = 10
  b.stock.fuel = 100
  const prior = row.bid(4)
  b.stock.fuel = 1
  expect(row.bid(4)).not.toBe(prior)
  expect(row.wanted(4)).toBe(quotes.shortage(b, 4))
  expect(row.bid(4)).toBe(quotes.bidPrice(b, 4))
})

it('resets on a second close the same day and isolates restored ports with the same ID', () => {
  const w = coldWorld(2026)
  const port = w.bases.b0 as Port
  const i = 15
  port.plant.price[i] = 10
  port.plant.made[i] = 0
  const book = OrderBook.begin(w)
  expect(book.at(port).bid(i)).toBe(10)
  const other = structuredClone(w)
  const twin = other.bases.b0 as Port
  twin.plant.price[i] = 12
  expect(OrderBook.begin(other).at(twin).bid(i)).toBe(12)
  expect(book.at(port).bid(i)).toBe(10)
  port.plant.price[i] = 14
  expect(OrderBook.begin(w).at(port).bid(i)).toBe(14)
  const replacement = structuredClone(port)
  replacement.plant.price[i] = 20
  w.bases.b0 = replacement
  expect(book.at(replacement).bid(i)).toBe(20)
})

it('keeps the export survey identical when sharing orders after clearing', () => {
  const w = coldWorld(2026)
  const orders = commerce(w)
  const fresh = structuredClone(w)
  surveyExports(w, orders)
  surveyExports(fresh)
  expect(JSON.stringify(w)).toBe(JSON.stringify(fresh))
})

it('opens every port in one catalogue and requotes only a changed store', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const w = coldWorld(2026)
  const ports = Object.values(w.bases).filter((b): b is Port => !!b.plant)
  expect(ports.length).toBeGreaterThan(7)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const book = OrderBook.begin(w)
  book.prepare(ports)
  for (const b of ports)
    expect(book.at(b).wanted(15)).toBeCloseTo(quotes.shortage(b, 15))
  expect(e.world!.counts[21]).toBe(1)
  const b = ports[0]
  b.plant.stock[15] += 1
  expect(book.at(b).wanted(15)).toBeCloseTo(quotes.shortage(b, 15))
  expect(e.world!.counts[21]).toBe(2)
})

it('batches only changed holdings, inquiries and delivery costs after a clearing', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const w = coldWorld(2026)
  const ports = Object.values(w.bases).filter((b): b is Port => !!b.plant)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const book = OrderBook.begin(w)
  book.prepare(ports)
  const live = e.world!
  const calls = vi.spyOn(live, 'ledger')
  onTestFinished(() => calls.mockRestore())
  book.refresh(ports)
  expect(calls).not.toHaveBeenCalled()
  const [a, b, c] = ports
  a.plant.stock[16] += 3
  const demand = (b.plant.inquiries ??= b.plant.price.map(() => 0))
  demand[24] = (demand[24] ?? 0) + 150
  const costs = (c.plant.unitCost ??= c.plant.price.slice())
  costs[17] = (costs[17] ?? c.plant.price[17]) + 500
  a.stock.water += 1
  book.refresh(ports, 5)
  expect(calls.mock.calls.map(([kind, words]) => [kind, words])).toEqual([
    [21, 42],
  ])
  expect(book.at(a).wanted(16)).toBeCloseTo(quotes.shortage(a, 16))
  expect(book.at(b).spare(24)).toBeCloseTo(quotes.surplus(b, 24))
  expect(book.at(c).ask(17)).toBeCloseTo(quotes.askPrice(c, 17))
  expect(live.counts[21]).toBe(2)
  book.refresh(ports)
  expect(calls.mock.calls[1].slice(0, 2)).toEqual([21, 14])
  expect(book.at(a).bid(0)).toBeCloseTo(quotes.bidPrice(a, 0))
  expect(live.counts[21]).toBe(3)
})

it('uses one live inventory snapshot for each quote even when the plant mirror is stale', () => {
  const w = coldWorld(2026)
  const b = w.bases.b0 as Port
  const row = OrderBook.begin(w).at(b)
  const p = b.plant
  p.inquiries = p.target.map(() => 0)
  const all = ['water', 'metal', 'energy', 'food', 'fuel'] as const
  for (const i of [0, 1, 2, 3, 4, 7, 15, 26, 32]) {
    p.target[i] = 120
    p.made[i] = 8
    p.used[i] = 12
    for (const quantity of [0, 160, 160, 36]) {
      if (i < all.length) b.stock[all[i]] = quantity
      else p.stock[i] = quantity
      p.inquiries[i] += 2
      expect(quotes.stock(b, i)).toBe(quantity)
      expect(row.wanted(i, 1)).toBe(quotes.shortage(b, i, 1))
      expect(row.spare(i)).toBe(quotes.surplus(b, i))
      expect(row.bid(i)).toBe(quotes.bidPrice(b, i))
      expect(row.ask(i)).toBe(quotes.askPrice(b, i))
    }
  }
})

it('reads the opening store once across resale, shipping and surface orders', () => {
  const w = coldWorld(2026)
  const b = w.bases.b0 as Port
  const p = b.plant, i = 15
  p.target[i] = 100
  p.used[i] = 15
  p.made[i] = 0
  p.stock[i] = 65
  p.inquiries = p.target.map(() => 0)
  const book = OrderBook.begin(w)
  const row = book.at(b)
  row.posting = 7
  row.wanted(i)
  // A scheduled voyage loaded before the shared survey opened.
  p.stock[i] = 20
  const gap = quotes.shortage(b, i)
  const spare = quotes.surplus(b, i)
  const bids = p.price.map(() => 0)
  const read = vi.spyOn(quotes, 'stock')
  try {
    book.startOpening([b])
    expect(row.wanted(i, 4)).toBe(gap - 4)
    expect(row.onHand(i)).toBe(20)
    expect(row.spare(i)).toBe(spare)
    expect(row.order(i, 9, bids)).toBe(gap - 9)
    expect(bids[i]).toBe(quotes.bidPrice(b, i, 20))
    expect(row.posting).toBe(7)
    expect(read).toHaveBeenCalledTimes(1)
  } finally {
    book.finishOpening()
    read.mockRestore()
  }
  p.stock[i] = 96
  expect(row.onHand(i)).toBe(96)
  expect(row.wanted(i)).toBe(quotes.shortage(b, i))
  expect(row.spare(i)).toBe(quotes.surplus(b, i))
})

it('retains industrial bids only on the same side of the replacement threshold', () => {
  const w = coldWorld(2026)
  const b = w.bases.b0 as Port, p = b.plant, i = 28
  p.target[i] = 100
  p.made[i] = p.used[i] = 5
  p.price[i] = 12
  p.productionCost![i] = 10
  p.inquiries = p.target.map(() => 0)
  const row = OrderBook.begin(w).at(b)
  const bid = vi.spyOn(quotes, 'bidPrice')
  try {
    for (const n of [0, 54, 67, 68, 72, 67]) {
      p.stock[i] = n
      p.inquiries[i]++
      expect(row.wanted(i)).toBe(quotes.shortage(b, i))
      expect(row.bid(i)).toBe(n >= 68 ? 9 : 12)
    }
    expect(bid).toHaveBeenCalledTimes(3)
  } finally {
    bid.mockRestore()
  }
})
