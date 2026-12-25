import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { creditMonth, openBank } from './credit'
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
      expect(b.cash + b.loans).toBeCloseTo(b.deposits + b.equity, 5)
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
  delete b.households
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
  for (const site of Object.values(w.bases)) site.factories = []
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
