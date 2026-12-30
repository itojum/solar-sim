import { expect, it } from 'vitest'
import { newLoan, restoreLoan } from './loanRecord'

it('keeps the loan layout after repayments and loading a syndicated loan', () => {
  const loan = newLoan('cargo', 'b3', 100, 0.01, { cargo: true })
  const old = {
    name: 'investment',
    base: 'b2',
    principal: 400,
    rate: 0.02,
    age: 3,
    stake: 0.75,
    balance: 250,
    participants: { b3: 200, b1: 100 },
    overdue: 5,
    missed: 1,
    graceUsed: true,
  }
  const loaded = restoreLoan(old)
  expect(Object.keys(loaded)).toEqual(Object.keys(loan))
  expect(JSON.parse(JSON.stringify(loaded))).toStrictEqual(old)
  expect(Object.keys(loaded.participants!)).toEqual(['b3', 'b1'])
  expect(Object.keys(restoreLoan(JSON.parse(JSON.stringify(loan))))).toEqual(
    Object.keys(loan),
  )
})
