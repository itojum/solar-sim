import { it, expect, vi } from 'vitest'
import { createWorld } from './index'
import { sourceRisk } from './sourceRisk'
import { bookSale, closeAccounts } from './accounts'
import { relationKey } from './core'
import { open } from './portQuotes'

it('measures physical dependence, not invoice value or city count, and waives it for emergencies and friends', () => {
  const w = createWorld(2026),
    b = w.bases.b1,
    a = w.bases.b0
  if (!open(b)) throw Error()
  const f = w.factions[b.ownerId]
  w.day += 30
  bookSale(w, a, b, 15, 90, 1, 0)
  bookSale(w, w.bases.b2, b, 15, 10, 100, 0)
  closeAccounts(w)
  expect(f.tradeWindow!.at(-1)!.volumes![a.ownerId][15]).toBe(90)
  const key = relationKey(a.ownerId, b.ownerId)
  w.relations[key] = 0
  b.plant.target[15] = 10
  b.plant.stock[15] = 5
  const risk = sourceRisk(w)
  expect(risk(b, a.ownerId, 15)).toBeGreaterThan(0)
  expect(risk(b, w.bases.b2.ownerId, 15)).toBe(0)
  expect(risk(b, a.ownerId, 16)).toBe(0)
  w.relations[key] = 80
  expect(risk(b, a.ownerId, 15)).toBe(0)
  w.relations[key] = 0
  b.plant.stock[15] = 0
  expect(risk(b, a.ownerId, 15)).toBe(0)
  delete f.tradeWindow!.at(-1)!.volumes
  expect(sourceRisk(w)(b, a.ownerId, 15)).toBe(0)
})

it('waives concentration at 60 without scanning history and rechecks renewed risk', () => {
  const w = createWorld(2026)
  const buyer = w.bases.b1, seller = w.bases.b0.ownerId
  if (!open(buyer)) throw Error()
  buyer.plant.target[15] = buyer.plant.stock[15] = 10
  const key = relationKey(seller, buyer.ownerId)
  const read = vi.fn(() => ({ [seller]: { 15: 10 } }))
  const vector = Array<number>(40).fill(10)
  w.factions[buyer.ownerId].tradeWindow = [{
    day: 30, balance: 0, gdp: 0, made: [], used: vector, incoming: vector,
    get volumes() { return read() },
  }]
  const premium = sourceRisk(w)
  w.relations[key] = 60
  expect(premium(buyer, seller, 15)).toBe(0)
  expect(read).not.toHaveBeenCalled()
  w.relations[key] = 59
  expect(premium(buyer, seller, 15)).toBeCloseTo(0.08 / 60, 12)
  expect(read).toHaveBeenCalled()
  w.relations[key] = 60
  expect(premium(buyer, seller, 15)).toBe(0)
})

it('shares one Wasm concentration table across importers and rechecks live stock', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const w = createWorld(2026)
  const a = w.bases.b0,
    b = w.bases.b1,
    c = w.bases.b2
  if (!open(b) || !open(c)) throw Error()
  const vector = (value: number) => Array<number>(40).fill(value)
  for (const target of [b, c]) {
    const f = w.factions[target.ownerId]
    f.tradeWindow = [
      {
        day: 0,
        balance: 0,
        gdp: 0,
        used: vector(1e6),
        incoming: vector(1e6),
        made: [],
      },
      {
        day: 30,
        balance: 0,
        gdp: 0,
        used: vector(100),
        incoming: vector(10),
        made: [],
        volumes: { [a.ownerId]: { 15: 7, 16: 10, 0: 10 } },
      },
      {
        day: 60,
        balance: 0,
        gdp: 0,
        used: vector(100),
        incoming: vector(10),
        made: [],
        volumes: { [a.ownerId]: { 15: 8, 16: 9, 0: 9 } },
      },
      {
        day: 90,
        balance: 0,
        gdp: 0,
        used: vector(50),
        incoming: vector(5),
        made: [],
        volumes: {},
      },
    ]
    for (const item of [0, 15, 16]) target.plant.target[item] = 100
    target.plant.stock[15] = target.plant.stock[16] = target.stock.water = 15
    w.relations[relationKey(target.ownerId, a.ownerId)] =
      target === b ? 0 : 20.5
  }
  const reference = sourceRisk(w)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const premium = sourceRisk(w)
  expect(premium(b, b.ownerId, 16)).toBe(0)
  expect(e.world!.counts[239]).toBe(0)
  for (let j = 0; j < 20; j++) {
    for (const target of [b, c]) {
      for (const i of [15, 16, 0])
        expect(premium(target, a.ownerId, i)).toBe(
          reference(target, a.ownerId, i),
        )
    }
  }
  expect(premium(b, a.ownerId, 15)).toBe(0)
  expect(premium(b, a.ownerId, 16)).toBeGreaterThan(0)
  b.stock.water = 14.999
  expect(premium(b, a.ownerId, 0)).toBe(0)
  expect(e.world!.counts[239]).toBe(1)
  w.relations[relationKey(b.ownerId, a.ownerId)] = 47.2
  b.stock.water = 15
  for (const i of [0, 16])
    expect(premium(b, a.ownerId, i)).toBe(reference(b, a.ownerId, i))
  expect(e.world!.counts[239]).toBe(2)
})
