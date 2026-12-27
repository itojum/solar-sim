import { expect, it } from 'vitest'
import { settleCash } from './business'
import { investable, investmentPlan } from './investmentCash'
import type { Base, Business } from './types'

it('protects the next viable purchase and releases the hold when demand disappears', () => {
  const b = {
    dividends: 0,
    industry: 100,
    damage: 0,
    plant: {
      price: { 9: 9, 33: 1 },
      productionCost: { 9: 2 },
      made: { 9: 20 },
      stock: { 9: 0 },
      target: { 9: 30 },
    },
  } as unknown as Base
  const x = {
    state: '稼働',
    profit: 10,
    capacity: 100,
    reserves: 200,
  } as Business
  const cost = investmentPlan(b, x, 9)
  expect(cost).toBeCloseTo(11.9)
  settleCash(b, x, 0, cost)
  expect(x.reserves).toBeCloseTo(100 + cost)
  expect(b.dividends! + x.reserves).toBeCloseTo(208)
  b.plant!.stock[9] = 30
  expect(investmentPlan(b, x, 9)).toBe(0)
  settleCash(b, x)
  expect(x.reserves).toBeCloseTo(100)
})
it('protects payroll and advances without counting the cargo buffer twice', () => {
  const x = {
    reserves: 200,
    payroll: 60,
    capacity: 100,
    customerFunds: 5,
    merchantDue: 10,
    advanced: 20,
    float: 15,
  } as Business
  expect(investable(x)).toBe(105)
  x.arrears = 1
  expect(investable(x)).toBe(0)
})

it('allows routine orders below the expansion threshold and protects deposits', () => {
  const x = {
    reserves: 100,
    capacity: 400,
    payroll: 40,
    customerFunds: 25,
  } as Business
  expect(investable(x)).toBe(0)
  expect(investable(x, 'renewal')).toBe(35)
})
