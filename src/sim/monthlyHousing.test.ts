import { expect, it } from 'vitest'
import { applyHomeOrder, applyHousing, housingWords, prepareHousing } from './monthlyHousing'
import { dwelling } from './building'
import { material } from './materialId'
import type { Base } from './types'

it('adds housing payments to current bills and posts the actual district warehouse draw', () => {
  const a = {
    kind: 'city',
    plant: { stock: [], used: [], privateOrders: 1 },
    housing: { condition: 0.7 },
    households: { groups: [{ savings: 9, spent: 4 }, { savings: 1, spent: 2 }] },
    infrastructure: { worksPaid: 2 },
  } as unknown as Base
  const b = structuredClone(a)
  b.blockade = 'f1'
  b.housing!.condition = 0.8
  const sites = [a, b]
  const mock = {
    allocate: (size: number) => new Float64Array(size).fill(NaN),
  } as unknown as Parameters<typeof prepareHousing>[2]
  const data = prepareHousing(sites, undefined, mock)
  expect(data.length).toBe(housingWords(1, 2, 2))
  expect(data[0]).toBe(dwelling)
  expect(Array.from(data.subarray(1, 3))).toEqual([2, 0.7])
  expect(Array.from(data.subarray(6, 8))).toEqual([0, 0.8])
  expect(Array.from(data.subarray(11))).toEqual([9, 4, 1, 2])

  // Equipment bills were posted after the arena was filled. The second
  // site has no home purchase but supplied material to the first.
  a.plant!.privateOrders = 7
  a.infrastructure!.worksPaid = 11
  data.set([0.701, 0, 1.5, 0.5], 2)
  data.set([0.8 - 1 / 600, 3.25, 3.75, 0], 7)
  data[11] = 8.5
  applyHousing(data, sites)
  expect(a.plant!.privateOrders).toBe(7.5)
  expect(a.infrastructure!.worksPaid).toBe(11.5)
  expect(a.housing!.condition).toBe(0.701)
  expect(a.households!.groups.map(g => g.savings)).toEqual([8.5, 1])
  expect(b.households!.groups.map(g => g.savings)).toEqual([9, 1])
  expect(b.housing!.condition).toBe(0.8 - 1 / 600)
  expect(b.plant!.stock[material]).toBe(3.25)
  expect(b.plant!.used[material]).toBe(3.75)
  expect(b.plant!.privateOrders).toBe(1)
  expect(b.infrastructure!.worksPaid).toBe(2)
})

it('工事代金と建材消費を保持し、見積量が残らなければ記帳しない', () => {
  const b = {
    kind: 'city',
    plant: { stock: [], used: [], privateOrders: 7 },
    households: { groups: [{ savings: 30, spent: 10 }] },
    housing: { condition: 0.7 },
  } as unknown as Base
  const p = b.plant!
  p.stock[material] = 2
  p.used[material] = 7
  const data = new Float64Array([dwelling, 1, 0.75, 0.5, 3, 2, 28, 10])
  const before = structuredClone(b)
  expect(applyHomeOrder(data, b, 0, 6)).toBe(false)
  expect(b).toStrictEqual(before)
  p.stock[material] = 4
  expect(applyHomeOrder(data, b, 0, 6)).toBe(true)
  expect([p.stock[material], p.used[material], p.privateOrders]).toEqual([3.5, 7.5, 9])
  expect(b.households!.groups[0].savings).toBe(28)
  expect(b.housing!.condition).toBe(0.75)
})
