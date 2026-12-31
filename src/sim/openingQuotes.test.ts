import { expect, it } from 'vitest'
import { createWorld } from './index'
import { regionalGdp, coveredGdp } from './regionalGdp.fixture'
import { closeOccupations, occupations, publicAssignments } from './occupations'

it.each([2026, 0, 1, 3])(
  'opens regional nominal shares within ten percent with balanced occupation books (%i)',
  (seed) => {
    const w = createWorld(seed)
    const earth = w.bodyAccounts!.earth.gdp
    for (const f of Object.values(w.factions)) {
      const region = f.region!
      const target = regionalGdp[region] / coveredGdp
      const actual = f.accounts!.gdp / earth
      expect(Math.abs(actual / target - 1), region).toBeLessThanOrEqual(0.1)
    }
    for (const b of Object.values(w.bases)) {
      if (b.kind !== 'city') continue
      const o = b.occupations!
      expect(Array.from(o.employed).reduce((sum, n) => sum + n, 0)).toBe(b.labor!.employed)
    }
  },
)
it('competes for seconded staff against paid local jobs without double counting wages', () => {
  const b = createWorld(2026).bases.b0
  const o = b.occupations!
  const total = (a: ArrayLike<number>) => Array.from(a).reduce((sum, n) => sum + n, 0)
  publicAssignments(b, 0, 0)
  closeOccupations(b)
  const jobs = total(o.employed),
    wages = total(o.wages)
  const clerks = occupations.indexOf('事務職員'),
    civil = occupations.indexOf('公務員')
  const count = o.employed[clerks]
  publicAssignments(b, o.wages[clerks], 0)
  closeOccupations(b)
  expect(o.employed[civil]).toBeGreaterThan(0)
  expect(o.employed[civil]).toBeLessThanOrEqual(Math.floor(count / 2))
  expect(o.employed[civil] + o.employed[clerks]).toBe(count)
  expect(total(o.employed)).toBe(jobs)
  expect(total(o.wages)).toBeCloseTo(wages, 4)
})
