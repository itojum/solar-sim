import { it, expect } from 'vitest'
import { coldWorld } from './index'
import { layOutBusiness } from './shapes'
import { limitPayrollGrowth, shareServiceShifts } from './labor'
import { settleCash } from './business'
import { dispute } from './employment'
import { supplies } from './services'
import type { Business } from './types'

function workplace(): Business {
  return {
    state: '稼働',
    reason: '',
    rate: 1,
    hours: 40,
    workers: 100,
    jobs: 100,
    openings: 100,
    wage: 11,
    payroll: 1000,
    turnoverTrend: 1140,
    profit: 3.2,
    reserves: 10,
    losses: 0,
    capacity: 5700,
  }
}

it('prices new contracts from service receipts after supplies rather than promising the entire gross bill', () => {
  const { bases } = coldWorld(2026)
  const original = workplace(),
    local = workplace()
  for (const x of [original, local]) {
    limitPayrollGrowth(x, 100, 10, x === local)
    expect(x.reserves).toBe(10)
    x.payroll = x.wage! * 100
    x.profit = 1140 * (1 - supplies) - x.payroll
    settleCash(bases.b0, x)
  }
  expect(original.arrears).toBeCloseTo(86.8)
  expect(local.arrears).toBe(0)
  expect(local.disbursed).toBeCloseTo(1003.2)
  expect(local.reserves).toBeCloseTo(10)
})

it('protects a payroll before stretching cash over three closes and preserves contracted wages', () => {
  const x = workplace()
  x.reserves = 1100
  x.customerFunds = 40
  x.clientCost = 20
  x.openings = 200
  limitPayrollGrowth(x, 100, 10, true)
  expect(x.wage!).toBeCloseTo(10.032)
  expect(x.openings).toBe(100)
  x.turnoverTrend = 400
  limitPayrollGrowth(x, 100, 10, true)
  expect(x.wage!).toBe(10)
  expect(x.reserves).toBe(1100)
})

it('shares only excess staffing, preserves the hourly rate and keeps a full shift offer through a save', () => {
  const x = workplace()
  x.jobs = 80
  x.openings = 64
  shareServiceShifts(x, 40)
  expect(x.hours).toBe(32)
  expect(x.wage! / x.hours!).toBeCloseTo(11 / 40)
  expect(x.workers).toBe(100)
  const copy = layOutBusiness(JSON.parse(JSON.stringify(x)))
  expect(copy.serviceOffer).toBe(11)
  expect(copy.wage).toBe(x.wage)
  expect(layOutBusiness(workplace()).serviceOffer).toBeUndefined()
})

it('keeps standby costs and arrears when a service loses all demand', () => {
  const { bases } = coldWorld(2026)
  const x = workplace()
  x.jobs = 0
  shareServiceShifts(x, 40)
  expect(x.hours).toBe(20)
  x.payroll = x.workers! * x.wage!
  x.profit = -x.payroll
  for (let i = 0; i < 3; i++) settleCash(bases.b0, x)
  expect(x.arrears).toBeCloseTo(1640)
  expect(dispute(x, 100)).toBe(6)
  expect(x.strike).toBeCloseTo(0.4)
})

it('does not shorten the hours needed to fulfil orders after a strike or skills shortage', () => {
  const x = workplace()
  x.jobs = 80
  x.strike = 0.2
  shareServiceShifts(x, 40)
  expect(x.hours).toBe(40)
  x.strike = 0
  x.trainedLimit = 70
  shareServiceShifts(x, 40)
  expect(x.hours).toBe(40)
})
