import { expect, it } from 'vitest'
import { coldWorld } from '../sim'
import { openBank } from '../sim/credit'
import { testEngine } from '../test/wasm'
import { displayPlant } from './state'

it('keeps live balances across relocation and detaches the old world on restore', () => {
  const w = coldWorld(2026)
  const e = testEngine()
  const live = e.world!
  const b = w.bases.b0
  const bank = (w.factions[b.ownerId].bank = openBank())
  b.merchants = 11
  const row = () => Array.from({ length: 40 }, (_, i) => i)
  b.plant = {
    stock: row(),
    price: row(),
    made: row(),
    used: row(),
    inputs: row(),
    target: row(),
    welfare: 1,
  }
  const before = JSON.stringify(w)
  live.state.bind(w)
  expect(JSON.stringify(w)).toBe(before)
  const offset = live.state.address(b.plant.stock)
  expect(offset).toBeGreaterThan(0)
  const port = live.state.account(b)
  const cash = live.state.account(bank)
  expect(port).toBeGreaterThan(0)
  expect(cash).toBeGreaterThan(0)
  e.production.begin(100, 100)
  e.memory.grow(1)
  const data = new Float64Array(e.memory.buffer)
  data[offset / 8 + 14] = 42
  data[port / 8] = 75
  bank.cash = 86
  expect(data[cash / 8]).toBe(86)
  expect(b.merchants).toBe(75)
  expect(b.plant.stock[14]).toBe(42)
  expect(live.state.address(b.plant.stock)).toBe(offset)
  const display = structuredClone(displayPlant(b.plant))!
  expect(Array.isArray(display.stock)).toBe(true)
  display.stock[14] = 1
  expect(b.plant.stock[14]).toBe(42)
  const restored = JSON.parse(JSON.stringify(w))
  live.state.bind(restored)
  expect(Array.isArray(b.plant.stock)).toBe(true)
  expect(live.state.account(bank)).toBe(0)
  restored.bases.b0.plant.stock[14] = 90
  restored.bases.b0.merchants = 0
  expect(b.plant.stock[14]).toBe(42)
  expect(b.merchants).toBe(75)
  live.state.clear()
  expect(Array.isArray(restored.bases.b0.plant.stock)).toBe(true)
})

it('posts production directly only after all regions pass validation', () => {
  const w = coldWorld(3)
  const b = w.bases.b0
  const row = (value = 0) => Array<number>(40).fill(value)
  b.plant = {
    stock: row(10),
    price: row(2),
    made: row(),
    used: row(),
    inputs: row(),
    target: row(),
    welfare: 1,
    unitCost: row(1),
    embeddedFreight: row(),
    stockFreight: row(),
  }
  const { production, world } = testEngine()
  const state = world!.state
  state.bind(w)
  production.begin(2, 2)
  const p = b.plant
  const first = production.area(0)
  first.clearing!.values[0] = 1
  first.clearing!.sources.set(
    [p.stock, p.price, p.unitCost, p.embeddedFreight, p.stockFreight].map(
      state.address,
    ),
  )
  first.prices.base.fill(1)
  first.production.exFreight.fill(2)
  first.production.orders[15] = 4
  const last = production.area(1).clearing!
  last.values[0] = 1
  last.sources[0] = state.resources(b.stock)
  expect(() => production.run()).toThrow()
  expect(p.stock[15]).toBe(10)
  expect(p.price[15]).toBe(2)
  last.values[0] = 0
  production.run()
  expect(first.clearing!.opening[15]).toBe(10)
  expect(p.stock[15]).toBe(6)
  expect(p.price[15]).toBe(first.clearing!.next[15])
  expect(p.price[15]).not.toBe(2)
})
