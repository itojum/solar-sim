import { expect, it, vi } from 'vitest'
import { coldWorld, resources } from './index'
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

it('quotes each of the five basic stores from live inventory', () => {
  const w = coldWorld(2026)
  const b = w.bases.b0 as Port
  const row = OrderBook.begin(w).at(b)
  for (let i = 0; i < resources.length; i++) {
    const item = resources[i]
    b.plant.stock[i] = 500
    b.plant.target[i] = b.reserves[item] = 100
    for (const amount of [10 + i, 100 + i]) {
      b.stock[item] = amount
      expect(quotes.stock(b, i)).toBe(amount)
      expect(row.wanted(i)).toBe(quotes.shortage(b, i))
      expect(row.spare(i)).toBe(quotes.surplus(b, i))
      expect(row.bid(i)).toBe(quotes.bidPrice(b, i))
    }
  }
})
