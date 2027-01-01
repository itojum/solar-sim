import { companyValues, reviewManagement, companyAxes, companyPosition, companyKeys } from './companyValues'
import type { Company } from './companies'
import { expect, it } from 'vitest'
import { cooperative, productionShare, refreshCapacity, splitLot } from './plots'
import { adjustPower, modeCapacity, powerRatio, powerShare, chooseMethod } from './operatorMode'

it('keeps lot weights when a running workshop changes modes', () => {
  const p = cooperative(15)
  expect(splitLot(p, '', 'a', 3)).toBe(true)
  const [, a] = p.lots
  expect(modeCapacity(p)).toBe(1)
  a.method = '省電力'
  a.weight = 3.25
  const slow = 3.25 * 0.8
  expect(modeCapacity(p)).toBe((7 + slow) / 10)
  expect(productionShare(p, a)).toBe(slow / (7 + slow))
  expect(powerRatio(p)).toBe(1 - (0.15 * slow) / (7 + slow))
  expect(powerShare(p, a)).toBe(0.85 / powerRatio(p))
  a.method = '標準'
  expect(powerShare(p, a)).toBe(1)
  expect(modeCapacity(p)).toBe(1.025)
  expect(powerRatio(p)).toBe(1)
  a.stopped = true
  expect(modeCapacity(p)).toBe(0.7)
})

it('shares one physical order across operators with different energy costs', () => {
  const p = cooperative(15)
  splitLot(p, '', 'a', 2)
  splitLot(p, '', 'b', 2)
  const [coop, a, b] = p.lots
  a.result = -1
  b.result = 2
  const values = { expansion: 50, diversity: 50, caution: 50, horizon: 50, sharing: 50, publicGood: 50 }
  for (const lot of p.lots) lot.method = chooseMethod(values, lot, 0, 0)
  expect(p.lots.map(l => l.method)).toEqual(['標準', '省電力', '標準'])
  expect(modeCapacity(p)).toBeCloseTo(0.96)
  expect(productionShare(p, a)).toBeCloseTo(1.6 / 9.6)
  expect(powerRatio(p)).toBeCloseTo((8 + 1.6 * 0.85) / 9.6)
  const original: [number, number][] = [[2, 10], [5, 3]]
  const recipe = adjustPower(original, powerRatio(p))
  expect(recipe[0][1]).toBeCloseTo(9.75)
  expect(original[0][1]).toBe(10)
  expect(recipe[1][1]).toBe(3)
  expect(p.lots.reduce((sum, l) => sum + productionShare(p, l) * powerShare(p, l), 0)).toBeCloseTo(1)
  expect(powerRatio(JSON.parse(JSON.stringify(p)))).toBe(powerRatio(p))
  a.stopped = true
  refreshCapacity(p)
  expect(modeCapacity(p)).toBeCloseTo(0.8)
  expect(powerRatio(p)).toBe(1)
  coop.result = -1
  coop.method = chooseMethod(values, coop, 1, 0)
  expect(coop.method).toBe('省電力')
  expect(chooseMethod({ ...values, horizon: 95 }, coop, 1, 1)).toBe('標準')
  expect(chooseMethod({ ...values, horizon: 15 }, coop, 1, 1)).toBe('省電力')
})

it('retains company culture across saved annual reviews and replaces management after losses', () => {
  for (const [low, high] of Object.values(companyAxes)) {
    expect(low.length).toBe(2)
    expect(high.length).toBe(2)
  }
  const f = {
    id: 'co1', founded: 0,
    reports: { flows: Array.from({length:12}, () => [20, 5, 5, 0]) },
  } as unknown as Company
  const initial = companyValues(1, f.id)
  reviewManagement(1, 360, f)
  expect(f.values!.expansion).toBeGreaterThan(initial.expansion)
  expect(f.values!.caution).toBeLessThan(initial.caution)
  const profitableCaution = f.values!.caution
  for (const row of f.reports!.flows) row[2] = -5
  for (const day of [720,1080]) reviewManagement(1, day, f)
  expect(f.management!.generation).toBe(1)
  expect(f.values!.caution).toBeGreaterThan(profitableCaution)
  const saved = JSON.parse(JSON.stringify(f))
  reviewManagement(1, 1440, f)
  reviewManagement(1, 1440, saved)
  expect(f.management!.generation).toBe(2)
  expect(saved).toEqual(f)
})

it('places innovation on the left without changing the stored traits', () => {
  const v = { expansion: 90, diversity: 80, caution: 30, horizon: 60, sharing: 40, publicGood: 30 }
  expect(companyKeys.map(key => companyPosition(v, key))).toEqual([10, 20, 30, 40, 60, 70])
  expect(companyKeys.map(key => companyAxes[key][0])).toEqual(['拡張', '多角', '挑戦', '長期', '還元', '公益'])
  expect(companyKeys.map(key => companyAxes[key][1])).toEqual(['維持', '専業', '慎重', '短期', '蓄積', '営利'])
})
