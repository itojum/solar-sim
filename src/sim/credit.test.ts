import { exportWorld } from './worldSnapshot'
import { RegionalBooks, withRegionalBooks } from './regionalBooks'
import { exportBank, exportLoan, loanBalance, loanRow, setLoanBalance } from './loanLedger'
import { material } from './materialId'
import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import {
  clientDebt,
  withLoanIndex,
  creditMonth,
  homeLoan,
  lendingRoom,
  openBank,
  collectPurchase,
  financePurchase,
  purchaseRoom,
} from './credit'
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
  b.plant!.stock[material] = 1e12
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
  expect(b.capacity).toBe(homes)
  expect(b.housing!.pending).toBeGreaterThan(0)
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

function businessDebt() {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  for (const site of Object.values(w.bases)) {
    site.blockade = 'f0'
    delete site.households
  }
  const bank = (f.bank = openBank())
  bank.equity = 1000
  bank.cash = 840
  bank.loans = 160
  b.businesses = {
    試験: {
      state: '稼働',
      rate: 1,
      reason: '',
      reserves: 0,
      profit: 0,
      losses: 0,
      capacity: 1000,
    },
  }
  bank.book.push({
    name: '試験',
    base: b.id,
    balance: 160,
    principal: 160,
    rate: 0,
    stake: 0,
    age: 0,
    missed: 0,
  })
  w.day = START_DAY
  function next() {
    w.day += 90
    creditMonth(w)
    expect(bank.loans).toBeCloseTo(bank.book.reduce((n, l) => n + loanBalance(l), 0))
    expect(bank.cash + bank.loans).toBeCloseTo(
      bank.equity + bank.deposits + (bank.funding ?? 0),
    )
  }
  return { w, b, f, x: b.businesses.試験, bank, loan: bank.book[0], next }
}

it('uses part of the reserve and carries only the unpaid principal into the next quarter', () => {
  const { x, loan, next } = businessDebt()
  x.reserves = 67
  next()
  expect(loan).toMatchObject({ balance: 153, overdue: 3, missed: 1 })
  x.reserves = 100
  next()
  expect(loan).toMatchObject({ balance: 140, missed: 0 })
  expect(x.reserves).toBe(87)
})

it('defers once and refinances the outstanding balance once without creating cash', () => {
  const { x, loan, next, bank } = businessDebt()
  x.profit = x.earningsTrend = 10
  x.reserves = 65
  next()
  expect(loan).toMatchObject({ balance: 155, graceUsed: true, missed: 0 })
  next()
  expect(loan).toMatchObject({
    balance: 155,
    principal: 155,
    term: 20,
    refinanced: true,
    missed: 0,
  })
  expect(bank.cash).toBe(845)
  expect(x.reserves).toBe(60)
  next()
  expect(loan.missed).toBe(1)
  expect(loan.overdue).toBeCloseTo(7.75)
  x.reserves = 100
  next()
  expect(loan.balance).toBeCloseTo(139.5)
})

it('reviews remaining cash at default while protecting payroll, deposits and merchant claims', () => {
  const { x, loan, next, bank } = businessDebt()
  loan.missed = 3
  x.payroll = 20
  x.customerFunds = 10
  x.merchantDue = 5
  x.reserves = 55
  next()
  expect(x.reserves).toBe(35)
  expect(bank.writeOff).toBe(140)
  expect(bank.cash).toBe(860)
  expect(bank.book).toHaveLength(0)
})

it('requires full interest and sustainable earnings to refinance a distressed loan', () => {
  const { x, loan, next, bank } = businessDebt()
  loan.missed = 3
  loan.rate = 0.1
  x.profit = x.earningsTrend = 100
  x.reserves = 1
  next()
  expect(bank.writeOff).toBe(160)
  expect(loan.refinanced).toBeUndefined()
})

it('continues merchant credit only against repayments and within the stressed exposure limit', () => {
  const { b, f, bank } = businessDebt()
  b.blockade = undefined
  b.merchants = 100
  expect(financePurchase(f, b, 100)).toBe(true)
  bank.crisis = true
  bank.stress = 0.75
  expect(purchaseRoom(f, b)).toBe(0)
  collectPurchase(b, bank, 100)
  expect(purchaseRoom(f, b)).toBeCloseTo(25)
  expect(financePurchase(f, b, 20)).toBe(true)
  expect(purchaseRoom(f, b)).toBeCloseTo(5)
  collectPurchase(b, bank, 10)
  expect(purchaseRoom(f, b)).toBe(0)
  bank.cash = bank.equity = 0
  expect(financePurchase(f, b, 1)).toBe(false)
})

it('does not reserve already disbursed payroll a second time at quarterly closing', () => {
  const { x, loan, next } = businessDebt()
  x.payroll = x.disbursed = 150
  x.reserves = 80
  x.profit = 10
  next()
  expect(x.reserves).toBe(70)
  expect(loan.balance).toBe(150)
  expect(loan.missed).toBe(0)
  expect(loan.graceUsed).toBeUndefined()
})

