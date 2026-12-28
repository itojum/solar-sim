import { expect, it } from 'vitest'
import { householdIndex } from './householdIndex'
import type { World } from './types'

it('weights real service quotes, rent and legacy fallbacks by residents', () => {
  const w = {
    bases: {
      a: {
        bodyId: 'earth',
        accounts: { residents: 3, cpi: 100 },
        housing: { rent: 0.016 },
        serviceMarket: { 医療: { price: 4, quality: 2 } },
      },
      b: { bodyId: 'moon', accounts: { residents: 1, cpi: 120 } },
    },
    serviceBasePrices: [1],
  } as unknown as World
  expect(householdIndex(w, true)?.broad).toBeCloseTo(120)
  expect(householdIndex(w)?.broad).toBeCloseTo(126.6)
  expect(householdIndex(w)?.goods).toBe(105)
})
