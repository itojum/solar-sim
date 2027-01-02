import { expect, it } from 'vitest'
import { businessDebt, investmentExposure, merchantLoan, openBank, projectCredit, withLoanIndex } from './credit'
import { externalOffer } from './externalCredit'
import { coldWorld, relationKey } from './index'
import type { Business } from './types'

it('indexes the first merchant line and all local loans independently across appends', () => {
  const bank = openBank()
  const loan = {
    base: 'other', name: '商社', principal: 10, balance: 10,
    rate: 0.05, missed: 0, age: 0, stake: 0,
  }
  for (let i = 0; i < 25; i++) bank.book.push({ ...loan })
  const first = { ...loan, base: 'port', merchant: 0 }
  withLoanIndex(() => {
    expect(merchantLoan(bank, 'port')).toBeUndefined()
    bank.book.push(first)
    expect(businessDebt(bank, 'port')?.get('商社')).toBe(10)
    bank.book.push({ ...first, merchant: 7 })
    expect(merchantLoan(bank, 'port')).toBe(first)
    first.balance = 2
    expect(businessDebt(bank, 'port')?.get('商社')).toBe(12)
    expect(merchantLoan(bank, 'port')?.balance).toBe(2)
  })
})

it('rejects a full supplier credit line and sees a partial repayment immediately', () => {
  const w = coldWorld(23), from = w.bases.b0, to = w.bases.b1
  w.relations[relationKey(from.ownerId, to.ownerId)] = 40
  from.merchants = to.merchants = 0
  from.businesses = { 商社: { state: '稼働', reserves: 1000 } as Business }
  to.businesses = {}
  to.office = { last: { sales: 100 } } as typeof to.office
  const claim = {
    from: from.id, seller: from.ownerId, buyer: to.ownerId,
    kind: 'credit' as const, due: w.day + 90, balance: 20,
  }
  w.external = {
    pairs: {}, bills: {}, committed: {},
    debts: { [to.id]: [claim, { ...claim, balance: 5 }] },
  }
  expect(externalOffer(w, from, to, 21, 1e9)).toBeUndefined()
  claim.balance -= 3
  expect(externalOffer(w, from, to, 21, 1e9)).toEqual({ kind: 'credit', limit: 3 })
})

it('keeps loan chains in book order across growth, repayment and a new scope', () => {
  const w = coldWorld(23)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  const bank = (f.bank = openBank())
  const first = {
    base: b.id, name: 'A', principal: 10, balance: 10,
    rate: 0.05, missed: 0, age: 0, stake: 0,
  }
  const second = { ...first, balance: 3 }
  const room = () => projectCredit(b, f, 'A', true, 50)
  bank.book.push(first)
  const initial = room()
  expect(initial).toBe(40)
  withLoanIndex(() => {
    expect(room()).toBe(initial)
    bank.book.push({ ...first, name: 'B', missed: 1 }, { ...first, base: 'other' })
    expect(room()).toBe(40)
    bank.book.push({ ...first, pit: true }, { ...first, cargo: true }, second)
    expect(room()).toBe(37)
    first.balance = 1
    expect(room()).toBe(46)
    second.missed = 1
    expect(room()).toBe(0)
    expect(businessDebt(bank, b.id)?.get('A')).toBe(24)
  })
  bank.book.splice(0, bank.book.length, first)
  withLoanIndex(() => expect(room()).toBe(49))
})

it('retains the first zero merchant line in small books until the book is replaced', () => {
  const bank = openBank()
  const loan = {
    base: 'port', name: '商社', principal: 0, balance: 0, merchant: 0,
    rate: 0.05, missed: 0, age: 0, stake: 0,
  }
  const later = { ...loan, merchant: 3 }
  withLoanIndex(() => {
    bank.book.push(loan, later)
    expect(merchantLoan(bank, 'port')).toBe(loan)
    bank.book = [later, loan]
    expect(merchantLoan(bank, 'port')).toBe(later)
  })
})

it('shares only append-only loan IDs across production and market clearing', () => {
  const bank = openBank()
  const batch: import('./credit').LoanBatch = new Map()
  const loan = {
    base: 'port', name: '商社', principal: 10, balance: 10, merchant: 0,
    rate: 0.05, missed: 0, age: 0, stake: 0,
  }
  bank.book.push(loan)
  withLoanIndex(() => {
    expect(merchantLoan(bank, 'port')).toBe(loan)
  }, undefined, batch)
  const first = batch.get(bank)
  loan.balance = 2
  const added = { ...loan, base: 'second' }
  for (let i = 0; i < 12; i++)
    bank.book.push({ ...loan, base: 'third', merchant: undefined })
  bank.book.push(added)
  withLoanIndex(() => {
    expect(merchantLoan(bank, 'second')).toBe(added)
    expect(businessDebt(bank, 'port')?.get('商社')).toBe(2)
    expect(batch.get(bank)).toBe(first)
  }, undefined, batch)
  bank.book.shift()
  withLoanIndex(() => {
    expect(merchantLoan(bank, 'port')).toBeUndefined()
    expect(merchantLoan(bank, 'second')).toBe(added)
  })
})

it('tracks owner exposure per bank, reading only appended balances in a round', () => {
  const bank = openBank(), other = openBank()
  const exposure = investmentExposure()
  const row = { base: 'b0', name: 'x', principal: 10, balance: 10,
    rate: 0.05, missed: 0, age: 0, stake: 0 }
  bank.book.push({ ...row, company: 'a' }, { ...row, branch: { owner: 'b', activity: 'x' } })
  expect(exposure(bank, 'a')).toBe(10)
  expect(exposure(other, 'a')).toBe(0)
  bank.book.push({ ...row, operator: { owner: 'a', activity: 'x' } })
  expect(exposure(bank, 'b')).toBe(10)
  expect(exposure(bank, 'a')).toBe(20)
  bank.book[0].balance = 2
  expect(investmentExposure()(bank, 'a')).toBe(12)
})
