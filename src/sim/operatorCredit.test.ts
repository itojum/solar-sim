import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { openBank, fundOperators, creditMonth, businessDebt } from './credit'
import { exitOperator, serviceOperator } from './operatorCredit'
import { availableCash } from './branchCash'
import { cooperative, splitLot } from './plots'
import { syncEmployers } from './servicePlots'
import { START_DAY } from './core'
import { layOutWorld } from './shapes'
import type { Company } from './companies'
import type { Business } from './types'

function fixture(item: number) {
  const w = coldWorld(0),
    b = w.bases.b0
  const name = item === 3 ? '農場' : '製鋼所'
  const x: Business = {
    state: '稼働',
    reason: '',
    rate: 1,
    profit: 12,
    losses: 0,
    reserves: 100,
    workers: 100,
    payroll: 10,
  }
  const p = cooperative(item)
  b.businesses = { [name]: x }
  b.plots = { [name]: p }
  const f = w.factions[b.ownerId]
  const bank = (f.bank = { ...openBank(), cash: 1000, equity: 1000 })
  const company: Company = {
    id: 'c',
    home: b.id,
    country: f.id,
    specialty: name,
    cash: 30,
    capital: 40,
    invested: 10,
    received: 0,
    fees: 0,
    purchases: 1,
    history: [],
    branches: [{ base: b.id, name, cost: 10, losses: 0 }],
  }
  w.companies = { c: company }
  splitLot(p, '', 'c', 3)
  syncEmployers(p, x)
  const [coop, own] = p.lots
  coop.employer!.reserves = 99
  own.employer!.reserves = 1
  own.sales = 20
  own.result = 5
  return { w, b, x, p, own, coop, bank, company, name }
}
for (const item of [3, 15])
  it('separates advances and debt service for item ' + item, () => {
    const { w, b, x, p, own, coop, bank, company, name } = fixture(item)
    fundOperators(w)
    fundOperators(w)
    expect(bank.book).toHaveLength(1)
    expect(bank.cash).toBe(992)
    expect(x.reserves).toBe(108)
    expect(own.employer!.reserves).toBe(9)
    expect(coop.employer!.reserves).toBe(99)
    expect(availableCash(x, own, p)).toBe(0)
    expect(businessDebt(bank, b.id)?.has(name)).toBe(false)
    const copy = structuredClone(w)
    layOutWorld(copy)
    copy.day = START_DAY + 90
    creditMonth(copy)
    const [local, borrower] = copy.bases[b.id].plots![name].lots
    expect(local.employer!.reserves).toBe(99)
    expect(borrower.operating?.balance).toBeCloseTo(6)
    expect(borrower.employer!.advanced).toBeCloseTo(6)
    expect(copy.companies!.c.cash).toBe(company.cash)
    expect(copy.companies!.c.interest).toBeGreaterThan(0)
  })
it('does not sweep joint borrowings into headquarters or substitute them for a late operator', () => {
  const { w, b, x, p, own, coop, bank, name } = fixture(15)
  p.sharedBridge = 100
  fundOperators(w)
  expect(bank.book).toHaveLength(0)
  expect(availableCash(x, coop, p)).toBe(0)
  delete p.sharedBridge
  fundOperators(w)
  own.employer!.arrears = 10
  const loan = bank.book[0]
  serviceOperator(w, bank, loan)
  expect(own.operating?.missed).toBe(1)
  expect(exitOperator(w, b, name, p, own, 3)).toBe(0)
  serviceOperator(w, bank, loan)
  expect(bank.writeOff).toBe(5)
  expect(coop.employer!.reserves).toBe(99)
})
it('keeps the cooperative borrowing contract separate from its tenant', () => {
  const { w, x, own, coop, bank, p } = fixture(3)
  coop.employer!.reserves = 1
  coop.sales = 20
  coop.result = 5
  x.reserves = 2
  fundOperators(w)
  expect(bank.book).toHaveLength(2)
  expect(coop.operating?.balance).toBe(8)
  expect(splitLot(p, '', 'third', 1)).toBe(false)
  own.employer!.arrears = 7
  for (const l of bank.book) serviceOperator(w, bank, l)
  expect(coop.operating!.balance).toBeLessThan(8)
  expect(own.operating!.balance).toBe(8)
})
