import { beforeAll, afterAll, expect, it, vi } from 'vitest'
import { START_DAY } from '../sim/core'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import type { Request, Save } from './types'

const slot = vi.hoisted(() => ({ save: undefined as Save | undefined }))
vi.mock('./store', () => ({
  async writeSave(_: number, save: Save) {
    slot.save = JSON.parse(JSON.stringify(save))
  },
}))

beforeAll(async () => {
  vi.stubGlobal('postMessage', () => {})
  vi.stubGlobal('onmessage', undefined)
  await import('./run')
})
afterAll(() => vi.unstubAllGlobals())

// Only drive the public worker messages. The integrated engine need not
// invoke TS step(), including on the last day of a closing period.
it.each(['TS', 'monthly Wasm', 'live Wasm'])(
  '%s resumes before, on and after closing with ordered interventions',
  async (mode) => {
    vi.useFakeTimers()
    try {
      const engine =
        mode === 'TS' ? undefined : testEngine(undefined, mode === 'live Wasm')
      setEngine(engine)
      function send(data: Request) {
        ;(globalThis.onmessage as (e: MessageEvent<Request>) => void)(
          new MessageEvent('message', { data }),
        )
      }
      function save() {
        slot.save = undefined
        send({ type: 'save', slot: 0 })
        if (!slot.save) throw Error('保存要求が処理されませんでした')
        return slot.save as Save
      }
      function advance(ticks: number, day: number) {
        send({ type: 'speed', speed: 3 })
        vi.advanceTimersByTime(ticks * 15)
        send({ type: 'speed', speed: 0 })
        const end = save()
        expect(end.world.day).toBe(START_DAY + day)
        expect(end.closings).toHaveLength(Math.floor(day / 30))
        return end
      }
      function run(resume: boolean) {
        send({ type: 'start', seed: 2026 })
        // 30 days/s and 15 ms per callback. Preserve fractional credit.
        for (const [ticks, day] of [
          [65, 29],
          [2, 30],
          [2, 31],
        ]) {
          const point = advance(ticks, day)
          if (resume) send({ type: 'start', seed: 2026, save: point })
          if (day === 30) {
            send({
              type: 'command',
              command: { kind: 'accident', target: 'b0' },
            })
            send({
              type: 'command',
              command: { kind: 'discovery', target: 'b0', resource: 'water' },
            })
          }
        }
        const end = advance(65, 60)
        expect(end.fraction).toBeCloseTo(0.3, 10)
        expect(end.world.commands.map((c) => [c.kind, c.day])).toEqual([
          ['accident', START_DAY + 30],
          ['discovery', START_DAY + 30],
        ])
        expect(end.world.accountsDay).toBe(START_DAY + 60)
        return end
      }
      const reference = run(false)
      const resumed = run(true)
      expect(resumed.world.rngState).toBe(reference.world.rngState)
      expect(resumed.closings).toEqual(reference.closings)
      expect(resumed.series).toEqual(reference.series)
      expect(resumed.world).toEqual(reference.world)
      if (engine) expect(engine.production.runs).toBeGreaterThan(0)
      if (mode === 'live Wasm') {
        const counts = engine!.world!.counts
        expect(counts[3]).toBeGreaterThanOrEqual(120)
        expect(counts[19]).toBe(4)
        expect(counts[20]).toBeGreaterThanOrEqual(4)
      }
    } finally {
      setEngine(undefined)
      vi.useRealTimers()
      await Promise.resolve()
    }
  },
  30000,
)
