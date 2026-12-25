import { it, expect, vi } from 'vitest'
import { createWorld, step } from '../sim'
import type { Request, Response, Save } from './types'
const stored = vi.hoisted(() => ({ save: undefined as Save | undefined }))
// 保存領域の代わりに、書き込む内容をその場で受け取る。完了は store.test.ts で確かめる。
vi.mock('./store', () => ({
  writeSave(_: number, save: Save) {
    stored.save = JSON.parse(JSON.stringify(save))
    return new Promise(() => {})
  },
}))

it('keeps detailed industrial ledgers out of live frames but preserves them for analysis and save', async () => {
  const world = createWorld(2026)
  for (let day = 0; day < 30; day++) step(world)
  const original = structuredClone(world.bases.b0.businesses)
  expect(original?.製鋼所).toBeDefined()
  const queue: Response[] = []
  vi.stubGlobal('postMessage', (msg: Response) =>
    queue.push(structuredClone(msg)),
  )
  vi.stubGlobal('onmessage', undefined)
  try {
    await import('./run')
    function send(data: Request) {
      ;(globalThis.onmessage as (e: MessageEvent) => void)(
        new MessageEvent('message', { data }),
      )
      return queue.pop()!
    }
    const live = send({
      type: 'start',
      seed: 2026,
      save: { world, version: 1, fraction: 0, series: [] },
    })
    if (live.type !== 'frame') throw Error('frame')
    expect(live.world.bases.b0.businesses).toEqual({ 造船所: original!.造船所 })
    const analysis = send({ type: 'analysis' })
    if (analysis.type !== 'analysis') throw Error('snapshot')
    send({ type: 'save', slot: 1 })
    for (const save of [analysis.save, stored.save!])
      expect(save.world.bases.b0.businesses).toEqual(original)
  } finally {
    vi.unstubAllGlobals()
  }
})
