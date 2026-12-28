import { expect, it } from 'vitest'
import { cooperative, splitLot } from './plots'
import { linkedIndustry } from './companyGrowth'
it('keeps non-goods rights out of production recipes', () => {
  const p = cooperative(-1)
  expect(splitLot(p, '', 'co0', 3)).toBe(true)
  expect(p.lots.map((l) => l.units)).toEqual([7, 3])
  expect(linkedIndustry(-1, 15)).toBe(false)
  expect(linkedIndustry(0, -2)).toBe(false)
})
