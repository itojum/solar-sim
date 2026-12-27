import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { creditMonth, homeLoan, lendingRoom, openBank } from './credit'
import { START_DAY, relationKey } from './core'

it('finances real factory additions and tracks deposits separately from liquid savings', () => {
  const w = createWorld(2026)
  let total = 0,
    operating = 0
  for (let n = 1; n <= 360; n++) {
    step(w)
    if (n % 90) continue
    for (const f of Object.values(w.factions)) {
      const b = f.bank!
      expect(b.cash + b.loans).toBeCloseTo(
        b.deposits + (b.funding ?? 0) + b.equity,
        5,
      )
      expect(b.loans).toBeCloseTo(
        b.book.reduce((s, l) => s + l.balance, 0),
        5,
      )
      expect(b.cash).toBeGreaterThanOrEqual(0)
      total += b.investment
      operating += b.book.filter(
        (l) => w.bases[l.base].businesses?.[l.name]?.expansion,
      ).length
    }
  }
  expect(total).toBeGreaterThan(0)
  expect(operating).toBeGreaterThan(0)
}, 20000)
it('absorbs closed plant losses with equity then deposits and restricts lending', () => {
  const w = createWorld(2026)
  const bank = openBank()
  w.factions.f0.bank = bank
  const b = w.bases.b0
  for (const site of Object.values(w.bases))
    if (site.ownerId === b.ownerId) delete site.households
  bank.cash = 40
  bank.loans = 60
  bank.deposits = 90
  bank.equity = 10
  bank.book.push({
    name: '閉鎖済',
    base: b.id,
    balance: 60,
    principal: 60,
    rate: 0.1,
    stake: 0,
    age: 1,
    missed: 0,
  })
  w.day = START_DAY + 90
  creditMonth(w)
  expect(bank.writeOff).toBe(60)
  expect(bank.deposits).toBe(40)
  expect(bank.equity).toBe(0)
  expect(bank.crisis).toBe(true)
  expect(bank.rate).toBeGreaterThan(0.15)
  expect(bank.book).toHaveLength(0)
})
it('pays foreign participation out of actual retained cash and respects war', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  // No new domestic stakes should contribute to this legacy loan test.
  for (const site of Object.values(w.bases)) site.blockade = 'f0'
  const bank = openBank()
  w.factions.f0.bank = bank
  const b = w.bases.b0
  b.businesses = {
    試験: {
      state: '稼働',
      reason: '',
      rate: 1,
      reserves: 100,
      profit: 100,
      losses: 0,
    },
  }
  bank.book.push({
    name: '試験',
    base: b.id,
    balance: 0,
    principal: 0,
    rate: 0.1,
    stake: 10,
    foreign: 'f1',
    age: 1,
    missed: 0,
  })
  w.relations[relationKey('f0', 'f1')] = 50
  w.day = START_DAY + 90
  creditMonth(w)
  expect(w.factions.f1.bank!.returns).toBeCloseTo(0.9)
  expect(b.businesses.試験.reserves).toBeCloseTo(99.1)
  w.wars.push({ attacker: 'f0', defender: 'f1' } as (typeof w.wars)[number])
  w.day += 90
  creditMonth(w)
  expect(w.factions.f1.bank!.returns).toBe(0)
})

