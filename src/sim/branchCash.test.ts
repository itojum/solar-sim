import { it, expect } from 'vitest'
import { coldWorld } from './index'
import { closeCompanies, type Company } from './companies'
import type { Business } from './types'

function setup() {
  const w = coldWorld(0),
    b = w.bases.b0
  w.day += 30
  const f: Company = {
    id: 'co0',
    home: b.id,
    country: b.ownerId,
    specialty: '情報通信',
    founded: w.day - 30,
    capital: 40,
    cash: 10,
    invested: 30,
    received: 0,
    fees: 0,
    purchases: 1,
    history: [],
    branches: [{ base: b.id, name: '情報通信', losses: 0, cost: 30 }],
  }
  w.companies = { co0: f }
  function shop(reserves: number, workers: number): Business {
    return {
      reserves,
      workers,
      payroll: workers,
      state: '稼働',
      reason: '',
      profit: 0,
      rate: 1,
      losses: 0,
    }
  }
  const x = shop(101, 10)
  b.businesses = { 情報通信: x }
  const coop = shop(50, 5),
    owned = shop(4, 3),
    sibling = shop(47, 2)
  const p = {
    item: -1,
    last: w.day,
    active: 1,
    book: 100,
    streak: 0,
    pledged: 0,
    lots: [coop, owned, sibling].map((employer, i) => ({
      owner: ['', 'co0', 'co1'][i],
      units: employer.workers!,
      result: 0,
      sales: 10,
      made: 5,
      employer: { ...employer, staffOnDuty: employer.workers! },
    })),
  }
  b.plots = { 情報通信: p }
  return {
    w,
    x,
    f,
    p,
    coop: p.lots[0].employer,
    own: p.lots[1].employer,
    other: p.lots[2].employer,
  }
}

it('limits head-office remittance to the employer’s surplus and directs support only to the payer', () => {
  const { w, x, f, p, coop, own, other } = setup()
  p.lots[1].result = 20
  closeCompanies(w)
  expect(f.received).toBe(1)
  expect(f.branches[0].due).toBe(9)
  expect(own.reserves).toBe(3)
  expect(other.reserves).toBe(47)
  expect(coop.reserves).toBeCloseTo(50.04)
  expect(x.reserves + f.cash).toBeCloseTo(111)
  p.last = w.day += 30
  p.lots[1].result = -14
  closeCompanies(w)
  expect(own.reserves).toBe(8)
  expect(other.reserves).toBe(47)
  expect(coop.reserves).toBeCloseTo(50.08)
  expect(x.reserves).toBeCloseTo(coop.reserves + own.reserves + other.reserves)
  expect(x.reserves + f.cash).toBeCloseTo(111)
})

it('keeps arrears and staff with the successor without charging a solvent sibling on exit', () => {
  const { w, x, f, p, coop, own, other } = setup()
  own.arrears = x.arrears = 3
  own.delinquent = 4
  f.branches[0].losses = 11
  closeCompanies(w)
  expect(p.lots.length).toBe(2)
  expect(f.received).toBe(0)
  expect(coop.workers).toBe(8)
  expect(coop.arrears).toBe(3)
  expect(other.reserves).toBe(47)
  expect(x.reserves).toBeCloseTo(coop.reserves + other.reserves)
  expect(x.reserves + f.cash).toBeCloseTo(111)
})
