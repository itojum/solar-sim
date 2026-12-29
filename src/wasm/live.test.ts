import { afterEach, expect, it, vi } from 'vitest'
import { roll } from '../sim/core'
import { testEngine } from '../test/wasm'
import { setEngine } from './engine'
import { plan, isRouteSafe } from '../orbit'
import { nationStats } from '../worker/nationStats'

afterEach(() => setEngine(undefined))

it('matches the unsigned stream across wrap, memory growth and a cold restore', () => {
  const a = { day: 9496.5, rngState: 0xffffffff }
  const b = { ...a }
  const expected = Array.from({ length: 600 }, () => roll(a))
  const engine = testEngine()
  setEngine(engine)
  for (let i = 0; i < expected.length; i++) {
    if (i === 10) engine.memory.grow(1)
    if (i === 265) setEngine(testEngine())
    expect(roll(b)).toBe(expected[i])
  }
  expect(b.rngState).toBe(a.rngState)
})
it('initializes a randomized world and compares the first national totals without a tape', async () => {
  const sim = await vi.importActual<typeof import('../sim')>('../sim')
  const baseline = sim.createWorld(2026, true)
  const expected = nationStats(baseline)
  const engine = testEngine()
  setEngine(engine)
  const actual = sim.createWorld(2026, true)
  expect(actual.rngState).toBe(baseline.rngState)
  expect(Object.keys(actual.bases)).toEqual(Object.keys(baseline.bases))
  expect(nationStats(actual)).toEqual(expected)
  expect(engine.world!.counts[0]).toBeGreaterThan(0)
  expect(engine.world!.counts[20]).toBe(1)
}, 30000)
it('uses the live trajectory, keeps returned vectors private and rejects impossible journeys', () => {
  const a = plan('earth', 'mars', 9720.5, 75)!
  setEngine(testEngine())
  const b = plan('earth', 'mars', 9720.5, 75)!
  expect(b.depart).toBe(a.depart)
  expect(b.arrive).toBe(a.arrive)
  expect(b.dv).toBeCloseTo(a.dv, 7)
  expect(isRouteSafe(b)).toBe(true)
  b.v1.fill(0)
  expect(isRouteSafe(plan('earth', 'mars', 9720.5, 75)!)).toBe(true)
  expect(plan('earth', 'mars', 9720.5, 0.0001)).toBeNull()
})
