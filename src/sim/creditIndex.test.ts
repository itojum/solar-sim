import { expect, it } from 'vitest'
import {
  businessDebt,
  cargoContext,
  collectPurchase,
  drawForExport,
  financePurchase,
  merchantLoan,
  openBank,
  purchaseRoom,
  withBankCalendar,
  withLoanIndex,
} from './credit'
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

it('shares appended loans across lookups and refreshes all of them next quarter', () => {
  const w = coldWorld(23)
  const b = w.bases.b0
  const { cargoLoan } = cargoContext(w)
  const bank = openBank()
  const line = {
    base: b.id, name: '精錬', principal: 10, balance: 0,
    rate: 0.05, missed: 0, age: 0, stake: 0, cargo: true,
  }
  for (let i = 0; i < 25; i++) bank.book.push({ ...line, pit: true })
  const merchant = { ...line, name: '商社', merchant: 0, cargo: false }
  w.day += 89
  withBankCalendar(w, 1, 1, () => {
    expect(merchantLoan(bank, b.id)).toBeUndefined()
    expect(cargoLoan(bank, b, line.name)).toBeUndefined()
    bank.book.push(line, merchant, { ...line, balance: 6 })
    expect(businessDebt(bank, b.id)?.get(line.name)).toBe(6)
    expect(cargoLoan(bank, b, line.name)).toBe(line)
    expect(merchantLoan(bank, b.id)).toBe(merchant)
    line.balance = 4
    expect(cargoLoan(bank, b, line.name)?.balance).toBe(4)
  })
  bank.book.splice(25, 2)
  w.day++
  withBankCalendar(w, 2, 1, () => {
    expect(merchantLoan(bank, b.id)).toBeUndefined()
    expect(cargoLoan(bank, b, line.name)?.balance).toBe(6)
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

it('merges import maturities in repayment order and checks bank and arrears on every draw', () => {
  const w = coldWorld(23)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  const bank = (f.bank = openBank())
  bank.cash = bank.equity = 4000
  b.office = undefined
  for (let i = 0; i < 4; i++)
    bank.book.push({
      base: 'other', name: '商社', principal: 0, balance: 0,
      rate: 0.05, missed: 0, age: 0, stake: 0,
    })
  withLoanIndex(() => {
    expect(purchaseRoom(f, b, true)).toBe(1000)
    expect(financePurchase(f, b, 1, 270)).toBe(true)
    expect(financePurchase(f, b, 2, 90)).toBe(true)
    expect(financePurchase(f, b, 3, 180)).toBe(true)
    expect(financePurchase(f, b, 4, 90)).toBe(true)
    const loan = merchantLoan(bank, b.id)!
    expect(loan.imports).toEqual([
      { due: 90, amount: 6 },
      { due: 180, amount: 3 },
      { due: 270, amount: 1 },
    ])
    expect(purchaseRoom(f, b, true)).toBe(990)
    bank.equity = 40
    expect(financePurchase(f, b, 1, 90)).toBe(false)
    bank.equity = 4000
    loan.imports![0].late = true
    expect(financePurchase(f, b, 1, 90)).toBe(false)
    expect(loan.balance).toBe(10)
  })
})

it('finances a partial export purchase once and reopens only repaid principal', () => {
  const w = coldWorld(23)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  const bank = (f.bank = openBank())
  bank.cash = bank.equity = 400
  b.merchants = 20
  expect(drawForExport(f, b, 0)).toBe(0)
  expect(bank.book).toHaveLength(0)
  expect(drawForExport(f, b, 160)).toBe(100)
  expect(drawForExport(f, b, 5)).toBe(0)
  collectPurchase(b, bank, 20)
  expect(drawForExport(f, b, 40)).toBe(20)
  expect(bank.book).toHaveLength(1)
  expect(bank.book[0]).toMatchObject({ merchant: 100, balance: 100, principal: 120 })
  expect(bank.cash).toBe(300)
  expect(bank.loans).toBe(100)
})

it('retires import maturities in order and clears delinquency after a partial payment', () => {
  const w = coldWorld(23)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  const bank = (f.bank = openBank())
  bank.cash = bank.equity = 400
  b.office = undefined
  expect(financePurchase(f, b, 4, 90)).toBe(true)
  expect(financePurchase(f, b, 7, 180)).toBe(true)
  expect(financePurchase(f, b, 10, 270)).toBe(true)
  const loan = bank.book[0]
  loan.missed = 1
  b.merchants = 15
  collectPurchase(b, bank)
  expect(loan.imports).toEqual([{ due: 270, amount: 6 }])
  expect(loan.missed).toBe(0)
  expect(bank.loans).toBe(6)
  expect(bank.cash).toBe(394)
  expect(b.merchants).toBe(0)
})

it('keeps live loan references, then resets on a replaced book or a discontinuity', () => {
  const w = coldWorld(23)
  const bank = openBank()
  const first = {
    name: '商社', base: 'b0', principal: 10, balance: 10,
    rate: 0.05, missed: 0, stake: 0, age: 0, merchant: 0,
  }
  bank.book.push(first)
  w.day++
  withBankCalendar(w, 1, 1, () => {
    expect(merchantLoan(bank, 'b0')).toBe(first)
  })
  w.day++
  first.balance = 4
  const second = { ...first, base: 'b1' }
  bank.book.push(second)
  withBankCalendar(w, 2, 1, () => {
    expect(merchantLoan(bank, 'b0')?.balance).toBe(4)
    expect(merchantLoan(bank, 'b1')).toBe(second)
    bank.book = [second]
    expect(merchantLoan(bank, 'b0')).toBeUndefined()
  })
  w.day += 2
  bank.book[0] = first
  withBankCalendar(w, 4, 1, () => {
    expect(merchantLoan(bank, 'b0')).toBe(first)
    expect(merchantLoan(bank, 'b1')).toBeUndefined()
  })
})
