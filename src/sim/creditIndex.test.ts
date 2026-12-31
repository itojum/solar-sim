import { expect, it } from 'vitest'
import { RegionalBooks, withRegionalBooks } from './regionalBooks'
import { exportLoan, exportBank, setLoanBalance } from './loanLedger'
import { businessDebt, clientDebt, merchantLoan, openBank, projectCredit, withLoanIndex } from './credit'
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

it('shares borrower links between TS closings and refreshes only changed firm totals', () => {
  const bank = openBank()
  const loan = {
    base: 'port', name: 'A', principal: 10, balance: 1e16,
    rate: 0.05, missed: 0, age: 0, stake: 0,
  }
  const other = { ...loan, name: 'B', balance: 5 }
  bank.book.push(loan, { ...loan, balance: 1 }, other,
    { ...loan, balance: 1 }, { ...loan, home: true })
  function snapshot(b = bank) {
    const batch: import('./credit').LoanBatch = new Map()
    withRegionalBooks(new RegionalBooks(), () => withLoanIndex(() => {
      const expected = businessDebt(b, 'port')
      const debt = clientDebt(b, 'port')
      for (const name of ['A', 'B', 'C']) expect(debt?.get(name)).toBe(expected?.get(name))
    }, undefined, batch))
    return batch.get(b)!
  }
  const first = snapshot()
  const firms = first.sites.get('port')!.firms
  expect(firms.get('A')!.debt).toBe(1e16)
  setLoanBalance(loan, 0)
  expect(firms.get('A')!.debt).toBeUndefined()
  expect(firms.get('B')!.debt).toBe(5)
  expect(snapshot()).toBe(first)
  expect(firms.get('A')!.debt).toBe(2)
  setLoanBalance(loan, 4)
  expect(snapshot()).toBe(first)
  expect(firms.get('A')!.debt).toBe(6)
  bank.book.push({ ...exportLoan(loan), balance: 7 })
  expect(snapshot()).toBe(first)
  expect(firms.get('A')!.debt).toBe(13)
  const copy = structuredClone(exportBank(bank))
  expect(snapshot(copy)).not.toBe(first)
  expect(JSON.stringify(exportBank(copy))).toBe(JSON.stringify(exportBank(bank)))
  bank.book = [other]
  expect(snapshot()).not.toBe(first)
})
