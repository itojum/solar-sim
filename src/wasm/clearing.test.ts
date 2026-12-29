import { afterEach, expect, it } from 'vitest'
import { createWorld } from '../sim'
import { productionMonth } from '../sim/accounts'
import { testEngine } from '../test/wasm'
import { setEngine } from './engine'

afterEach(() => setEngine(undefined))

it('clears all markets in one run with the same postings as TS settlement', () => {
  function close(live: boolean) {
    setEngine(undefined)
    const w = createWorld(2026)
    const e = testEngine(undefined, live)
    // Isolate settlement from the other optional rules.
    setEngine({ ...e, world: undefined })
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
