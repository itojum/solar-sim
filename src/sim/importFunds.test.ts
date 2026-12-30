import { expect, it } from 'vitest'
import { coldWorld, createWorld } from './index'
import { START_DAY } from './core'
import { settleMerchants } from './invoices'
import { merchantFlow } from './merchantOffice'
import { OrderBook } from './orderBook'
import type { Port } from './portQuotes'
import {
  openBank,
  collectPurchase,
  creditMonth,
  financePurchase,
  type ImportCheck,
  withLoanIndex,
} from './credit'
import {
  approvedRoom,
  fundImport,
  hold,
  importRoom,
  release,
  type Escrow,
} from './importFunds'
import type { Business, Ship } from './types'

it('draws actual bank cash once across desks and repays the recorded balance', () => {
  const w = coldWorld(0)
  const a = w.bases.b0,
    b = w.bases.b19
  expect(a.ownerId).toBe(b.ownerId)
  const f = w.factions[a.ownerId]
  const bank = (f.bank = openBank())
  bank.cash = 60
  bank.equity = 400
  a.merchants = 10
  b.merchants = 0
  a.businesses = {
    商社: { state: '稼働', reserves: 30, payroll: 15, arrears: 5 } as Business,
  }
  expect(importRoom(w, a)).toBe(80)
  expect(fundImport(w, a, 80)).toBe(true)
  const order: Escrow = {}
  hold(a, order, 80)
  expect(a.merchants).toBe(0)
  expect(a.businesses.商社.reserves).toBe(20)
  expect(bank.cash).toBe(0)
  expect(bank.loans).toBe(60)
  expect(bank.book[0]).toMatchObject({ base: a.id, balance: 60, merchant: 0 })
  expect(fundImport(w, b, 1)).toBe(false)
  expect(fundImport(w, a, 1)).toBe(false)
  release(a, order)
  release(a, order)
  collectPurchase(a, bank)
  expect(a.merchants).toBe(20)
  expect(bank.cash).toBe(60)
  expect(bank.loans).toBe(0)
})

it('keeps the live merchant loan and reprices its balance before loading the ship', () => {
  const w = coldWorld(0)
  const a = w.bases.b0 as Port, b = w.bases.b19
  const bank = w.factions[a.ownerId].bank = openBank()
  bank.cash = 100
  bank.equity = 400
  a.merchants = b.merchants = 0
  a.businesses = b.businesses = undefined
  a.office = b.office = undefined
  const check = OrderBook.begin(w).at(a).funding
  withLoanIndex(() => {
    expect(fundImport(w, a, 20)).toBe(true)
    a.merchants = 0
    expect(approvedRoom(w, a, check)).toBe(80)
    expect(check.line?.loan).toBe(bank.book[0])
    expect(fundImport(w, b, 30)).toBe(true)
    expect(importRoom(w, a, check)).toBe(50)
    expect(fundImport(w, a, 10, w.day, undefined, check)).toBe(true)
    expect(check.line?.loan?.balance).toBe(30)
  })
  expect(OrderBook.begin(w).at(a).funding.line?.loan).toBeUndefined()
})

it('rechecks a ground purchase when another port draws against the same bank', () => {
  const w = coldWorld(0)
  const a = w.bases.b0, b = w.bases.b19
  const bank = w.factions[a.ownerId].bank = openBank()
  bank.cash = 60
  bank.equity = 400
  a.merchants = b.merchants = 0
  a.businesses = b.businesses = undefined
  a.office = b.office = undefined
  const check: ImportCheck = {}
  expect(approvedRoom(w, a, check)).toBe(60)
  expect(fundImport(w, b, 40)).toBe(true)
  expect(fundImport(w, a, 60, w.day, undefined, check)).toBe(false)
  expect(bank.loans).toBe(40)
  expect(approvedRoom(w, a, check)).toBe(20)
  expect(fundImport(w, a, 20, w.day, undefined, check)).toBe(true)
  expect(bank.cash).toBe(0)
  expect(bank.loans).toBe(60)
  expect(bank.book.map((l) => [l.base, l.balance])).toEqual([[b.id, 40], [a.id, 20]])
})

it('waits for unfunded old cargo to settle and carries negative cash forward', () => {
  const w = coldWorld(0),
    b = w.bases.b0
  b.merchants = 50
  w.ships.old = {
    targetId: b.id,
    contract: { quantity: 5, unitPrice: 10 },
  } as Ship
  expect(importRoom(w, b)).toBe(0)
  expect(fundImport(w, b, 25)).toBe(false)
  delete w.ships.old
  expect(importRoom(w, b)).toBe(50)
  b.merchants = -40
  const bank = (w.factions[b.ownerId].bank = openBank())
  bank.cash = bank.equity = 1000
  expect(fundImport(w, b, 10)).toBe(false)
  expect(b.merchants).toBe(-40)
  expect(bank.loans).toBe(0)
})

