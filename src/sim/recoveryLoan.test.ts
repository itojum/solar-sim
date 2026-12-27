import { expect, it } from 'vitest'
import { createWorld } from './index'
import { START_DAY, YEAR } from './core'
import { creditMonth, openBank, projectCredit, recoveryLoan } from './credit'

function fixture(seed = 2026) {
  const w = createWorld(seed)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  const bank = (f.bank = openBank())
  bank.cash = bank.equity = 100
  b.businesses = {
    試験: {
      state: '稼働',
      reason: '',
      rate: 1,
      reserves: 0,
      profit: 0,
      losses: 0,
      expansion: 1,
    },
  }
  const quote = (wanted = 12, expected = 2) =>
    recoveryLoan(w, b, '試験', wanted, expected)
  function next() {
    for (const site of Object.values(w.bases)) {
      site.blockade = 'f0'
      delete site.households
    }
    w.day += 90
    creditMonth(w)
    expect(bank.cash + bank.loans).toBeCloseTo(
      bank.equity + bank.deposits + (bank.funding ?? 0),
    )
    expect(bank.loans).toBeCloseTo(
      bank.book.reduce((total, l) => total + l.balance, 0),
    )
  }
  w.day = START_DAY
  return { b, f, bank, quote, next, x: b.businesses.試験 }
}
it('quotes without spending and draws once, leaving the borrower credit to the caller', () => {
  const { bank, x, quote } = fixture()
  const before = structuredClone(bank)
  const competing = quote()
  const bid = quote()
  expect(bank).toEqual(before)
  expect(bid.paid).toBe(12)
  bid.commit()
  expect(competing.commit).toThrow(/与信条件/)
  bid.commit()
  expect(bank.cash).toBe(88)
  expect(bank.loans).toBe(12)
  expect(bank.book).toHaveLength(1)
  expect(x.reserves).toBe(0)
  expect(quote().paid).toBe(0)
})
it('limits credit to after-tax debt service, concentration, liquidity and solvency', () => {
  const { b, bank, quote, f } = fixture(0)
  for (const invalid of [0, -1, NaN, Infinity]) {
    expect(quote(invalid).paid).toBe(0)
    expect(quote(1, invalid).paid).toBe(0)
  }
  expect(quote(50).paid).toBe(25)
  expect(quote(50, 0.25).paid).toBeCloseTo(0.6 / (1 / 12 + (0.065 * 90) / YEAR))
  bank.crisis = true
  expect(quote().paid).toBe(0)
  bank.crisis = false
  bank.cash = 23
  bank.deposits = 100
  expect(quote().paid).toBeCloseTo(1)
  bank.cash = 100
  bank.deposits = 0
  bank.loans = 700
  expect(quote().paid).toBe(0)
  bank.loans = 20
  bank.cash = 80
  bank.book.push({
    base: b.id,
    name: '試験',
    balance: 20,
    principal: 20,
    rate: 0,
    age: 1,
    missed: 1,
    stake: 0,
  })
  expect(quote().paid).toBe(0)
  bank.book[0].missed = 0
  expect(quote(12, 0.25).paid).toBe(0)
  expect(quote().paid).toBe(5)
  quote().commit()
  expect(projectCredit(b, f, '試験', true)).toBe(0)
})
it('collects interest and retires principal over twelve quarters', () => {
  const { bank, x, quote, next } = fixture()
  quote().commit()
  x.reserves = 30
  next()
  expect(x.reserves).toBeCloseTo(29 - (12 * 0.065 * 90) / YEAR)
  expect(bank.loans).toBeCloseTo(11)
  for (let i = 1; i < 12; i++) next()
  expect(bank.loans).toBe(0)
  expect(bank.book).toHaveLength(0)
})
it('writes off four missed instalments without destroying existing equipment', () => {
  const { bank, x, quote, next } = fixture()
  quote().commit()
  for (let i = 0; i < 4; i++) next()
  expect(bank.writeOff).toBe(12)
  expect(bank.loans).toBe(0)
  expect(bank.equity).toBe(88)
  // Only normal quarterly depreciation applies.
  expect(x.expansion).toBeCloseTo(0.985 ** 4)
})
