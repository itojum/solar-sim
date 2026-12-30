import { afterEach, expect, it, vi } from 'vitest'
import { createWorld } from '../sim'
import { productionMonth } from '../sim/accounts'
import { marketEngine, testEngine } from '../test/wasm'
import { setEngine } from './engine'

afterEach(() => setEngine(undefined))

it('clears all markets in one run with the same postings as TS settlement', () => {
  function close(clear: boolean) {
    setEngine(undefined)
    const w = createWorld(2026)
    const e = clear ? marketEngine() : testEngine(undefined, false)
    expect(e.world).toBeUndefined()
    setEngine(e)
    for (let month = 1; month <= 2; month++) {
      productionMonth(w, month)
      expect(e.production.runs).toBe(month)
    }
    expect(e.production.processed).toBeGreaterThan(2)
    return Object.values(w.bases).map(({ plant, cycles, households }) => ({
      plant,
      cycles,
      households,
    }))
  }
  const expected = close(false)
  const actual = close(true)
  for (const [i, market] of actual.entries())
    expect(market).toEqual(expected[i])
}, 30000)


it('only crosses into Wasm for closeMarkets after startup, even after growth', () => {
  const proto = WebAssembly.Instance.prototype
  const getExports = Object.getOwnPropertyDescriptor(proto, 'exports')!.get!
  const calls: string[] = []
  const spy = vi.spyOn(proto, 'exports', 'get').mockImplementation(function (
    this: WebAssembly.Instance,
  ) {
    const api: WebAssembly.Exports = { ...getExports.call(this) }
    for (const name of Object.keys(api)) {
      const fn = api[name]
      if (typeof fn !== 'function') continue
      api[name] = (...args: number[]) => {
        calls.push(name)
        return fn(...args)
      }
    }
    return api
  })
  try {
    const { memory, production } = marketEngine()
    calls.length = 0
    for (const size of [1, 100, 2]) {
      production.begin(size, size)
      production.run()
    }
    memory.grow(1)
    production.begin(3, 3)
    production.run()
    expect(calls).toEqual(Array(4).fill('closeMarkets'))
  } finally {
    spy.mockRestore()
  }
})
