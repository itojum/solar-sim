import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { afterAll, beforeAll, it, expect, vi } from 'vitest'
import type { Request, Response, Save } from './types'
const stored = vi.hoisted(() => ({ save: undefined as Save | undefined }))
// 保存領域の代わりに、書き込む内容をその場で受け取る。完了は store.test.ts で確かめる。
vi.mock('./store', () => ({
  writeSave(_: number, save: Save) {
    stored.save = JSON.parse(JSON.stringify(save))
    return new Promise(() => {})
  },
}))

// Stop at exactly the same day even if the worker can process many steps
// per frame. No mock is applied to the simulation or economic decisions.
vi.mock('../sim', async (original) => {
  const sim = await original<typeof import('../sim')>()
  const wasm = await import('../wasm/engine')
  // 速度ごとに同じ世界から始める。生成はエンジンごとに1回だけ行い、複製を渡す。
  const worlds = new Map<unknown, import('../sim').World>()
  return {
    ...sim,
    createWorld(seed: number, randomNations = false) {
      const key = `${!!wasm.engine} ${seed} ${randomNations}`
      if (!worlds.has(key))
        worlds.set(key, sim.createWorld(seed, randomNations))
      return structuredClone(worlds.get(key)!)
    },
    step(w: import('../sim').World) {
      sim.step(w)
      if ([30, 90].includes(w.day - sim.START_DAY))
        w.chronicle.push({
          kind: 'start',
          day: w.day,
          text: 'checkpoint',
          byPlayer: false,
          actors: [],
        })
    },
  }
})
const state: { last?: Response } = {}
beforeAll(async () => {
  vi.stubGlobal('postMessage', (msg: Response) => {
    state.last = msg
  })
  vi.stubGlobal('onmessage', undefined)
  await import('./run')
})
afterAll(() => vi.unstubAllGlobals())

it.each(['TS', 'Wasm'])(
  'keeps %s deterministic at speeds 1–5 with inspection and JSON reload',
  async (mode) => {
    const zig = mode === 'Wasm' ? testEngine() : undefined
    vi.useFakeTimers()
    try {
      setEngine(zig)
      const dispatch = (data: Request) => {
        ;(globalThis.onmessage as (event: MessageEvent<Request>) => void)(
          new MessageEvent('message', { data }),
        )
        return state.last
      }
      const save = (): Save => {
        dispatch({ type: 'save', slot: 0 })
        return stored.save!
      }
      let reference: Save | undefined
      for (const speed of [1, 2, 3, 4, 5]) {
        dispatch({ type: 'start', seed: 2026 })
        dispatch({ type: 'policy', policy: { start: 'stop' } })
        dispatch({ type: 'speed', speed })
        vi.advanceTimersByTime(31 * 24000)
        const checkpoint = save()
        expect(checkpoint.version).toBe(3)
        expect(checkpoint.world.day - checkpoint.series[0].day).toBe(30)
        if (speed !== 1)
          dispatch({ type: 'start', seed: 2026, save: checkpoint })
        if (speed % 2 === 0) dispatch({ type: 'analysis' })
        dispatch({
          type: 'command',
          command: { kind: 'insight', target: 'f0', tech: 'life' },
        })
        dispatch({ type: 'speed', speed })
        vi.advanceTimersByTime(61 * 24000)
        const end = save()
        expect(end.world.day - end.series[0].day).toBe(90)
        expect(end.series.at(-1)?.research?.b0).toBeDefined()
        if (!reference) reference = end
        else {
          expect(end.world).toEqual(reference.world)
          expect(end.series).toEqual(reference.series)
        }
      }
      if (zig) expect(zig.production.runs).toBeGreaterThan(0)
    } finally {
      setEngine(undefined)
      vi.useRealTimers()
    }
  },
  60000,
)
