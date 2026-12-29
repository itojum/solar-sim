import { expect, it } from 'vitest'
import { businessDebt, merchantLoan, openBank, withLoanIndex } from './credit'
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
