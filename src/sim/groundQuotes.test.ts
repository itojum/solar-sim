import { expect, it, onTestFinished, vi } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { groundMarket } from './ground'
import { coldWorld, type World } from './index'
import { products } from './products'

it.each([false, true])('prices port deliveries before direct flights (national market %s)', (national) => {
  const w = coldWorld(2026)
  const template = w.bases.b0, importer = w.bases.b1
  w.bases = {}
  for (let i = 0; i < 48; i++) {
    const b = structuredClone(national && i >= 24 ? importer : template)
    b.id = 'city' + i
    b.merchants = 1e6
    w.bases[b.id] = b
    const line = () => Array<number>(products.length).fill(0)
    const p = {
      price: line(),
      stock: line(),
      inputs: line(),
      used: line(),
      made: line(),
      target: line(),
      welfare: 1,
    }
    b.plant = p
    for (const item of [15, 16]) {
      const selling = item === 15 ? i < 24 : i >= 24
      p.price[item] = (selling ? 50 : 180) + i
      p.target[item] = selling ? 22 : 100
      if (selling) p.stock[item] = 22
      else p.used[item] = p.inputs[item] = 22
    }
  }

  function run(world: World) {
    const flights: [string, number, number][] = []
    groundMarket(
      world,
      [],
      new Map(),
      new Map(),
      new Map(),
      (to, i, n, ceiling) => {
        flights.push([to.id, i, ceiling])
        return flights.length % 3 === 0 ? n : 0
      },
    )
    return { flights, ground: world.ground, invoices: world.unposted }
  }

  const expected = run(structuredClone(w))
  if (national) {
    expect(expected.flights.length).toBeGreaterThan(3)
    expect(new Set(expected.flights.map(([id, item]) => id + item)).size).toBe(expected.flights.length)
    expect(Object.values(expected.ground!.flows).some(f => f.exports[15] > 0)).toBe(true)
  } else expect(expected.flights.length).toBe(48)
  const engine = testEngine()
  setEngine(engine)
  onTestFinished(() => setEngine(undefined))
  const calls = vi.spyOn(engine.world!, 'ledger')
  onTestFinished(() => calls.mockRestore())
  expect(run(w)).toEqual(expected)
  const sizes = calls.mock.calls
    .filter(([id]) => id === 238)
    .map(([, words]) => (words - 1) / 11)
  expect(sizes).toEqual(national ? Array(48).fill(1) : [24 * 24, 24 * 24])
  expect(engine.world!.counts[22]).toBe(0)
})
