import { setEngine } from '../wasm/engine'
import { testEngine } from '../test/wasm'
import { expect, it, vi } from 'vitest'
import { compareReplay, firstDifference, type Replay } from '../test/replay'

// src/test/worlds.ts のキャッシュを使わず、両方で初期決算から計算する。
const sim = await vi.importActual<typeof import('./index')>('./index')

const input: Replay = {
  seed: 2026,
  days: 360,
  actions: [
    { after: 0, command: { kind: 'migration', target: 'b0' } },
    { after: 29, command: { kind: 'accident', target: 'b1' } },
    {
      after: 30,
      command: { kind: 'discovery', target: 'b1', resource: 'food' },
    },
    { after: 30, command: { kind: 'insight', target: 'f0', tech: 'life' } },
    { after: 31, command: { kind: 'birth', target: 'f1', role: '提督' } },
    { after: 360, command: { kind: 'flare' } },
  ],
}

it('replays every day and intervention in two independently generated worlds', () => {
  let steps = 0
  let applied = 0
  const diff = compareReplay(input, sim, {
    ...sim,
    step(w) {
      sim.step(w)
      steps++
    },
    intervene(w, command) {
      sim.intervene(w, command)
      const { after, command: expected } = input.actions[applied++]
      expect(w.commands.at(-1)).toEqual({
        ...expected,
        day: sim.START_DAY + after,
      })
    },
  })
  expect(diff).toBeUndefined()
  expect(steps).toBe(input.days)
  expect(applied).toBe(input.actions.length)
}, 180_000)

it('locates a stock difference before the next intervention on the same day', () => {
  let before = 0
  let rng = 0
  const diff = compareReplay(input, sim, {
    ...sim,
    intervene(w, command) {
      sim.intervene(w, command)
      if (command.kind === 'discovery') {
        before = w.bases.b1.stock.food
        rng = w.rngState
        w.bases.b1.stock.food += 1
      }
    },
  })
  expect(diff).toEqual({
    seed: input.seed,
    elapsed: 30,
    day: sim.START_DAY + 30,
    actions: input.actions.slice(0, 3),
    path: ['bases', 'b1', 'stock', 'food'],
    reference: before,
    candidate: before + 1,
    rngState: { reference: rng, candidate: rng },
  })
})

it('stops on the first divergent day even without interventions', () => {
  const run = { seed: 0, days: 10, actions: [] }
  let steps = 0
  const diff = compareReplay(run, sim, {
    ...sim,
    step(w) {
      sim.step(w)
      if (++steps === 2) w.rngState ^= 1
    },
  })
  expect(steps).toBe(2)
  expect(diff).toMatchObject({
    seed: 0,
    elapsed: 2,
    path: ['rngState'],
    actions: [],
  })
  expect(diff?.rngState.reference).not.toBe(diff?.rngState.candidate)
})

it('rejects commands that would be skipped or replayed out of order', () => {
  for (const offsets of [[30, 29], [-1], [0.5], [361]]) {
    const actions = offsets.map((after) => ({
      after,
      command: input.actions[0].command,
    }))
    expect(() => compareReplay({ ...input, actions }, sim, sim)).toThrow(
      RangeError,
    )
  }
})

it('distinguishes a changed item, an absent field and a different iteration order', () => {
  expect(firstDifference({ stock: [2, 3] }, { stock: [2, 4] })).toEqual({
    path: ['stock', '1'],
    reference: 3,
    candidate: 4,
  })
  expect(firstDifference({}, { price: undefined })).toBeDefined()
  expect(firstDifference(Array(1), [undefined])).toBeDefined()
  expect(firstDifference({ a: 1, b: 2 }, { b: 2, a: 1 })).toBeDefined()
})

it('replays the first 360 days with the opt-in Wasm batch enabled', () => {
  const zig = testEngine()
  function withZig<T>(operation: () => T) {
    setEngine(zig)
    try {
      return operation()
    } finally {
      setEngine(undefined)
    }
  }
  const diff = compareReplay(input, sim, {
    createWorld: (seed) => withZig(() => sim.createWorld(seed)),
    step: (w) => withZig(() => sim.step(w)),
    intervene: (w, command) => withZig(() => sim.intervene(w, command)),
  })
  expect(zig.prices.runs).toBeGreaterThan(0)
  expect(zig.demand.runs).toBe(zig.prices.runs)
  expect(zig.costs.runs).toBe(zig.prices.runs)
  expect(diff).toBeUndefined()
}, 180_000)