it('clears a prior deficit from free reserves before funding a new purchase', () => {
  const w = coldWorld(0)
  const b = w.bases.b0
  b.merchants = -4
  const desk = {
    state: '稼働',
    reserves: 13,
    payroll: 8,
    arrears: 2,
  } as Business
  b.businesses = { 商社: desk }
  w.factions[b.ownerId].bank = openBank()
  expect(importRoom(w, b)).toBe(0)
  expect(fundImport(w, b, 1)).toBe(false)
  expect(desk.reserves).toBe(13)
  desk.reserves = 17
  expect(importRoom(w, b)).toBe(3)
  expect(fundImport(w, b, 3)).toBe(true)
  expect(desk.reserves).toBe(10)
  expect(b.merchants).toBe(3)
})

it('charges a refinance to the same bank and requires a record for larger deficits', () => {
  const w = coldWorld(0),
    b = w.bases.b0
  const bank = (w.factions[b.ownerId].bank = openBank())
  bank.cash = bank.equity = 400
  b.merchants = -1
  expect(importRoom(w, b)).toBe(99)
  b.merchants = -10
  expect(importRoom(w, b)).toBe(0)
  expect(fundImport(w, b, 1)).toBe(false)
  expect(bank.loans).toBe(0)
  b.merchantCredit = { owner: b.ownerId, repaid: 12 }
  expect(importRoom(w, b)).toBe(90)
  expect(fundImport(w, b, 91)).toBe(false)
  expect(fundImport(w, b, 90)).toBe(true)
  expect(b.merchants).toBe(90)
  expect(bank.loans).toBe(100)
  expect(bank.cash).toBe(300)
})

it('ages only the unpaid short lot while a longer shipment is at sea', () => {
  const w = createWorld(0),
    b = w.bases.b0
  const bank = (w.factions[b.ownerId].bank = openBank())
  bank.cash = bank.equity = 400
  w.day = START_DAY
  b.merchants = 0
  expect(fundImport(w, b, 50, w.day + 540)).toBe(true)
  hold(b, {}, 50)
  expect(fundImport(w, b, 30)).toBe(true)
  hold(b, {}, 30)
  const line = bank.book[0]
  expect(line.imports?.map((d) => d.due)).toEqual([
    START_DAY + 90,
    START_DAY + 630,
  ])
  b.merchants = 10
  collectPurchase(b, bank)
  expect(line.imports?.[0].amount).toBe(20)
  for (let q = 1; q <= 4; q++) {
    w.day = START_DAY + 90 * q
    creditMonth(w)
    if (q < 4) expect(line.imports?.[0].late).toBe(true)
  }
  expect(line.balance).toBe(50)
  expect(line.imports).toEqual([{ due: START_DAY + 630, amount: 50 }])
  expect(bank.writeOff).toBeCloseTo(20)
})

it('retains a quarter of the trading profit, capped by the monthly buffer', () => {
  const w = createWorld(0),
    b = w.bases.b0,
    p = b.plant!
  p.used.fill(0)
  b.infrastructure = undefined
  p.ownSales = 0
  b.businesses = {
    商社: { state: '稼働', reserves: 0, losses: 0 } as Business,
  }
  b.dividends = 0
  for (const retained of [20, 30]) {
    b.merchants = 80
    const flow = merchantFlow(b)
    flow.sales = 110
    flow.imports = 30
    settleMerchants(b, w.factions[b.ownerId])
    expect(b.businesses.商社.reserves).toBe(retained)
  }
  expect(b.dividends).toBe(130)
})

it('undoes the first draw when the same bank cannot finance both legs', () => {
  const w = coldWorld(0)
  const a = w.bases.b0,
    b = w.bases.b19
  const bank = (w.factions[a.ownerId].bank = openBank())
  bank.cash = 60
  bank.equity = 400
  a.merchants = 10
  b.merchants = 0
  const before = structuredClone(bank)
  expect(fundImport(w, a, 60, w.day, () => fundImport(w, b, 20))).toBe(false)
  expect(bank).toEqual(before)
  expect(a.merchants).toBe(10)
  expect(b.merchants).toBe(0)
})

