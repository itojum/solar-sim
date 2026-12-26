import { found } from '../sim/economy'
import { revive } from '../sim/stability'
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createWorld, step } from '../sim'
import type { Request, Response, Save } from './types'

const make = (seed: number, days = 0): Save => {
  const world = createWorld(seed)
  for (let i = 0; i < days; i++) step(world)
  return { version: 3, fraction: 0, world, series: [] }
}
const json = (value: unknown) => JSON.parse(JSON.stringify(value))
// 以前の版と同じ形で、保存領域を直接読み書きする。
async function raw<T>(work: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('solar-chronicle', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('worlds')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  const tr = db.transaction('worlds', 'readwrite')
  const req = work(tr.objectStore('worlds'))
  await new Promise((resolve) => (tr.oncomplete = resolve))
  db.close()
  return req.result
}
beforeEach(async () => {
  vi.resetModules()
  const { IDBFactory } = await import('fake-indexeddb')
  vi.stubGlobal('indexedDB', new IDBFactory())
})
afterEach(() => void vi.unstubAllGlobals())

it('fixes the world at the time of the request and lists it without opening the body', async () => {
  const { writeSave, readSlot, listSlots } = await import('./store')
  const save = make(3)
  const before = json(save)
  const writing = writeSave(2, save)
  step(save.world)
  await writing
  expect(await readSlot(2)).toEqual(before)
  expect(await readSlot(1)).toBeUndefined()
  const parse = vi.spyOn(JSON, 'parse')
  try {
    expect(await listSlots()).toEqual([
      undefined,
      undefined,
      { day: before.world.day, seed: 3, readable: true },
      undefined,
    ])
    expect(parse).not.toHaveBeenCalled()
  } finally {
    parse.mockRestore()
  }
})

it('reads saves written before headings existed and keeps their format', async () => {
  const save = make(4),
    old = json(make(5))
  delete old.world.plants
  const text = JSON.stringify(save)
  await raw((s) => s.put(text, 1))
  await raw((s) => s.put(JSON.stringify(old), 3))
  const { readSlot, listSlots } = await import('./store')
  const expected = [
    undefined,
    { day: save.world.day, seed: 4, readable: true },
    undefined,
    { day: old.world.day, seed: 5, readable: false },
  ]
  expect(await listSlots()).toEqual(expected)
  expect(await raw((s) => s.get('head:1'))).toEqual(expected[1])
  expect(await listSlots()).toEqual(expected)
  expect(await raw((s) => s.get(1))).toBe(text)
  expect(await readSlot(1)).toEqual(json(save))
})

async function start() {
  const messages: Response[] = []
  vi.stubGlobal('postMessage', (m: Response) =>
    messages.push(structuredClone(m)),
  )
  vi.stubGlobal('onmessage', undefined)
  await import('./run')
  const send = (data: Request) =>
    (globalThis.onmessage as (e: MessageEvent) => void)(
      new MessageEvent('message', { data }),
    )
  const reply = async (type: Response['type']) => {
    await vi.waitFor(() =>
      expect(messages.some((m) => m.type === type)).toBe(true),
    )
    return messages.splice(
      messages.findIndex((m) => m.type === type),
      1,
    )[0]
  }
  return { messages, send, reply }
}

// 20都市の世界を2つ進め、全状態を照合する。CIで5秒を超えることがある。
it.each([false, true])(
  'saves and reloads a slot inside the worker, keeps the speed and continues the same history (random nations %s)',
  async (randomNations) => {
    const { messages, send, reply } = await start()
    send({ type: 'start', seed: 6, randomNations })
    send({ type: 'save', slot: 1 })
    expect(await reply('saved')).toEqual({
      type: 'saved',
      slot: 1,
      success: true,
    })
    send({ type: 'start', seed: 7 })
    send({ type: 'speed', speed: 1 })
    messages.length = 0
    send({ type: 'load', slot: 1 })
    try {
      expect(await reply('loaded')).toEqual({ type: 'loaded', success: true })
      const frame = messages.findLast((m) => m.type === 'frame')
      if (frame?.type !== 'frame') throw Error('frame')
      expect(frame.world.seed).toBe(6)
      expect(frame.world.randomNations).toBe(randomNations)
      expect(frame.speed).toBe(1)
    } finally {
      send({ type: 'speed', speed: 0 })
    }
    const { readSlot } = await import('./store')
    const direct = createWorld(6, randomNations),
      resumed = (await readSlot(1))!.world
    for (let i = 0; i < 60; i++) {
      step(direct)
      step(resumed)
    }
    expect(json(resumed)).toEqual(json(direct))
  },
  15_000,
)

it('keeps the current world when a slot is empty or another world starts first', async () => {
  const { messages, send, reply } = await start()
  send({ type: 'start', seed: 6 })
  send({ type: 'save', slot: 1 })
  await reply('saved')
  messages.length = 0
  send({ type: 'load', slot: 2 })
  expect(await reply('loaded')).toEqual({ type: 'loaded', success: false })
  expect(messages).toEqual([])
  send({ type: 'load', slot: 1 })
  send({ type: 'start', seed: 8 })
  send({ type: 'slots' })
  await reply('slots')
  expect(messages.map((m) => m.type === 'frame' && m.world.seed)).toEqual([8])
})

it('reports a storage failure instead of staying silent', async () => {
  vi.stubGlobal('indexedDB', {
    open() {
      throw new Error('blocked')
    },
  })
  const { send, reply } = await start()
  send({ type: 'start', seed: 6 })
  send({ type: 'save', slot: 0 })
  expect(await reply('saved')).toEqual({
    type: 'saved',
    slot: 0,
    success: false,
  })
  send({ type: 'slots' })
  expect(await reply('slots')).toEqual({ type: 'slots' })
})

it('preserves a reopened settlement awaiting its first market closing across a save and reload', async () => {
  const { send, reply } = await start()
  const save = make(0, 30)
  const w = save.world
  const town = found(w, w.factions.f0, 'colony', 'moon', '再入植', 1000)
  town.status = 'abandoned'
  delete town.plant
  delete town.meter
  revive(w, town)
  save.preserveAccounts = true
  const direct = structuredClone(w)
  send({ type: 'start', seed: 0, save: json(save) })
  send({ type: 'save', slot: 1 })
  await reply('saved')
  const { readSlot } = await import('./store')
  const restored = (await readSlot(1))!
  expect(restored.preserveAccounts).toBe(true)
  expect(restored.world.bases[town.id].plant).toBeUndefined()
  for (let day = 0; day < 60; day++) {
    step(direct)
    step(restored.world)
  }
  expect(restored.world.bases[town.id].plant).toBeDefined()
  expect(json(restored.world)).toEqual(json(direct))
})
