import { expect, it, vi } from 'vitest'
import { compareReplay, firstDifference, type Replay } from '../test/replay'

// src/test/worlds.ts のキャッシュを使わず、両方で初期決算から計算する。
const sim = await vi.importActual<typeof import('./index')>('./index')

// 差の見つけ方を確かめる試験では、開始時の世界をシードごとに1回だけ作る。
const starts = new Map<number, ReturnType<typeof sim.createWorld>>()
const reused = {
  ...sim,
  createWorld(seed: number) {
    if (!starts.has(seed)) starts.set(seed, sim.createWorld(seed))
    return structuredClone(starts.get(seed)!)
  },
}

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
  const diff = compareReplay(
    input,
    sim,
    {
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
    },
    10,
  )
  expect(diff).toBeUndefined()
  expect(steps).toBe(input.days)
  expect(applied).toBe(input.actions.length)
}, 180_000)

it('locates a stock difference before the next intervention on the same day', () => {
  let before = 0
  let rng = 0
  const diff = compareReplay(input, reused, {
    ...reused,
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
  const diff = compareReplay(run, reused, {
    ...reused,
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

it('finds the exact first divergent day when comparing at intervals', () => {
  const run = { seed: 0, days: 25, actions: [] }
  const alter = () => {
    let start = 0
    return {
      ...reused,
      createWorld(seed: number) {
        const w = reused.createWorld(seed)
        start = w.day
        return w
      },
      step(w: ReturnType<typeof sim.createWorld>) {
        sim.step(w)
        if (w.day - start === 13) w.rngState ^= 1
      },
    }
  }
  expect(compareReplay(run, reused, alter(), 10)).toMatchObject({
    elapsed: 13,
    path: ['rngState'],
  })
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
