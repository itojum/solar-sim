import { it, expect, vi } from 'vitest'
import type { Request, Response } from './types'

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
    const saved = send({ type: 'save', slot: 0 })
    if (saved.type !== 'save') throw Error('save')
    expect(saved.save.fraction).toBeCloseTo(0.5, 4)
    send({ type: 'start', seed: 5, save: saved.save })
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
