import { expect, it, vi } from 'vitest'
import { exportShop } from '../sim/branchLedger'
import { exportWorld } from '../sim/worldSnapshot'
import { layOutBusiness, layOutWorld } from '../sim/shapes'
import { workplaceData } from '../sim/skillSnapshot'
import type { Base, Business, World } from '../sim/types'
import { workplaceRow } from '../sim/workplaceColumns'
import type { Request, Response, Save } from './types'

const fields = ['wage', 'specialists', 'payroll'] as const
function values(shop: Business) {
  return fields.map((key) => shop[key])
}

it.for([false, true])(
  'preserves omitted, zero and fractional employment fields across row reuse and JSON restore (shared=%s)',
  (shared, { onTestFinished }) => {
    vi.stubGlobal('crossOriginIsolated', shared)
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const a: Business = Object.assign(layOutBusiness(), { wage: 1.25, specialists: 2, payroll: 4.75 })
    const b = Object.assign(layOutBusiness(), { wage: 0, specialists: 0, payroll: 0 })
    const missing = layOutBusiness()
    for (const key of fields) delete missing[key]
    const shops = { a, b, missing }
    const site = { id: 'b0', businesses: shops } as unknown as Base
    const w = { bases: { b0: site }, factions: {} } as unknown as World
    const { index, storage } = workplaceData(w)
    const reconcile = () => index.reconcile([site], storage)
    const prior = reconcile()[0].sites[0]
    expect(storage.page.buffer instanceof SharedArrayBuffer).toBe(shared)
    const serialized = JSON.stringify(exportWorld(w))
    const restored = JSON.parse(serialized) as World
    const saved = restored.bases.b0.businesses!
    for (const key of fields) {
      expect(Object.hasOwn(saved.missing, key)).toBe(false)
      expect(Object.hasOwn(saved.b, key)).toBe(true)
    }
    expect(values(saved.b)).toEqual([0, 0, 0])
    expect(values(saved.a)).toEqual([1.25, 2, 4.75])
    shops.a = layOutBusiness()
    const next = reconcile()[0].sites[0]
    expect(next.id).toBe(prior.id)
    expect(next.generation).toBeGreaterThan(prior.generation)
    expect(workplaceRow(a)).toBeUndefined()
    expect(values(a)).toEqual([1.25, 2, 4.75])
    expect(values(exportShop(shops.a))).toEqual([undefined, undefined, undefined])

    layOutWorld(restored)
    const loaded = workplaceData(restored)
    loaded.index.reconcile([restored.bases.b0], loaded.storage)
    expect(loaded.storage.page.buffer).not.toBe(storage.page.buffer)
    const fromSave = exportWorld(restored).bases.b0.businesses!
    expect(values(fromSave.a)).toEqual([1.25, 2, 4.75])
    expect(values(fromSave.b)).toEqual([0, 0, 0])
    expect(values(fromSave.missing)).toEqual([undefined, undefined, undefined])
    expect(JSON.parse(JSON.stringify(fromSave))).toEqual(JSON.parse(serialized).bases.b0.businesses)
  },
)

const slot = vi.hoisted(() => ({ saved: undefined as Save | undefined }))
vi.mock('./store', () => ({
  async writeSave(_: number, data: Save) {
    slot.saved = JSON.parse(JSON.stringify(data))
  },
}))

it('publishes the same employment values in a live yard, analysis and save after a closing', async () => {
  vi.useFakeTimers()
  let frame: Business | undefined, analysis: Save | undefined
  vi.stubGlobal('postMessage', (message: Response) => {
    if (message.type === 'frame')
      frame = structuredClone(message.world.bases.b0.businesses?.造船所)
    if (message.type === 'analysis') analysis = structuredClone(message.save)
  })
  vi.stubGlobal('onmessage', undefined)
  try {
    await import('./run')
    function send(data: Request) {
      ;(globalThis.onmessage as (e: MessageEvent<Request>) => void)(
        new MessageEvent('message', { data }),
      )
    }
    send({ type: 'start', seed: 2026 })
    send({ type: 'speed', speed: 3 })
    vi.advanceTimersByTime(69 * 15)
    send({ type: 'speed', speed: 0 })
    send({ type: 'analysis' })
    send({ type: 'save', slot: 0 })
    await Promise.resolve()
    const save = slot.saved!
    expect(save.closings).toHaveLength(1)
    const shops = save.world.bases.b0.businesses!
    expect(values(shops.造船所).every(Number.isFinite)).toBe(true)
    expect(values(frame!)).toEqual(values(shops.造船所))
    expect(values(analysis!.world.bases.b0.businesses!.製鋼所)).toEqual(values(shops.製鋼所))
    frame = undefined
    analysis = undefined
    send({ type: 'start', seed: 2026, save: structuredClone(save) })
    send({ type: 'analysis' })
    expect(values(frame!)).toEqual(values(shops.造船所))
    expect(values(analysis!.world.bases.b0.businesses!.製鋼所)).toEqual(values(shops.製鋼所))
  } finally {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
}, 60_000)
