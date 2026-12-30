import { expect, it, vi } from 'vitest'
import type { Request, Response, Save } from './types'
import { START_DAY } from '../sim/core'

const state = vi.hoisted(() => ({ target: 0, json: '' }))
vi.mock('./store', () => ({
  async writeSave(_: number, save: Save) {
    state.json = JSON.stringify(save)
  },
}))
// Only inject a notification after the real daily step, so the stop day
// is independent of machine speed. Use the same notifications on replay.
vi.mock('../sim', async (original) => {
  const sim = await original<typeof import('../sim')>()
  return {
    ...sim,
    step(w: import('../sim/types').World) {
      sim.step(w)
      if (w.day === state.target)
        w.chronicle.push({
          kind: 'war', day: w.day, text: '停止試験', actors: [], byPlayer: false,
        })
    },
  }
})

it('can restore immediately before and after closing with a paused intervention', async () => {
  let stopped = -1
  vi.stubGlobal('onmessage', undefined)
  vi.stubGlobal('postMessage', (m: Response) => {
    if (m.type === 'frame' && m.speed === 0) stopped = m.world.day
  })
  const send = (data: Request) =>
    (globalThis.onmessage as (event: MessageEvent<Request>) => void)(
      new MessageEvent('message', { data }),
    )
  async function until(day: number) {
    state.target = START_DAY + day
    send({ type: 'speed', speed: 5 })
    await vi.waitFor(() => expect(stopped).toBe(state.target), { timeout: 10000 })
    send({ type: 'save', slot: 0 })
    return JSON.parse(state.json) as Save
  }
  try {
    await import('./run')
    send({ type: 'start', seed: 2026 })
    send({ type: 'policy', policy: { war: 'stop' } })
    const before = await until(29)
    const intervene = () => send({ type: 'command', command: { kind: 'flare' } })
    intervene()
    const after = await until(30)
    expect(after.world.accountsDay).toBe(START_DAY + 30)
    expect(after.world.commands.at(-1)?.day).toBe(START_DAY + 29)
    const reference = await until(31)
    for (const save of [before, after]) {
      send({ type: 'start', seed: 2026, save })
      if (save === before) {
        intervene()
        await until(30)
      }
      const replay = await until(31)
      expect(replay.world.rngState).toBe(reference.world.rngState)
      expect(replay.closings).toEqual(reference.closings)
      expect(replay.world).toEqual(reference.world)
    }
  } finally {
    if (globalThis.onmessage) send({ type: 'speed', speed: 0 })
    vi.unstubAllGlobals()
  }
}, 30000)
