import { expect, it } from 'vitest'
import {
  researchLandscape,
  learnProcedures,
  specialistScope,
  throughput,
} from './serviceMethods'
import type { Base } from './types'
it('requires funded labs, staff and power to replicate procedures', () => {
  const b = {
    damage: 0,
    stock: { energy: 1 },
    equipment: { 医療: { tools: 3 } },
    businesses: { 医療: { workers: 30 } },
    academy: { force: 1000, power: 5, active: true, spent: 0 },
  } as unknown as Base
  learnProcedures(b, '医療', 1)
  expect(throughput(b, '医療')).toBe(1)
  b.academy!.spent = 1
  learnProcedures(b, '医療', 0)
  expect(throughput(b, '医療')).toBe(1)
  learnProcedures(b, '医療', 1)
  expect(throughput(b, '医療')).toBeGreaterThan(1)
  expect(throughput(JSON.parse(JSON.stringify(b)), '医療')).toBe(
    throughput(b, '医療'),
  )
  b.stock.energy = 0
  expect(throughput(b, '医療')).toBe(1)
})
it('limits specialist bundles to qualified and solvent demand', () => {
  const b = {
    damage: 0,
    stock: { energy: 1 },
    equipment: { 情報通信: { tools: 3, procedures: 4 } },
    academy: { education: 0.5 },
  } as unknown as Base
  expect(specialistScope(b, '情報通信', 0)).toBe(1)
  expect(specialistScope(b, '情報通信', 0.5)).toBe(1.5)
  expect(specialistScope(b, '介護', 1)).toBe(1)
  b.academy!.education = 0
  expect(specialistScope(b, '情報通信', 1)).toBe(1)
})
it('reconstructs a bounded technical landscape independently of the running world', () => {
  const sectors = ['医療', '情報通信']
  const a = researchLandscape(0, sectors)
  expect(researchLandscape(0, sectors)).toEqual(a)
  expect(researchLandscape(1, sectors)).not.toEqual(a)
  expect(a.医療).not.toEqual(a.情報通信)
  expect(a.医療.speed).toBeLessThan(0.0055)
  expect(a.医療.limit).toBeGreaterThanOrEqual(8)
})
