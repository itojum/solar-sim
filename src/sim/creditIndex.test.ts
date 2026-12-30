import { expect, it } from 'vitest'
import {
  borrowForHomes,
  borrowForProject,
  businessDebt,
  cargoContext,
  collectPurchase,
  creditMonth,
  drawForExport,
  financePurchase,
  merchantLoan,
  openBank,
  projectCredit,
  purchaseRoom,
  withBankCalendar,
  withLoanIndex,
} from './credit'
import { externalOffer } from './externalCredit'
import { coldWorld, relationKey, START_DAY } from './index'
import { material } from './materialId'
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

it('uses live project lines in ledger order and separates cargo, pit and home contracts', () => {
  const w = coldWorld(23)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  const name = '試験'
  function run(indexed: boolean) {
    const bank = (f.bank = openBank())
    bank.cash = bank.equity = 4000
    function issue(loan: (typeof bank.book)[number]) {
      bank.book.push(loan)
      bank.loans += loan.balance
      bank.cash -= loan.balance
    }
    const line = {
      base: b.id, name, balance: 4, principal: 4,
      rate: 0.07, age: 0, stake: 0, missed: 0,
    }
    for (let j = 0; j < 25; j++) issue({ ...line, base: 'other' })
    const home = { ...line, home: true }
    issue({ ...line, cargo: true })
    issue({ ...line, pit: true })
    issue(home)
    const draw = () => {
      expect(projectCredit(b, f, name, true)).toBe(1000)
      const first = { ...line, term: 12 }, second = { ...line, term: 20 }
      issue(first)
      expect(projectCredit(b, f, name, true)).toBe(996)
      issue(second)
      expect(projectCredit(b, f, name, true)).toBe(992)
      borrowForProject(b, f, name, 6, 16)
      expect(first).toMatchObject({ balance: 10, principal: 10, term: 16 })
      expect(first.rate).toBe((0.07 * 4 + bank.rate * 6) / 10)
      expect(second.balance).toBe(4)
      borrowForHomes(b, f, 3)
      expect(home.balance).toBe(7)
      expect(projectCredit(b, f, name, true)).toBe(986)
      second.missed = 1
      expect(projectCredit(b, f, name, true)).toBe(0)
      second.missed = 0
      issue({ ...line, bridge: true })
      expect(projectCredit(b, f, name, true)).toBe(0)
    }
    if (indexed) withLoanIndex(draw)
    else draw()
    expect(bank.cash + bank.loans).toBe(bank.equity)
    return bank
  }
  expect(run(true)).toEqual(run(false))
})

it('blocks an expansion until the prior bank receives its last instalment', () => {
  const w = coldWorld(23)
  const b = w.bases.b0
  for (const site of Object.values(w.bases)) {
    delete site.households
    if (site !== b) site.blockade = 'f0'
  }
  const lender = (w.factions[w.bases.b1.ownerId].bank = openBank())
  const local = (w.factions[b.ownerId].bank = openBank())
  local.cash = local.equity = lender.equity = 1000
  lender.cash = 998
  lender.loans = 2
  lender.book.push({
    base: b.id, name: 'オフィス', principal: 2, balance: 2,
    term: 2, rate: 0, stake: 0, missed: 0, age: 0,
  })
  b.businesses = {
    オフィス: {
      state: '稼働', rate: 1, profit: 100, reserves: 200, capacity: 100,
      reason: '', losses: 0,
    },
  }
  b.businessOffice = {
    demand: 100, capacity: 10, sales: 10, purchases: 0, imports: 0, exports: 0,
    remoteSales: 0, remotePurchases: 0, outputVolume: 0, inputVolume: 0,
  }
  b.plant!.price[material] = 1
  b.plant!.stock[material] = 100
  w.day = START_DAY + 90
  creditMonth(w)
  expect(lender.book[0].balance).toBe(1)
  expect(local.investment).toBe(0)
  w.day += 90
  creditMonth(w)
  expect(lender.book).toHaveLength(0)
  expect(local.investment).toBeGreaterThan(0)
  expect(local.book).toHaveLength(1)
})