// A solvent bank with little cash, next to institutions with idle money.
function lender() {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const f = w.factions.f0
  const b = w.bases[f.capitalId]
  // Only the test households participate in this mortgage market.
  for (const site of Object.values(w.bases))
    if (site.ownerId === f.id && site !== b) delete site.households
  const bank = (f.bank = openBank())
  const money = () => {
    let sum = f.budget!.finance!.cash + bank.cash
    for (const g of b.households!.groups) sum += g.savings
    return sum
  }
  return { w, f, b, bank, pool: f.budget!.finance!, money }
}
it('lends idle institutional cash without creating money and pays it back', () => {
  const { w, f, b, bank, pool, money } = lender()
  for (const site of Object.values(w.bases)) site.businesses = {}
  pool.cash = f.budget!.trend
  bank.equity = bank.cash = f.budget!.trend * 0.01
  // Cash alone would allow far less than seven times the bank's capital.
  expect(lendingRoom(f)).toBeCloseTo(bank.equity * 7, 5)
  b.population = b.capacity
  b.unrest = b.damage = 0
  b.maintenancePaid = 1
  b.stock.metal = b.reserves.metal * 1e6
  b.stock.energy = b.reserves.energy * 1e6
  for (const g of b.households!.groups) {
    g.savings = g.spent * 3.02
    g.reserveTarget = g.savings
  }
  // Leave the bank short, so that the mortgage needs outside funds.
  bank.deposits = bank.cash
  bank.cash *= 2
  bank.loans = 0
  const before = money(),
    homes = b.capacity
  w.day = START_DAY + 90
  creditMonth(w)
  const loan = bank.book.find((l) => l.home)!
  expect(loan.name).toBe(homeLoan)
  expect(b.capacity).toBeGreaterThan(homes)
  // Residents and lenders together gave up what the builders were paid.
  expect(before - money()).toBeGreaterThan(loan.balance)
  expect(bank.loans).toBeCloseTo(loan.balance, 5)
  const owed = loan.balance,
    after = money()
  b.capacity = b.population * 2
  for (const g of b.households!.groups) g.savings = g.spent * 3
  const start = money()
  w.day += 90
  creditMonth(w)
  expect(loan.balance).toBeLessThan(owed)
  expect(money()).toBeCloseTo(start, 3)
  expect(after).toBeGreaterThan(0)
})
it('draws on institutions only beyond its own cash and repays them first', () => {
  const { w, f, bank, pool } = lender()
  for (const site of Object.values(w.bases)) {
    site.businesses = {}
    delete site.households
  }
  pool.cash = f.budget!.trend
  bank.cash = 100
  bank.equity = 50
  bank.funding = 50
  const held = pool.cash
  w.day = START_DAY + 90
  creditMonth(w)
  expect(bank.funding).toBe(0)
  expect(pool.cash).toBeGreaterThan(held + 50)
  expect(bank.cash + pool.cash).toBeCloseTo(held + 100, 6)
  expect(bank.equity).toBeCloseTo(bank.cash, 6)
})
it('measures a loss against capital instead of the size of the book', () => {
  const after = (equity: number) => {
    const { w, bank } = lender()
    for (const site of Object.values(w.bases)) {
      site.businesses = {}
      delete site.households
    }
    bank.cash = bank.equity = equity
    // The only loan fails.
    bank.book.push({
      name: '閉鎖済',
      base: 'b0',
      balance: 1,
      principal: 1,
      rate: 0.05,
      stake: 0,
      age: 1,
      missed: 0,
    })
    bank.loans = 1
    w.day = START_DAY + 90
    creditMonth(w)
    return bank
  }
  expect(after(100).crisis).toBe(false)
  expect(after(1).crisis).toBe(true)
})
it('writes off a mortgage after four missed quarters', () => {
  const { w, b, bank } = lender()
  for (const site of Object.values(w.bases)) site.businesses = {}
  b.capacity = b.population * 2
  bank.cash = bank.equity = 100
  bank.loans = 10
  bank.equity += 10
  bank.book.push({
    home: true,
    name: homeLoan,
    base: b.id,
    balance: 10,
    principal: 10,
    rate: 0.05,
    stake: 0,
    age: 1,
    missed: 0,
  })
  for (let q = 1; q <= 4; q++) {
    for (const g of b.households!.groups) g.savings = 0
    w.day = START_DAY + 90 * q
    expect(bank.book).toHaveLength(1)
    creditMonth(w)
  }
  expect(bank.book).toHaveLength(0)
  expect(bank.writeOff).toBe(10)
})
