import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { newHouseholds } from './households'
import { payHomes, payUtility } from './monthlyWorks'
import type { Business } from './types'

it('最後の世帯が引き出した後は住宅工事の古い負担額をどの世帯にも使わない', () => {
  const w = coldWorld(0)
  const b = w.bases.b0
  b.households = newHouseholds()
  const groups = b.households.groups
  const row = new Float64Array(25 + groups.length * 4)
  row[3] = groups.length
  row[4] = 9
  row[12] = 1
  row[13] = 2
  row[21] = 10
  row[22] = 8
  for (const [i, g] of groups.entries()) {
    g.savings = i < 2 ? 40 : 0
    g.spent = 0
    row.set([g.savings, 0, 1, i < 2 ? 1 : 0], 25 + 4 * i)
  }
  const last = groups.at(-1)!
  expect(payHomes(b, row, 10, 7)).toBeUndefined()
  last.savings++
  expect(payHomes(b, row, 10, 9)).toBeUndefined()
  expect(groups[0].savings).toBe(40)
  last.savings--
  expect(payHomes(b, row, 10, 9)).toEqual({ own: 2, loan: 8 })
  expect(groups.slice(0, 2).map(g => g.savings)).toEqual([39, 39])
  expect(payHomes(b, row, 10, 9)).toBeUndefined()
})

it('設備投資の審査後に融資や操業状況が変わると再投資を記帳しない', () => {
  const shop = { reserves: 16, capacity: 0, state: '稼働' } as Business
  const row = new Float64Array(29)
  row[3] = 1
  row[13] = 4
  row[21] = 10
  row[22] = 6
  row.set([16, 0, 1, 4], 25)
  expect(payUtility(shop, row, 10, 5)).toBeUndefined()
  shop.state = '休止'
  expect(payUtility(shop, row, 10, 6)).toBeUndefined()
  expect(shop.reinvested).toBeUndefined()
  shop.state = '稼働'
  expect(payUtility(shop, row, 10, 6)).toBe(4)
  expect([shop.reserves, shop.reinvested]).toEqual([12, 4])
  expect(payUtility(shop, row, 10, 6)).toBeUndefined()
})
