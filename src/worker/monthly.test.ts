import { expect, it } from 'vitest'
import {
  closeRegions,
  regionalBooks,
  regionalStride,
} from '../sim/regionalBooks'
import { type Business } from '../sim/types'
import { createWorld, step } from '../sim'
import { Monthly, transfers, type MonthlyPacket } from './monthly'

function fixture() {
  const queue: MonthlyPacket[] = []
  let stopped = false
  const worker = {
    postMessage(data: MonthlyPacket, transfer: Transferable[]) {
      queue.push(structuredClone(data, { transfer }))
    },
    terminate() {
      stopped = true
    },
  } as Worker
  const monthly = new Monthly(worker)
  function reply() {
    const data = queue.shift()!
    closeRegions(data.page)
    worker.onmessage!(
      new MessageEvent('message', {
        data: structuredClone(data, { transfer: transfers(data.page) }),
      }),
    )
  }
  return { monthly, queue, worker, reply, stopped: () => stopped }
}

it('preserves the entire world and sends only one page per populated month', () => {
  const { monthly, queue, reply } = fixture()
  const world = createWorld(2026)
  const reference = structuredClone(world)
  for (let day = 0; day < 90; day++) {
    const slot = day % 30
    monthly.advance(slot, () => step(world))
    step(reference)
    if (slot === 28 && day >= 30) {
      expect(queue).toHaveLength(1)
      expect(queue[0].page.count).toBeGreaterThan(0)
      reply()
    }
    if (slot === 29)
      expect(JSON.stringify(world) === JSON.stringify(reference)).toBe(true)
  }
  expect(queue).toHaveLength(0)
  expect(regionalBooks).toBeUndefined()
}, 30000)

it('reuses only matching prefixes and preserves zero and missing sales', () => {
  const { monthly, reply } = fixture()
  const a = { profit: 2 ** 54, losses: 4 } as Business
  const b = { profit: 1, revenue: 0, losses: 2 } as Business
  monthly.advance(29, () => {
    regionalBooks!.post(a, true)
    regionalBooks!.post(b, false)
  })
  monthly.advance(0, () => {})
  reply()
  monthly.advance(29, () => {
    const book = regionalBooks!
    expect(book.start(a)).toBe(0)
    expect(book.valid(0, a, true)).toBe(true)
    expect(book.valid(regionalStride, b, false)).toBe(true)
    expect(book.prior.packet.data[16]).toBe(0)
    expect(book.prior.packet.data[regionalStride + 16]).toBe(1)
    expect(book.prior.packet.data[regionalStride + 15]).toBe(2)
    b.revenue = undefined
    expect(book.valid(regionalStride, b, false)).toBe(false)
  })
})

it('discards late results, ignores stale sequences and falls back on worker failure', () => {
  const { monthly, queue, worker, reply, stopped } = fixture()
  const x = { profit: 2, losses: 0 } as Business
  const record = () => regionalBooks!.post(x, true)
  monthly.advance(29, record)
  monthly.advance(0, () => {})
  monthly.advance(29, () => {
    expect(regionalBooks!.start(x)).toBe(-1)
    record()
  })
  reply()
  monthly.advance(0, () => {})
  expect(queue[0].seq).toBe(2)
  worker.onmessage!(new MessageEvent('message', { data: { seq: 1 } }))
  reply()
  monthly.advance(29, () => expect(regionalBooks!.start(x)).toBe(0))
  worker.onmessageerror!(new MessageEvent('messageerror'))
  expect(stopped()).toBe(true)
  monthly.advance(29, () => expect(regionalBooks).toBeUndefined())
})

it('checks price, availability and actual output independently', () => {
  const { monthly, reply } = fixture()
  const shop = {} as Business
  monthly.advance(29, () => {
    const book = regionalBooks!
    const row = book.factory(shop, 5, 4, 3, 10, 2)
    expect(book.materials(row, 6, 100, 14, 3)).toBeUndefined()
  })
  monthly.advance(0, () => {})
  reply()
  monthly.advance(29, () => {
    const book = regionalBooks!
    const row = book.factory(shop, 5, 4, 3, 10, 2)
    expect(row.fixed).toBe(4 * 3 * 10 * 0.012 * 2)
    expect(book.materials(row, 6, 100, 14, 3)).toEqual({
      materials: 144,
      batch: 84,
      made: 18,
    })
    expect(book.materials(row, 6, 100, 15, 3)).toEqual({
      materials: undefined,
      batch: undefined,
      made: 18,
    })
    expect(book.materials(row, 6, 100, 14, 0)?.made).toBeUndefined()
    expect(book.factory(shop, 5, 4, 3, 11, 2).fixed).toBeUndefined()
  })
})
