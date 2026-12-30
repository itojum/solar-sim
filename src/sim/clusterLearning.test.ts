import { expect, it } from 'vitest'
import { applyLearning, learningSiteWords, prepareLearning } from './clusterLearning'
import type { Base } from './types'
import { normal } from './products'

it('returns each site’s learning to its own installed equipment when a monthly buffer is reused', () => {
  const a = {
    factories: ['製鋼所', '酸素プラント', '医薬品工場'],
    industry: 180,
    plant: {},
    equipment: {
      製鋼所: { cluster: 0.3 },
      酸素プラント: { cluster: 0.2 },
      医薬品工場: { cluster: 0.1 },
    },
  } as unknown as Base
  const b = structuredClone(a)
  b.industry = 20
  b.equipment!.製鋼所.cluster = 0.7
  delete b.equipment!.医薬品工場
  const data = new Float64Array(2 * learningSiteWords).fill(NaN)
  prepareLearning([a, b], normal, data)
  expect(Array.from(data.subarray(0, 8))).toEqual([2, 180, 15, normal[15], 0.3, 28, normal[28], 0.1])
  const second = data.subarray(learningSiteWords)
  expect(Array.from(second.subarray(0, 5))).toEqual([1, 20, 15, normal[15], 0.7])
  data[4] = 0.32
  data[7] = 0.11
  second[4] = 0.69
  applyLearning([a, b], data)
  expect(a.equipment!.製鋼所.cluster).toBe(0.32)
  expect(a.equipment!.医薬品工場.cluster).toBe(0.11)
  expect(a.equipment!.酸素プラント.cluster).toBe(0.2)
  expect(b.equipment!.製鋼所.cluster).toBe(0.69)
  expect(b.equipment!.医薬品工場).toBeUndefined()

  a.factories = []
  b.factories = ['酸素プラント']
  prepareLearning([b, a], normal, data)
  expect(data[0]).toBe(0)
  expect(second[0]).toBe(0)
  applyLearning([b, a], data)
  expect(a.equipment!.製鋼所.cluster).toBe(0.32)
  expect(b.equipment!.製鋼所.cluster).toBe(0.69)
})
