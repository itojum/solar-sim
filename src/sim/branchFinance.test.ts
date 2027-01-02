import { expect, it } from 'vitest'
import { coldWorld } from './index'
import {
  creditMonth,
  openBank,
  businessDebt,
  drawEquipment,
  equipmentCredit,
  withLoanIndex,
} from './credit'
import { collectBranch, releaseBranch, remitBranch } from './branchFinance'
import { START_DAY, YEAR } from './core'
import { fundSettlers } from './siteFixture'
import { spinOff } from './companies'
import { growCompanies } from './companyGrowth'
import { closePlots, allocate, refreshCapacity, splitLot } from './plots'
import { material } from './materialId'
import { depreciate } from './capital'
import { companyRows } from './companyReports'
import { layOutWorld } from './shapes'

function fixture() {
  const w = coldWorld(0),
    b = w.bases.b0
  const country = w.factions[b.ownerId]
  fundSettlers(country, b)
  country.bank = { ...openBank(), cash: 1000, equity: 1000 }
  b.industry = 1000
  b.factories = ['製鋼所']
  b.businesses = {
    製鋼所: {
      capacity: 100,
      state: '稼働',
      reason: '',
      rate: 1,
      reserves: 500,
      profit: 20,
      revenue: 70,
      losses: 0,
    },
  }
  const plant = b.plant!
  plant.made[15] = 100
  plant.target[15] = 200
  plant.price[15] = 10
  plant.stock[15] = 0
  plant.productionCost = Array(40).fill(1)
  plant.price[material] = 1
  plant.stock[material] = 50
  for (let i = 0; i < 12; i++) {
    w.day += 30
    closePlots(w)
  }
  const f = spinOff(w, b, '製鋼所')!
  const p = b.plots!.製鋼所
  splitLot(p, '', 'peer', 2)
  w.day = START_DAY + 720
  closePlots(w)
  f.cash = 30
  f.samples = Array.from({ length: 11 }, () => [0.2, 1, 1, 1])
  const r = f.branches[0]
  r.remitted = 3
  return { w, b, f, r, p, plant, bank: country.bank, x: b.businesses.製鋼所 }
}
it('finances one expansion at the outlet and assigns its additional output only to that outlet', () => {
  const { w, b, f, r, p, plant, bank, x } = fixture()
  growCompanies(w, [f])
  expect(f.cash).toBeCloseTo(10)
  expect(f.debt).toBeUndefined()
  expect(r.finance?.balance).toBeCloseTo(9)
  expect(bank.cash).toBeCloseTo(991)
  expect(plant.stock[material]).toBeCloseTo(31)
  expect(b.capital!.pending).toBeCloseTo(29)
  expect(companyRows(w)[0].values.debt).toBeCloseTo(9)
  expect(businessDebt(bank, b.id)?.has('製鋼所')).toBe(false)
  expect(drawEquipment(w, f, r, 1)).toBe(false)
  plant.made[15] = 105
  x.profit = 105
  allocate(p, b, x)
  expect(p.lots[1].result).toBeCloseTo(35)
  expect(p.lots[2].result).toBeCloseTo(20)
  expect(p.lots[0].result).toBeCloseTo(50)
  p.lots[1].stopped = true
  refreshCapacity(p, x)
  expect(p.active * 105).toBeCloseTo(70)
  depreciate(b)
  expect(p.lots[1].equipment!.lines).toBeCloseTo(x.expansion!)
  expect(p.lots[1].equipment!.value).toBeLessThan(29)
})
it('does not lend or consume material when the physical order cannot clear, and buys plots for cash instead', () => {
  const { w, f, r, p, plant, bank } = fixture()
  plant.stock[material] = 18
  growCompanies(w, [f])
  // The existing plots change hands. No capacity is added and no loan is drawn.
  expect(f.cash).toBe(10)
  expect(p.lots.map((l) => l.units)).toEqual([3, 5, 2])
  expect(bank.loans).toBe(0)
  expect(r.finance).toBeUndefined()
  expect(plant.stock[material]).toBe(18)
})
it('keeps a payroll buffer and services only the earmarked instalment after restore', () => {
  const { w, f, r } = fixture()
  growCompanies(w, [f])
  const due = r.finance!.next
  expect(remitBranch(r, 5, 2)).toBeCloseTo(3 - due)
  expect(remitBranch(r, -1, 2)).toBe(0)
  expect(r.working).toBe(1)
  const copy = structuredClone(w)
  layOutWorld(copy)
  copy.day += 90
  creditMonth(copy)
  const borrower = copy.companies![f.id]
  expect(borrower.branches[0].finance!.balance).toBeCloseTo(9 - 9 / 16)
  expect(borrower.cash).toBe(f.cash)
  expect(borrower.interest).toBeCloseTo(due - 9 / 16)
})
it('recovers exit proceeds first and writes off the shortfall without recourse', () => {
  const { w, f, r, bank, x } = fixture()
  growCompanies(w, [f])
  const loan = bank.book.find((l) => l.branch)!
  const before = x.reserves
  for (let i = 0; i < 4; i++) collectBranch(w, bank, loan, 90 / YEAR)
  expect(r.defaulted).toBe(9)
  expect(releaseBranch(w, f.id, r, 4)).toBe(0)
  expect(bank.cash).toBe(995)
  collectBranch(w, bank, loan, 90 / YEAR)
  expect(bank.writeOff).toBe(5)
  expect(f.cash).toBe(10)
  expect(x.reserves).toBe(before)
})

it('shares the credit limit across headquarters, branches and operators in posting order', () => {
  const { w, b, f, r, bank } = fixture()
  r.remitted = 100
  const loan = {
    base: b.id, name: '支店', balance: 10, principal: 10,
    rate: 0.03, age: 1, missed: 0, stake: 0,
  }
  for (let i = 0; i < 25; i++)
    bank.book.push({ ...loan, company: 'other' })
  const headquarters = { ...loan, company: f.id }
  bank.book.push(headquarters)
  withLoanIndex(() => {
    expect(equipmentCredit(w, f, r)).toBe(240)
    bank.book.push({ ...loan, branch: { owner: f.id, activity: 'branch' } })
    bank.book.push({ ...loan, operator: { owner: f.id, activity: 'operator' } })
    expect(equipmentCredit(w, f, r)).toBe(220)
    headquarters.balance = 3
    expect(equipmentCredit(w, f, r)).toBe(227)
  })
  expect(equipmentCredit(w, f, r)).toBe(227)
})