it('can become overdue without a desk deficit when delivered export debt has priority', () => {
  const w = createWorld(0)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  const bank = (f.bank = openBank())
  bank.cash = bank.equity = 400
  w.day = START_DAY
  b.merchants = 0
  expect(fundImport(w, b, 30)).toBe(true)
  hold(b, {}, 30)
  expect(financePurchase(f, b, 20)).toBe(true)
  const line = bank.book[0]
  b.merchants = 25
  collectPurchase(b, bank, 20)
  expect(b.merchants).toBe(0)
  expect(line.imports?.[0].amount).toBe(25)
  expect(bank.loans).toBe(25)
  w.day += 90
  creditMonth(w)
  expect(line.imports?.[0].late).toBe(true)
  b.merchants = 30
  collectPurchase(b, bank)
  expect(b.merchants).toBe(5)
  expect(line.balance).toBe(0)
  expect(line.imports).toBeUndefined()
  expect(bank.writeOff).toBe(0)
})

it('limits repeated import draws against the last settled sales', () => {
  const w = coldWorld(0),
    b = w.bases.b0,
    bank = (w.factions[b.ownerId].bank = openBank())
  bank.cash = 500
  bank.equity = 400
  b.merchants = 0
  b.office = undefined
  const flow = merchantFlow(b)
  b.office!.last = { ...flow, sales: 20 }
  expect(importRoom(w, b)).toBe(30)
  expect(fundImport(w, b, 31)).toBe(false)
  expect(fundImport(w, b, 25)).toBe(true)
  hold(b, {}, 25)
  expect(importRoom(w, b)).toBe(5)
  expect(fundImport(w, b, 6)).toBe(false)
})

it('revalidates a ground invoice after a shared bank draw and pays earliest imports first', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { groundInput } = await import('./shippingCreditWasm')
  const { fundGroundImport } = await import('./importFunds')
  const initial = coldWorld(0)
  const f = initial.factions[initial.bases.b0.ownerId]
  const bank = (f.bank = openBank())
  f.budget = undefined
  bank.equity = bank.cash = 200
  const run = (w: typeof initial) => {
    const a = w.bases.b0,
      b = w.bases.b19
    const owner = w.factions[a.ownerId]
    a.merchants = b.merchants = 0
    a.businesses = {}
    expect(importRoom(w, a)).toBe(50)
    const opening = groundInput(w, a)
    const reservation = new Float64Array(opening)
    reservation[30] = 20
    reservation[31] = w.day + 100
    reservation[37] = 1
    const planned = { opening, reservation }
    expect(financePurchase(owner, b, 40)).toBe(true)
    expect(fundGroundImport(w, a, 20, w.day + 100, planned)).toBe(true)
    a.merchants = 0
    expect(fundImport(w, a, 15, w.day + 20)).toBe(true)
    a.merchants = 11
    collectPurchase(a, owner.bank!)
    return { bank: owner.bank, cash: a.merchants }
  }
  const ref = run(structuredClone(initial))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(run(initial)).toEqual(ref)
  expect(bank.book[1].imports?.map((x) => x.amount)).toEqual([4, 20])
  expect(e.world!.counts[221]).toBe(3)
  expect(e.world!.counts[224]).toBe(1)
  expect(e.world!.counts[42]).toBe(0)
})

it('checks maturity changes even when the total is unchanged and reuses a matching draw', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { groundInput } = await import('./shippingCreditWasm')
  const { fundGroundImport } = await import('./importFunds')
  const w = coldWorld(0)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  f.budget = undefined
  const bank = (f.bank = openBank())
  bank.equity = bank.cash = 1000
  b.merchants = 0
  b.businesses = {}
  const arrival = w.day + 20
  expect(fundImport(w, b, 30, arrival)).toBe(true)
  b.merchants = 0
  const first = bank.book[0].imports![0]
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  function plan() {
    const opening = groundInput(w, b)
    const reservation = e
      .world!.ledger(221, opening.length, (d) => {
        d.set(opening)
        d[30] = 11
        d[31] = arrival
      })
      .slice()
    return { opening, reservation }
  }
  const stale = plan()
  const due = first.due
  first.due += 90
  expect(fundGroundImport(w, b, 11, arrival, stale)).toBe(true)
  expect(bank.book[0].imports).toEqual([
    { due, amount: 11 },
    { due: due + 90, amount: 30 },
  ])
  expect(e.world!.counts[221]).toBe(2)
  b.merchants = 0
  const matching = plan()
  expect(fundGroundImport(w, b, 11, arrival, matching)).toBe(true)
  expect(e.world!.counts[221]).toBe(3)
  expect(bank.book[0].imports).toEqual([
    { due, amount: 22 },
    { due: due + 90, amount: 30 },
  ])
  expect(bank.loans).toBe(52)
})
