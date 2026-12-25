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

it('runs speed 1 at one hour per second, pauses and saves the fraction while stepping only whole days', async () => {
  vi.useFakeTimers()
  let last: Response | undefined
  vi.stubGlobal('postMessage', (r: Response) => {
    last = structuredClone(r)
  })
  vi.stubGlobal('onmessage', undefined)
  try {
    await import('./run')
    const send = (data: Request) => {
      ;(globalThis.onmessage as (e: MessageEvent) => void)(
        new MessageEvent('message', { data }),
      )
      return last!
    }
    const start = send({ type: 'start', seed: 5 })
    if (start.type !== 'frame') throw Error('frame')
    const day = start.world.day
    send({ type: 'speed', speed: 1 })
    vi.advanceTimersByTime(12000)
    const pause = send({ type: 'speed', speed: 0 })
    if (pause.type !== 'frame') throw Error('pause')
    expect(pause.world.day).toEqual(day)
    expect(pause.renderDay).toBeCloseTo(day + 0.5, 4)
    vi.advanceTimersByTime(5000)
    send({ type: 'save', slot: 0 })
    const saved = stored.save!
    expect(saved.fraction).toBeCloseTo(0.5, 4)
    send({ type: 'start', seed: 5, save: saved })
    send({ type: 'speed', speed: 1 })
    vi.advanceTimersByTime(12015)
    const resumed = send({ type: 'speed', speed: 0 })
    if (resumed.type !== 'frame') throw Error('resume')
    expect(resumed.world.day).toBe(day + 1)
    expect(resumed.renderDay).toBeCloseTo(day + 1, 2)
  } finally {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
