import { expect, it, onTestFinished, vi } from 'vitest'
import { layOutBusiness } from './shapes'
import { WorkplaceColumns, closedState, prepareLevels, workplaceRow } from './workplaceColumns'
import { WorkplaceIndex, type WorkplaceSlot } from './workplaceIndex'
import type { Base, Business } from './types'
import type { Equipment } from './methods'

function slot(id: number, generation = 1): WorkplaceSlot {
  const shop = {
    workers: 8.75,
    state: '稼働',
    reason: '需要',
    openings: 0,
    trainedLimit: undefined,
  } as Business
  const levels = { automation: 2 } as Equipment['levels']
  return { id, name: '農場', shop, levels, generation }
}

it.each([true, false])(
  'keeps old APIs and column views on the same page across growth (shared %s)',
  (shared) => {
    vi.stubGlobal('crossOriginIsolated', shared)
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const store = new WorkplaceColumns()
    const row = slot(0)
    const shop = row.shop!,
      levels = row.levels!
    const initial = structuredClone(shop)
    const a = store.columns
    const { buffer, capacity } = store.page
    expect(buffer instanceof SharedArrayBuffer).toBe(shared)
    store.bind(row)
    expect(a.state[0]).toBe(1)
    expect(a.workers[0]).toBe(8.75)
    expect(a.openings[0]).toBe(0)
    expect(a.trainedLimit[0]).toBe(Infinity)
    expect(a.automation[0]).toBe(2)
    expect(structuredClone(shop)).toStrictEqual(initial)
    expect(JSON.stringify(shop)).toBe(JSON.stringify(initial))
    expect(Object.keys(shop)).toEqual(Object.keys(initial))
    const next = slot(capacity)
    store.bind(next)
    expect(store.page.buffer).not.toBe(buffer)
    expect(store.page.buffer instanceof SharedArrayBuffer).toBe(shared)
    expect(a).toBe(store.columns)
    expect(Object.getOwnPropertyDescriptor(shop, 'workers')?.get).toBe(
      Object.getOwnPropertyDescriptor(next.shop!, 'workers')?.get,
    )
    shop.state = '閉鎖'
    shop.trainedLimit = Infinity
    shop.openings = undefined
    shop.workers = 0
    levels.automation = 10
    expect(a.state[0]).toBe(closedState)
    expect(a.workers[0]).toBe(0)
    expect(a.automation[0]).toBe(10)
    expect(shop.openings).toBeUndefined()
    expect(shop.trainedLimit).toBe(Infinity)
    a.state[0] = 2
    a.workers[0] = 3.25
    a.automation[0] = 7
    expect(shop.state).toBe('減産')
    expect(shop.workers).toBe(3.25)
    expect(levels.automation).toBe(7)
    expect(next.shop!.workers).toBe(8.75)
    const saved = structuredClone(shop)
    store.release(row)
    expect(shop).toStrictEqual(saved)
    expect(Object.getOwnPropertyDescriptor(shop, 'workers')).toMatchObject({
      value: 3.25,
      writable: true,
    })
    expect(a.generation[0]).toBe(0)
    expect(levels.automation).toBe(7)
  },
)

it('preserves absent fields on old saves and adds them in write order', () => {
  const store = new WorkplaceColumns()
  const shop = { state: '休止' } as Business
  const row = { name: '農場', id: 1, generation: 1, shop }
  store.bind(row)
  expect(store.columns.automation[1]).toBe(0)
  expect(structuredClone(shop)).toStrictEqual({ state: '休止' })
  shop.openings = 4
  shop.workers = 0
  expect(Object.keys(shop)).toEqual(['state', 'openings', 'workers'])
  expect(store.columns.openings[1]).toBe(4)
  store.release(row)
  expect(shop).toStrictEqual({ state: '休止', openings: 4, workers: 0 })
})

it('detaches replaced workers and equipment levels and ignores an obsolete release', () => {
  const store = new WorkplaceColumns()
  const index = new WorkplaceIndex()
  const old = slot(0),
    fresh = slot(1)
  const base = {} as Base
  base.businesses = { farm: old.shop! }
  base.equipment = { farm: { levels: old.levels! } as Equipment }
  const reconcile = () => index.reconcile([base], store)[0]
  const first = reconcile().sites[0]
  old.shop!.workers = 12
  old.levels!.automation = 3
  base.equipment!.farm.levels = fresh.levels!
  base.businesses!.farm = fresh.shop!
  const second = reconcile().sites[0]
  expect(first.id).toBe(second.id)
  expect(first.generation).not.toBe(second.generation)
  store.release(first)
  expect(store.columns.generation[second.id]).toBe(second.generation)
  expect(old.shop!.workers).toBe(12)
  expect(old.levels!.automation).toBe(3)
  old.shop!.workers = 99
  old.levels!.automation = 9
  expect(store.columns.workers[second.id]).toBe(8.75)
  expect(store.columns.automation[second.id]).toBe(2)
  delete base.businesses!.farm
  const machine = reconcile().machines[0]
  expect(store.columns.workers[machine.id]).toBe(0)
  expect(store.columns.trainedLimit[machine.id]).toBe(Infinity)
  expect(store.columns.automation[machine.id]).toBe(2)
})

it('moves provisional columns into the shared row without changing save order', () => {
  const store = new WorkplaceColumns()
  const fixture = slot(13)
  const shop = layOutBusiness(fixture.shop)
  const levels = prepareLevels(fixture.levels!)
  const row = { ...fixture, shop, levels }
  const keys = Object.keys(shop)
  const initial = JSON.stringify({ shop, levels })
  const accessor = Object.getOwnPropertyDescriptor(shop, 'workers')!.get
  expect(accessor).toBeTypeOf('function')
  expect(workplaceRow(shop)!.columns).not.toBe(store.columns)
  store.bind(row)
  expect(workplaceRow(shop)!.columns).toBe(store.columns)
  expect(Object.getOwnPropertyDescriptor(shop, 'workers')!.get).toBe(accessor)
  expect(Object.keys(shop)).toEqual(keys)
  expect(JSON.stringify({ shop, levels })).toBe(initial)
  shop.workers = 12.25
  levels.automation = 8
  expect(store.columns.workers[row.id]).toBe(12.25)
  expect(store.columns.automation[row.id]).toBe(8)
  store.release(row)
  expect(workplaceRow(shop)!.columns).not.toBe(store.columns)
  expect(Object.getOwnPropertyDescriptor(shop, 'workers')!.get).toBe(accessor)
  store.bind({ ...row, generation: 2 })
  expect(shop.workers).toBe(12.25)
  expect(levels.automation).toBe(8)
})
