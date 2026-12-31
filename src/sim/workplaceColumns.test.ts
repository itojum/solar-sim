import { expect, it, onTestFinished, vi } from 'vitest'
import { layOutBusiness } from './shapes'
import { exportShop } from './branchLedger'
import {
  WorkplaceColumns,
  adjustWorkers,
  automation,
  closedState,
  exportEquipment,
  level,
  openings,
  setAutomation,
  setOpenings,
  setState,
  setTrainedLimit,
  setWorkers,
  setPay,
  postPayroll,
  state,
  trainedLimit,
  workers,
  workplaceRow,
} from './workplaceColumns'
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
  'keeps live values only in columns across growth (shared %s)',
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
    expect(structuredClone(exportShop(shop))).toStrictEqual(initial)
    expect(JSON.stringify(exportShop(shop))).toBe(JSON.stringify(initial))
    expect(Object.keys(shop)).toEqual(Object.keys(initial))
    const next = slot(capacity)
    store.bind(next)
    expect(store.page.buffer).not.toBe(buffer)
    expect(store.page.buffer instanceof SharedArrayBuffer).toBe(shared)
    expect(a).toBe(store.columns)
    for (const key of ['state', 'workers', 'openings', 'trainedLimit']) {
      expect(Object.getOwnPropertyDescriptor(shop, key)).toMatchObject({
        value: undefined,
        writable: true,
      })
    }
    expect(Object.getOwnPropertyDescriptor(levels, 'automation')).toMatchObject({
      value: undefined,
      writable: true,
    })
    setState(shop, '閉鎖')
    setTrainedLimit(shop, Infinity)
    setOpenings(shop, undefined)
    setWorkers(shop, 0)
    setAutomation(levels, 10)
    expect(a.state[0]).toBe(closedState)
    expect(a.workers[0]).toBe(0)
    expect(a.automation[0]).toBe(10)
    expect(openings(shop)).toBeUndefined()
    expect(trainedLimit(shop)).toBe(Infinity)
    a.state[0] = 2
    a.workers[0] = 3.25
    a.automation[0] = 7
    expect(state(shop)).toBe('減産')
    expect(workers(shop)).toBe(3.25)
    expect(automation(levels)).toBe(7)
    expect(workers(next.shop)).toBe(8.75)
    const saved = structuredClone(exportShop(shop))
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
  expect(structuredClone(exportShop(shop))).toStrictEqual({ state: '休止' })
  expect(workers(shop)).toBeUndefined()
  expect(trainedLimit(shop)).toBeUndefined()
  setOpenings(shop, 4)
  setWorkers(shop, 0)
  expect(workers(shop)).toBe(0)
  expect(Object.keys(exportShop(shop))).toEqual(['state', 'openings', 'workers'])
  expect(store.columns.openings[1]).toBe(4)
  store.release(row)
  expect(shop).toStrictEqual({ state: '休止', openings: 4, workers: 0 })
})

it('keeps missing automation distinct from zero through export and release', () => {
  const store = new WorkplaceColumns()
  const levels = {} as Equipment['levels']
  const gear = { levels } as Equipment
  const row = { name: '農場', id: 3, generation: 1, gear, levels }
  store.bind(row)
  expect(automation(levels)).toBeUndefined()
  expect(exportEquipment(gear).levels).toStrictEqual({})
  setAutomation(levels, 0)
  expect(exportEquipment(gear).levels).toStrictEqual({ automation: 0 })
  setAutomation(levels, undefined)
  expect(automation(levels)).toBeUndefined()
  expect(JSON.stringify(exportEquipment(gear).levels)).toBe('{}')
  store.release(row)
  expect(levels.automation).toBeUndefined()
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
  setWorkers(old.shop!, 12)
  setAutomation(old.levels!, 3)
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

it('moves an unregistered workplace into the shared row without changing save order', () => {
  const store = new WorkplaceColumns()
  const fixture = slot(13)
  const shop = layOutBusiness(fixture.shop)
  const levels = fixture.levels!
  const gear = { levels } as Equipment
  const row = { ...fixture, shop, gear, levels }
  const keys = Object.keys(shop)
  const save = () => JSON.stringify({ shop: exportShop(shop), gear: exportEquipment(gear) })
  expect(workplaceRow(shop)).toBeUndefined()
  expect(exportShop(shop)).toBe(shop)
  expect(exportEquipment(gear)).toBe(gear)
  setWorkers(shop, 10)
  adjustWorkers(shop, 0.25)
  setAutomation(levels, 4)
  expect(shop.workers).toBe(10.25)
  expect(levels.automation).toBe(4)
  const initial = save()
  store.bind(row)
  expect(workplaceRow(shop)!.columns).toBe(store.columns)
  expect(Object.keys(shop)).toEqual(keys)
  expect(save()).toBe(initial)
  adjustWorkers(shop, 2)
  setAutomation(levels, 8)
  expect(store.columns.workers[row.id]).toBe(12.25)
  expect(store.columns.automation[row.id]).toBe(8)
  expect(exportShop(shop).workers).toBe(12.25)
  expect(exportEquipment(gear).levels.automation).toBe(8)
  expect(level(levels, 'automation')).toBe(8)
  expect(shop.workers).toBeUndefined()
  expect(levels.automation).toBeUndefined()
  const updated = save()
  store.release(row)
  expect(workplaceRow(shop)).toBeUndefined()
  expect(shop.workers).toBe(12.25)
  expect(levels.automation).toBe(8)
  expect(save()).toBe(updated)
  store.bind({ ...row, generation: 2 })
  expect(workers(shop)).toBe(12.25)
  expect(automation(levels)).toBe(8)
  expect(save()).toBe(updated)
})

it('uses one employment balance through hiring, settlement, growth and reuse', () => {
  const storage = new WorkplaceColumns()
  const site = slot(0)
  const shop = site.shop!
  const fields = [
    'wage', 'payroll', 'specialists', 'serviceOffer', 'hours', 'jobs',
    'disbursed', 'departures', 'hired', 'dismissed', 'mobilityFraction',
    'exitRemainder', 'quitRemainder', 'quits', 'strike',
  ] as const
  for (const [i, key] of fields.entries()) shop[key] = i / 2
  const saved = structuredClone(shop)
  storage.bind(site)
  storage.bind(slot(storage.page.capacity))
  expect(exportShop(shop)).toStrictEqual(saved)
  for (const [i, key] of fields.entries()) {
    expect(shop[key]).toBeUndefined()
    expect(storage.columns[key][0]).toBe(i / 2)
    setPay(shop, key, undefined)
    expect(exportShop(shop)[key]).toBeUndefined()
  }
  postPayroll(shop, 3.25, workplaceRow(shop))
  setPay(shop, 'disbursed', 0)
  storage.columns.payroll[0] = 7
  expect(exportShop(shop)).toMatchObject({ payroll: 7, disbursed: 0 })
  storage.release(site)
  expect(shop).toMatchObject({ payroll: 7, disbursed: 0 })
  const next = slot(0, 2)
  storage.bind(next)
  for (const key of fields) {
    expect(storage.columns[key][0]).toBe(0)
    expect(Object.hasOwn(exportShop(next.shop!), key)).toBe(false)
  }
})
