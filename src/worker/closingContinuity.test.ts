import { beforeAll, afterAll, expect, it, vi } from 'vitest'
import { START_DAY } from '../sim/core'
import { marketEngine, testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import type { Request, Response, Save } from './types'

const slot = vi.hoisted(() => ({
  save: undefined as Save | undefined,
  loaded: undefined as boolean | undefined,
}))
vi.mock('./store', () => ({
  async readSlot() {
    return structuredClone(slot.save)
  },
  async writeSave(_: number, save: Save) {
    slot.save = JSON.parse(JSON.stringify(save))
  },
}))

beforeAll(async () => {
  vi.stubGlobal('postMessage', (r: Response) => {
    if (r.type === 'loaded') slot.loaded = r.success
  })
  vi.stubGlobal('onmessage', undefined)
  await import('./run')
})
afterAll(() => vi.unstubAllGlobals())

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
// Drive only the public worker messages. Count production after startup
// so the opening calibration cannot masquerade as an actual closing.
it.each(['TS', 'monthly Wasm', 'live Wasm'])(
  '%s resumes before, on and after closing with ordered interventions',
  async (mode) => {
    vi.useFakeTimers()
    try {
      const engine =
        mode === 'TS' ? undefined :
        mode === 'live Wasm' ? testEngine() : marketEngine()
      setEngine(engine)
      function run(resume: boolean) {
        send({ type: 'start', seed: 2026 })
        const initial = engine?.production.runs ?? 0
        // 30 days/s and 15 ms per callback. Preserve fractional credit.
        for (const [ticks, day] of [
          [65, 29],
          [2, 30],
          [2, 31],
        ]) {
          const point = advance(ticks, day)
          if (engine) expect(engine.production.runs - initial).toBe(Math.floor(day / 30))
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
        if (engine) expect(engine.production.runs - initial).toBe(2)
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
      if (mode === 'live Wasm') {
        const counts = engine!.world!.counts
        // Both 60-day runs advance the clock in TS, even after loading.
        expect(counts[3]).toBe(0)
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

async function load(point: Save, success = true) {
  slot.loaded = undefined
  slot.save = point
  send({ type: 'load', slot: 0 })
  await vi.advanceTimersByTimeAsync(0)
  expect(slot.loaded).toBe(success)
}

it('loads legacy slots into live Wasm and resumes the result in TS', async () => {
  vi.useFakeTimers()
  try {
    send({ type: 'start', seed: 2026 })
    const ts = advance(67, 30)
    for (const version of [1, 2, 3] as const) {
      setEngine(testEngine())
      const old = structuredClone(ts)
      old.version = version
      if (version < 3) {
        delete old.fraction
        delete old.preserveAccounts
        old.series = []
      }
      await load(old)
      const upgraded = save()
      expect(upgraded.version).toBe(3)
      expect(upgraded.world.rngState).toBe(ts.world.rngState)
      expect(upgraded.fraction).toBe(old.fraction ?? 0)
      expect(upgraded.series.at(-1)?.day).toBe(ts.world.day)
      const live = advance(67, 60)
      setEngine(undefined)
      await load(live)
      expect(save()).toEqual(live)
      advance(67, 90)
    }
  } finally {
    setEngine(undefined)
    vi.useRealTimers()
  }
}, 30000)

it('keeps the active world and timer on a rejected load', async () => {
  vi.useFakeTimers()
  try {
    setEngine(testEngine())
    send({ type: 'start', seed: 2026 })
    const point = save()
    send({ type: 'speed', speed: 3 })
    await load({ ...point, fraction: 1 }, false)
    await load({ ...point, world: { ...point.world, bases: null! } }, false)
    await load(
      { ...point, world: { ...point.world, activePeople: null! } },
      false,
    )
    expect(save()).toEqual(point)
    vi.advanceTimersByTime(45)
    send({ type: 'speed', speed: 0 })
    expect(save().world.day).toBe(START_DAY + 1)
  } finally {
    setEngine(undefined)
    vi.useRealTimers()
  }
})
