import { expect, it } from 'vitest'
import { createWorld } from './index'
import { settleCash } from './business'
import { payrollVariance } from './costing'
import { financePurchase, lendingRoom, openBank } from './credit'
import { dismiss } from './employment'
import { takeOre } from './warehouse'
import type { Business } from './types'

it('cannot spend the same bank liquidity or the same warehouse lot twice', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  const other = { ...b, id: 'other' }
  const bank = f.bank = openBank()
  bank.cash = 10
  bank.equity = 100
  bank.loans = 90
  if (f.budget?.finance) f.budget.finance.cash = 0
  expect(lendingRoom(f)).toBe(10)
  expect(financePurchase(f, b, 7, undefined, () => financePurchase(f, other, 7))).toBe(false)
  expect([bank.cash, bank.loans, bank.book.length]).toEqual([10, 90, 0])
  expect(financePurchase(f, b, 7)).toBe(true)
  expect(financePurchase(f, other, 7)).toBe(false)
  expect(financePurchase(f, other, 3)).toBe(true)
  expect([bank.cash, bank.loans, bank.book.length]).toEqual([0, 100, 2])
  b.oreLots = { 7: { seller: f.id, quantity: 10, value: 20, borrowed: 5, rate: 0, day: w.day } }
  const a = takeOre(b, 7, 7)
  const c = takeOre(b, 7, 7)
  expect([a.quantity, c.quantity]).toEqual([7, 3])
  expect(a.value + c.value).toBeCloseTo(20)
  expect(a.borrowed + c.borrowed).toBeCloseTo(5)
  expect(b.oreLots[7]).toBeUndefined()
})

it('expenses idle contracts and settles unpaid wages once after departure', () => {
  const b = createWorld(2026).bases.b0
  const x: Business = {
    state: '休止', rate: 0, profit: -10, reserves: 4, losses: 1, reason: '',
    workers: 2, payroll: 10, capacity: 100, revenue: 0,
  }
  b.plant!.made[15] = 0
  expect(payrollVariance(b, '製鋼所', x)).toBe(10)
  const population = b.population
  const employed = b.labor!.employed
  settleCash(b, x)
  expect([x.disbursed, x.arrears, x.reserves]).toEqual([4, 6, 0])
  expect(dismiss(b, x)).toBe(2)
  expect(b.population).toBe(population)
  expect(b.labor!.employed).toBe(employed - 2)
  const groups = b.households!.groups
  const recipient = groups[2]?.population ? groups[2] : groups[0]
  recipient.savings = 0
  x.payroll = x.profit = 0
  x.reserves = 8
  settleCash(b, x)
  settleCash(b, x)
  expect([x.arrears, recipient.savings, x.reserves]).toEqual([0, 6, 2])
})
