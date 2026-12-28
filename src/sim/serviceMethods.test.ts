import { expect, it } from 'vitest'
import { learnProcedures, throughput } from './serviceMethods'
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
