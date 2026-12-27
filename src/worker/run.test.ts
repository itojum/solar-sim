import { it, expect, vi } from 'vitest'
import type { Request, Response, Save } from './types'
const stored = vi.hoisted(() => ({ save: undefined as Save | undefined }))
// 保存領域の代わりに、書き込む内容をその場で受け取る。完了は store.test.ts で確かめる。
vi.mock('./store', () => ({
  writeSave(_: number, save: Save) {
    stored.save = JSON.parse(JSON.stringify(save))
    return new Promise(() => {})
  },
}))
// Preserve daily simulation, snapshot and accounting behavior. Inject only
// the journal notifications consumed by the speed policy. The 200-year
// `npm run simulate` reports whether both events also occur autonomously.
vi.mock('../sim', async (importOriginal) => {
  const sim = await importOriginal<typeof import('../sim')>()
  return {
    ...sim,
    step(w: import('../sim/types').World) {
      sim.step(w)
      const day = w.day - sim.START_DAY
      if (day === 361 || day === 366)
        w.chronicle.push({
          kind: day === 361 ? 'war' : 'independence',
          text: '速度設定の検証',
          day: w.day,
          actors: ['f0', 'f1'],
          byPlayer: false,
        })
    },
  }
})
it('runs in daily steps at max speed, stops on war and returns ordered snapshots', async () => {
  const messages: Response[] = []
  vi.stubGlobal('postMessage', (data: Response) =>
    messages.push(structuredClone(data)),
  )
  vi.stubGlobal('onmessage', undefined)
  try {
    await import('./run')
    const dispatch = (data: Request) =>
      (globalThis.onmessage as (e: MessageEvent) => void)(
        new MessageEvent('message', { data }),
      )
    dispatch({ type: 'start', seed: 2026 })
    dispatch({ type: 'policy', policy: { war: 'stop' } })
    for (let i = 0; i < 3; i++)
      dispatch({
        type: 'command',
        command: { kind: 'discovery', target: 'b0', resource: 'water' },
      })
    dispatch({ type: 'speed', speed: 5 })
    await vi.waitFor(
      () =>
        expect(
          messages.some(
            (m) =>
              m.type === 'frame' &&
              !m.speed &&
              m.world.chronicle.some((e) => e.kind === 'war'),
          ),
        ).toBe(true),
      { timeout: 15000 },
    )
    const frame = messages.findLast((m) => m.type === 'frame')
    if (frame?.type !== 'frame') throw Error('missing frame')
    expect(frame.world.factions.f0.budget?.finance).toBeUndefined()
    expect(frame.world.bases.b0).not.toHaveProperty('households')
    expect(Object.values(frame.world.bases.b0)).not.toContain(undefined)
    expect(frame.world.bases.b0.population).toBeGreaterThan(0)
    expect(frame.world.bases.b0.enterpriseStock).toBeUndefined()
    dispatch({ type: 'analysis' })
    const response = messages.at(-1)
    if (response?.type !== 'analysis') throw Error('snapshot')
    const { world, series } = response.save
    expect(world.day).toBe(world.chronicle.find((e) => e.kind === 'war')!.day)
    expect(world.commands.length).toBe(3)
    expect(world.bases.b0.households?.groups).toHaveLength(4)
    dispatch({ type: 'save', slot: 0 })
    const lots = stored.save!.world.factions.f0.budget!.finance!.lots
    const compact = world.factions.f0.budget!.finance!.lots
    expect(lots.length).toBeGreaterThan(0)
    expect(compact).toHaveLength(lots.length)
    for (const [i, lot] of lots.entries()) {
      expect(lot.claims.total).toBeUndefined()
      expect(compact[i].claims.total).toBeCloseTo(
        Object.values(lot.claims).reduce((a, b) => a + b, 0),
      )
    }
    expect(series.every((v, i) => !i || v.day > series[i - 1].day)).toBe(true)
  } finally {
    vi.unstubAllGlobals()
  }
}, 20000)

it('continues at maximum speed through war and independence by default', async () => {
  vi.resetModules()
  let day = 0,
    speed = 0,
    war = 0,
    independence = 0
  vi.stubGlobal('postMessage', (m: Response) => {
    if (m.type !== 'frame') return
    day = m.world.day
    speed = m.speed
    for (const e of m.world.chronicle) {
      if (e.kind === 'war' && !war) war = e.day
      if (e.kind === 'independence' && !independence) independence = e.day
    }
  })
  vi.stubGlobal('onmessage', undefined)
  const dispatch = (data: Request) =>
    (globalThis.onmessage as (e: MessageEvent) => void)(
      new MessageEvent('message', { data }),
    )
  try {
    await import('./run')
    dispatch({ type: 'start', seed: 2026 })
    dispatch({
      type: 'policy',
      policy: (await import('../ui/policy')).initialPolicy(),
    })
    dispatch({ type: 'speed', speed: 5 })
    await vi.waitFor(
      () =>
        expect(war && independence && day > Math.max(war, independence)).toBe(
          true,
        ),
      { timeout: 45000 },
    )
    expect(speed).toBe(5)
  } finally {
    if (globalThis.onmessage) dispatch({ type: 'speed', speed: 0 })
    vi.unstubAllGlobals()
  }
}, 50000)