it('keeps loan balances across quarter close, restoration and standalone payments', () => {
  const { x, loan, next, w, f, bank } = businessDebt()
  x.reserves = 67
  withRegionalBooks(new RegionalBooks(), next)
  expect(Object.getOwnPropertyDescriptor(loan, 'balance')?.get).toBeUndefined()
  expect(loan.balance).toBeUndefined()
  expect(loanBalance(loan)).toBe(153)
  x.reserves = 100
  const restored = structuredClone(exportWorld(w))
  const copy = restored.factions[f.id].bank!.book[0]
  expect(JSON.stringify(copy)).toBe(JSON.stringify(exportLoan(loan)))
  expect(Object.getOwnPropertyDescriptor(copy, 'balance')?.get).toBeUndefined()
  next()
  restored.day += 90
  withRegionalBooks(new RegionalBooks(), () => creditMonth(restored))
  expect(JSON.stringify(exportWorld(restored).factions[f.id].bank)).toBe(JSON.stringify(exportBank(bank)))
  expect(loanBalance(copy)).toBe(140)
  setLoanBalance(copy, 7)
  expect(loanBalance(copy)).toBe(7)
  expect(loanBalance(loan)).toBe(140)
})

it('keeps stable balance slots after a merger, compaction and page growth', () => {
  const { w, f, bank, loan, next } = businessDebt()
  const other = Object.values(w.factions).find((c) => c !== f && !c.mergedInto)!
  other.mergedInto = f.id
  const from = (other.bank = openBank())
  const lines = Array.from({ length: 70 }, () => ({ ...loan }))
  from.book.push(...lines)
  from.loans = from.equity = lines.length * loan.balance
  from.cash = from.deposits = 0
  loan.name = '閉鎖済'
  withRegionalBooks(new RegionalBooks(), () => withLoanIndex(() => {
    expect(clientDebt(bank, loan.base)?.get('閉鎖済')).toBe(160)
    expect(clientDebt(from, loan.base)?.get('試験')).toBe(70 * 160)
  }))
  withRegionalBooks(new RegionalBooks(), next)
  expect(bank.book[0]).toBe(lines[0])
  expect(bank.book[69]).toBe(lines[69])
  expect(loanRow(lines[0])!.columns).toBe(loanRow(lines[69])!.columns)
  expect(loanRow(loan)).toBeUndefined()
  setLoanBalance(loan, 1)
  setLoanBalance(lines[0], 2)
  expect(loanBalance(lines[0])).toBe(2)
  expect(loanBalance(lines[69])).toBe(160)
  withRegionalBooks(new RegionalBooks(), () => withLoanIndex(() => {
    const debt = clientDebt(bank, loan.base)
    expect(debt?.get('閉鎖済')).toBeUndefined()
    expect(debt?.get('試験')).toBe(69 * 160 + 2)
    setLoanBalance(lines[0], 4)
    expect(debt?.get('試験')).toBe(69 * 160 + 4)
  }))
})

it('publishes a fresh merchant loan in save order before recording draws', () => {
  const { b, f, bank } = businessDebt()
  const plain = businessDebt()
  b.blockade = plain.b.blockade = undefined
  b.merchants = plain.b.merchants = 100
  for (const amount of [100, 20]) {
    withRegionalBooks(new RegionalBooks(), () => {
      expect(financePurchase(f, b, amount)).toBe(true)
    })
    expect(financePurchase(plain.f, plain.b, amount)).toBe(true)
    expect(purchaseRoom(f, b)).toBe(purchaseRoom(plain.f, plain.b))
  }
  const loan = bank.book[1]
  expect(Object.getOwnPropertyDescriptor(loan, 'balance')?.get).toBeUndefined()
  expect(loan.balance).toBeUndefined()
  expect(loanBalance(loan)).toBe(120)
  expect(loan.merchant).toBe(120)
  expect(JSON.stringify(exportBank(bank).book)).toEqual(JSON.stringify(plain.bank.book))
  collectPurchase(b, bank, 50)
  expect(loanBalance(loan)).toBe(70)
})

it('keeps indexed client debt in book order across clean and dirty appends', () => {
  const { bank, loan } = businessDebt()
  const fresh = { ...loan }
  withRegionalBooks(new RegionalBooks(), () => withLoanIndex(() => {
    const read = () => clientDebt(bank, fresh.base)?.get(fresh.name)
    expect(read()).toBe(160)
    bank.book.push({ ...fresh, balance: 2 }, { ...fresh, home: true })
    expect(read()).toBe(162)
    setLoanBalance(loan, 7)
    bank.book.push({ ...fresh, balance: 3 }, { ...fresh, balance: -1 })
    expect(read()).toBe(12)
  }))
})
