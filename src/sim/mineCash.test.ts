import { expect, it } from 'vitest'
import { close, settleCash } from './business'
import {
  advanceCargo,
  creditMonth,
  openBank,
  fundUntilPayment,
  withLoanIndex,
  repayCargo,
  turnoverLimit,
} from './credit'
import { START_DAY } from './core'
import { economy } from './economy'
import { createWorld, step } from './index'
import { settleMerchants } from './invoices'
import { bidPrice, displaced, shortage, type Port } from './portQuotes'
import { forfeit, recordSales } from './sales'
import { layOutBusiness } from './shapes'
import { reviewFactories } from './industrialPolicy'
import { paymentPlan } from './paymentPlan'
import type { Business, Ship } from './types'

const copper = 9
const mine = '銅鉱山'
const row = () => Array<number>(40).fill(0)
function town(shop: Partial<Business> = {}) {
  const w = createWorld(2026)
  for (let i = 0; i < 31; i++) step(w)
  const b = w.bases.b0 as Port
  const f = w.factions[b.ownerId]
  f.bank = openBank()
  f.bank.cash = f.bank.equity = 1e6
  const x = (b.businesses![mine] = layOutBusiness({
    state: '稼働',
    rate: 1,
    profit: 0,
    reserves: 0,
    losses: 0,
    reason: '',
    ...shop,
  }))
  b.dividends = b.merchants = 0
  const savings = () => b.households!.groups.reduce((a, g) => a + g.savings, 0)
  return { w, b, f, x, bank: f.bank, savings }
}
const sales = (transit: number) => ({
  collected: 0,
  revenue: 0,
  soldCost: 0,
  inventory: transit,
  transit,
  receipts: undefined,
  stockChange: 0,
  cost: 0,
})

it('keeps the cash that lasts until ships land before paying the owners', () => {
  const { b, x } = town({ reserves: 1000, capacity: 100 })
  recordSales(x, sales(600))
  settleCash(b, x)
  expect(x.reserves).toBeCloseTo(700, 8)
  // The month a ship lands is no reason to pay it all out.
  recordSales(x, sales(0))
  expect(x.float).toBeCloseTo(575, 8)
  // A firm that stops exporting returns the cash in the end.
  for (let i = 0; i < 300; i++) recordSales(x, sales(0))
  expect(x.float).toBeUndefined()
})

it('pays old wages out of its cash when nobody is left on the payroll', () => {
  const { b, x, savings } = town({
    reserves: 100,
    capacity: 500,
    payroll: 0,
    arrears: 60,
    delinquent: 4,
  })
  const before = savings()
  settleCash(b, x)
  expect(x.reserves).toBeCloseTo(40, 8)
  expect(savings() - before).toBeCloseTo(60, 4)
  expect(x.arrears).toBe(0)
  expect(x.delinquent).toBe(0)
})

it('lends on ordered goods at the quay, but not on goods nobody wants', () => {
  const { b, f, x } = town({ payroll: 1e9 })
  const p = b.plant
  b.enterpriseStock = { quantity: row(), value: row(), shipped: row() }
  b.enterpriseStock.quantity[copper] = p.stock[copper] = 100
  p.price[copper] = 4
  p.afloat = row()
  b.supplyOrders = row()
  p.inquiries = Array(15).fill(0)
  advanceCargo(b, f, mine, x, 0)
  expect(x.reserves).toBe(0)
  // Ten units per month make a thirty-unit shipment.
  p.inquiries[copper] = 10
  advanceCargo(b, f, mine, x, 0)
  expect(x.reserves).toBeCloseTo(0.5 * 30 * 4, 8)
  // Orders that lapse do not take this month's wages away.
  p.inquiries[copper] = 0
  x.reserves = 100
  x.payroll = 80
  advanceCargo(b, f, mine, x, 0)
  expect(x.reserves).toBeCloseTo(80, 8)
  expect(x.advanced).toBeCloseTo(40, 8)
})

it('pays wages and the bank out of cargoes that land after a closure', () => {
  const { w, b, f, x, bank, savings } = town({ arrears: 50, capacity: 10 })
  const p = b.plant
  p.used.fill(0)
  p.ownSales = 0
  p.salePrice![copper] = 2
  const s = (b.enterpriseStock = {
    quantity: row(),
    value: row(),
    shipped: row(),
    loaded: row(),
    landed: row(),
    paid: row(),
    aboard: row(),
    transit: row(),
    transitValue: row(),
  })
  s.aboard[copper] = s.transit[copper] = 100
  s.transitValue[copper] = 80
  bank.book.push({
    name: mine,
    base: b.id,
    principal: 70,
    balance: 70,
    rate: 0,
    age: 0,
    missed: 0,
    stake: 0,
    cargo: true,
  })
  bank.loans = 70
  close(w, b, mine, x)
  forfeit(b, [copper])
  expect(x.wageClaim).toBe(50)
  // The first half of the cargo.
  s.landed[copper] = s.paid[copper] = 50
  const cash = bank.cash,
    before = savings()
  settleMerchants(b, f)
  expect(savings() - before).toBeCloseTo(50, 4)
  expect(bank.cash - cash).toBeCloseTo(50, 8)
  expect(x.wageClaim).toBeUndefined()
  s.landed[copper] = s.paid[copper] = 50
  settleMerchants(b, f)
  // The owners keep what is left. Nothing goes to the merchants.
  expect(bank.cash - cash).toBeCloseTo(70, 8)
  expect(b.dividends).toBeCloseTo(80, 8)
  expect(s.transit[copper]).toBe(0)
})

it('limits substitution to basic goods, staples, raw materials and industrial inputs', () => {
  const { b } = town()
  const p = b.plant
  for (let i = 0; i < 40; i++) {
    p.used[i] = p.made[i] = 10
    p.stock[i] = p.target[i]
  }
  Object.assign(b.stock, b.reserves)
  p.productionCost = Array(40).fill(10)
  p.spoiled = p.unpaid = undefined
  const open = Array.from(p.made).flatMap((_, i) => (displaced(b, i) > 0 ? [i] : []))
  expect(open).toEqual([
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
    21, 22, 23, 24, 25, 26, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  ])
  for (let i = 0; i < 5; i++) expect(shortage(b, i)).toBeCloseTo(10, 8)
})

it('requires savings for switching staple suppliers but protects shortage orders', () => {
  const { b } = town()
  const p = b.plant
  const i = 31
  p.price[i] = 20
  p.productionCost = Array(40).fill(10)
  p.made[i] = 1
  p.target[i] = p.stock[i] = 100
  expect(bidPrice(b, i)).toBe(9)
  p.stock[i] = 1
  expect(bidPrice(b, i)).toBeGreaterThan(10)
})

it('uses up imported water and metal before its own works go on', () => {
  const { w, b } = town()
  b.stock.water = 1.05 * b.reserves.water
  b.stock.metal = 1.05 * b.reserves.metal
  b.meter = {
    made: [0, 0, 0, 0, 0],
    used: [0, 0, 0, 0, 0],
    inputs: [0, 0, 0, 0, 0],
  }
  const { water, metal } = b.stock
  economy(b, Math.max(w.day, START_DAY) + 1)
  expect(b.stock.water).toBeLessThan(water)
  expect(b.stock.water).toBeGreaterThan(b.reserves.water)
  expect(b.stock.metal).toBeLessThanOrEqual(metal)
  expect(b.stock.metal).toBeGreaterThan(b.reserves.metal)
  expect(b.meter.made[1]).toBeLessThan(1e-6 * metal)
})

it('replaces only paid local use above safe stock and deducts incoming orders', () => {
  const { b } = town()
  const p = b.plant
  p.target[15] = p.stock[15] = 1000
  p.made[15] = 10
  p.used[15] = 8
  p.spoiled = Array(40).fill(2)
  p.unpaid = Array(40).fill(1)
  p.productionCost = undefined
  expect(displaced(b, 15)).toBe(0)
  p.productionCost = Array(40).fill(10)
  expect(displaced(b, 15)).toBe(5)
  expect(shortage(b, 15, 3)).toBe(2)
  p.stock[15] = 679
  expect(displaced(b, 15)).toBe(0)
})

it('caps quay advances at the lesser of producer stock and physical stock', () => {
  const { b, f, x, bank } = town({ payroll: 1e9 })
  const p = b.plant
  const held = row()
  b.enterpriseStock = { quantity: held, value: row(), shipped: row() }
  p.afloat = row()
  p.inquiries = row()
  b.supplyOrders = row()
  p.price[copper] = 4
  p.stock[copper] = 100
  held[copper] = 70
  b.supplyOrders[copper] = 5
  p.inquiries[copper] = 10
  const cash = bank.cash
  advanceCargo(b, f, mine, x, 0)
  expect(x.advanced).toBe(70)
  p.inquiries[copper] = 100
  p.stock[copper] = 50
  advanceCargo(b, f, mine, x, 0)
  expect(x.advanced).toBe(100)
  p.stock[copper] = 100
  advanceCargo(b, f, mine, x, 0)
  expect(x.advanced).toBe(140)
  expect(cash - bank.cash).toBeCloseTo(140)
  expect(x.reserves).toBe(140)
})

function voyage(days: number) {
  const t = town({ payroll: 100, reserves: 20 })
  const { w, b, f } = t
  const p = b.plant
  p.inquiries = row()
  b.supplyOrders = row()
  p.used[copper] = p.made[copper] = 0
  p.spoiled = p.unpaid = undefined
  p.salePrice![copper] = 10
  const ledger = {
    quantity: row(),
    value: row(),
    shipped: row(),
    landed: row(),
    paid: row(),
    aboard: row(),
    transit: row(),
    transitValue: row(),
  }
  b.enterpriseStock = ledger
  ledger.aboard[copper] = ledger.transit[copper] = 100
  ledger.transitValue[copper] = 500
  w.ships = {
    cargo: {
      originId: b.id,
      route: { arrive: w.day + days },
      contract: { item: copper, goodsCr: 1000, seller: f.id },
    } as Ship,
  }
  w.lines = {}
  return {
    ...t,
    ledger,
    draw: () => withLoanIndex(() => fundUntilPayment(b, f), w),
  }
}

it.each([
  [30, 80],
  [31, 180],
  [90, 280],
  [300, 700],
])('funds the gap to a delivery in %i days only once', (days, expected) => {
  const { draw, x, bank } = voyage(days)
  draw()
  draw()
  expect(x.advanced).toBe(expected)
  expect(x.reserves).toBe(20 + expected)
  expect(bank.loans).toBe(expected)
  expect(bank.cash).toBe(1e6 - expected)
  expect(bank.book).toHaveLength(1)
})

it('uses the earliest eligible parcel and rebuilds the schedule on reload', () => {
  const { w, b, f, x, draw } = voyage(180)
  w.ships.soon = {
    originId: b.id,
    route: { arrive: w.day + 55 },
    parcels: [{ contract: { item: copper, goodsCr: 100 } }],
  } as Ship
  w.ships.resale = {
    originId: b.id,
    route: { arrive: w.day + 1 },
    contract: { item: copper, goodsCr: 900, resale: true },
  } as Ship
  const saved = JSON.parse(JSON.stringify(w)) as typeof w
  draw()
  withLoanIndex(
    () => fundUntilPayment(saved.bases[b.id], saved.factions[f.id]),
    saved,
  )
  expect(x.advanced).toBe(180)
  expect(saved.factions[f.id].bank!.book).toEqual(f.bank!.book)
})

it('finances unmade goods only for an active dated order and does not pledge stock twice', () => {
  const { w, b, x, draw, ledger } = voyage(30)
  w.ships = {}
  x.payroll = 10000
  x.reserves = 0
  b.plant.price[copper] = 8
  b.supplyOrders![copper] = 100
  b.plant.stock[copper] = 40
  ledger.quantity[copper] = 40
  w.lines = {
    line: { from: b.id, to: 'b1', cycle: 120 },
  } as unknown as typeof w.lines
  w.agreements = {
    line: {
      from: b.id,
      to: 'b1',
      item: copper,
      state: '有効',
      quantity: 100,
      interval: 30,
      unitPrice: 4,
      expires: w.day + 360,
      next: w.day + 30,
      seller: b.ownerId,
      buyer: w.bases.b1.ownerId,
    },
  } as unknown as typeof w.agreements
  expect(paymentPlan(w).get(b)?.get(copper)?.days).toBe(30)
  w.agreements!.line.reprice = true
  draw()
  expect(x.advanced).toBeUndefined()
  w.agreements!.line.reprice = false
  draw()
  expect(x.advanced).toBe(40 * 8 * 0.5 + 60 * 4 * 0.25)
})

it('sweeps only accepted cargo revenue even if the remaining shipment covers the loan', () => {
  const { w, b, x, f, draw, ledger, bank } = voyage(90)
  draw()
  b.factories = [mine]
  x.reserves = 1e12
  ledger.landed[copper] = 20
  ledger.paid[copper] = 12
  const pending: Array<() => void> = []
  reviewFactories(w, b, f, pending, {})
  for (const finish of pending) finish()
  expect(x.revenue).toBe(120)
  expect(x.advanced).toBe(160)
  expect(bank.loans).toBe(160)
  expect(bank.cash).toBe(1e6 - 160)
  expect(ledger.transit[copper]).toBe(80)
})

it('protects wages and never collects more than cash or principal', () => {
  const { b, x, f, draw, bank } = voyage(90)
  draw()
  x.reserves = 30
  x.arrears = 10
  repayCargo(b, f, mine, x, 500)
  expect(bank.loans).toBe(280)
  x.arrears = 0
  repayCargo(b, f, mine, x, 500)
  expect(x.reserves).toBe(0)
  expect(bank.loans).toBe(250)
  x.reserves = 1000
  repayCargo(b, f, mine, x, 500)
  expect(x.advanced).toBeUndefined()
  expect(bank.cash).toBe(1e6)
  expect(x.reserves).toBe(750)
})

function waitingMine() {
  const t = voyage(60)
  const { w, x, b, ledger } = t
  w.ships = {}
  ledger.transit[copper] = ledger.aboard[copper] = 0
  ledger.quantity[copper] = b.plant.stock[copper] = 10
  b.plant.price[copper] = 4
  b.plant.inquiries![copper] = 5
  x.turnoverTrend = 150
  x.earningsTrend = 12
  return t
}

it('bridges only the wait for merchant pickup on past sales without booking a sale', () => {
  const { w, b, x, bank, draw } = waitingMine()
  const before = x.revenue
  expect(paymentPlan(w).get(b)?.get(copper)?.days).toBe(90)
  draw()
  draw()
  expect(x.advanced).toBe(245)
  expect(x.reserves).toBe(265)
  expect(x.revenue).toBe(before)
  expect(bank.loans).toBe(245)
  expect(bank.book).toHaveLength(1)
  expect(bank.cash).toBe(1e6 - 245)
})

it('uses the next sailing without the merchant voyage to limit a speculative draw', () => {
  const { w, b, x, draw } = waitingMine()
  w.lines = {
    line: {
      from: b.id,
      to: 'b1',
      item: copper,
      start: w.day - 90,
      last: w.day - 30,
      interval: 60,
      quantity: 10,
      trips: 2,
      profit: 1,
      misses: 0,
      cycle: 120,
      next: w.day + 30,
      seller: b.ownerId,
      buyer: w.bases.b1.ownerId,
    },
  }
  draw()
  expect(x.advanced).toBe(80)
  expect(x.reserves).toBe(100)
})

it('reduces credit with losses and arrears and excludes impaired borrowers', () => {
  const { x, draw } = waitingMine()
  expect(turnoverLimit(x)).toBe(450)
  x.losses = 3
  expect(turnoverLimit(x)).toBe(150)
  x.delinquent = 1
  expect(turnoverLimit(x)).toBe(75)
  x.delinquent = 3
  draw()
  expect(x.advanced).toBeUndefined()
  x.delinquent = 0
  x.losses = 9
  expect(turnoverLimit(x)).toBe(0)
  x.losses = 0
  x.badDebt = 10
  draw()
  expect(x.advanced).toBeUndefined()
})

it('requires actual export exposure, a sales history and a solvent lender', () => {
  const { b, f, x, bank, draw, ledger } = waitingMine()
  x.turnoverTrend = undefined
  draw()
  expect(x.advanced).toBeUndefined()
  x.turnoverTrend = 150
  bank.crisis = true
  draw()
  expect(x.advanced).toBeUndefined()
  bank.crisis = false
  ledger.quantity[copper] = 0
  draw()
  advanceCargo(b, f, mine, x, 0)
  expect(x.advanced).toBeUndefined()
  ledger.quantity[copper] = 10
  b.plant.inquiries![copper] = 0
  draw()
  advanceCargo(b, f, mine, x, 0)
  expect(bank.loans).toBe(0)
})

it('limits the outstanding export loan across repeated draws without recalling it on an equity drop', () => {
  const { x, draw, bank } = waitingMine()
  x.turnoverTrend = 200 // Keep the 1.5-month line above the requested draw.
  bank.equity = 1000
  draw()
  expect(x.advanced).toBe(250)
  x.reserves = 0
  draw()
  expect(bank.loans).toBe(250)
  bank.equity = 500
  x.reserves = 200
  draw()
  expect(x.reserves).toBe(200)
  expect(bank.loans).toBe(250)
  expect(bank.book).toHaveLength(1)
})

it('protects overdue and current wages when the limit falls', () => {
  const { b, f, x, draw, bank } = waitingMine()
  x.turnoverTrend = 200 // Keep the 1.5-month line above the requested draw.
  draw()
  const loan = bank.book[0]
  x.turnoverTrend = 0
  x.arrears = 40
  x.reserves = 145
  advanceCargo(b, f, mine, x, 0)
  expect(x.reserves).toBe(140)
  expect(loan.balance).toBe(280 - 5)
})

it('clears a missed payment on full interest even below the original credit limit', () => {
  const { w, x, draw, bank } = waitingMine()
  x.turnoverTrend = 200 // Keep the 1.5-month line above the requested draw.
  draw()
  const loan = bank.book[0]
  x.turnoverTrend = 0
  w.day = START_DAY
  x.reserves = 0
  creditMonth(w)
  expect(loan.missed).toBe(1)
  w.day += 90
  for (let n = 0; n < 4; n++) {
    x.reserves = 100
    creditMonth(w)
    expect(loan.missed).toBe(0)
    expect(x.reserves).toBeLessThan(100)
    w.day += 90
  }
  expect(bank.book).toContain(loan)
  expect(x.advanced).toBe(280)
})

it('keeps crisis advances within confirmed receipts and proven earnings', () => {
  const { x, bank, draw } = voyage(90)
  bank.crisis = true
  bank.stress = 0.75
  x.profit = x.earningsTrend = 40
  x.turnoverTrend = 500
  x.badDebt = 20
  draw()
  expect(bank.loans).toBe(0)
  x.badDebt = undefined
  draw()
  draw()
  expect(bank.loans).toBeCloseTo(30)
  expect(x.reserves).toBeCloseTo(50)
})

it('increases the advance only for profitable contracts with inputs, net of the deposit', () => {
  function draw(missing: boolean, price: number, deposit: number) {
    const { w, b, f, bank } = voyage(30)
    const i = 15
    w.ships = {}
    b.businesses!.製鋼所 = layOutBusiness({
      state: '稼働',
      rate: 1,
      profit: 0,
      reserves: 0,
      losses: 0,
      reason: '',
      payroll: 10000,
    })
    b.supplyOrders![i] = 100
    b.plant.price.fill(1)
    b.plant.price[i] = price
    b.plant.productionCost![i] = 3
    b.plant.stock[7] = missing ? 0 : 1000
    b.stock.energy = b.reserves.energy
    b.stock.metal = b.reserves.metal
    w.lines = {
      line: { from: b.id, to: 'b1', cycle: 60 },
    } as unknown as typeof w.lines
    w.agreements = {
      line: {
        from: b.id,
        to: 'b1',
        item: i,
        state: '有効',
        quantity: 100,
        interval: 30,
        unitPrice: price,
        expires: w.day + 360,
        next: w.day + 30,
        seller: b.ownerId,
        buyer: w.bases.b1.ownerId,
        deposit,
      },
    } as unknown as typeof w.agreements
    withLoanIndex(() => fundUntilPayment(b, f), w)
    expect(bank.cash + bank.loans).toBeCloseTo(1e6)
    return bank.loans
  }
  expect(draw(true, 4, 0)).toBeCloseTo(100)
  expect(draw(false, 3, 0)).toBeCloseTo(75)
  expect(draw(false, 4, 0)).toBeGreaterThan(100)
  expect(draw(false, 4, 400)).toBe(0)
})

it.each([
  [2, false, false],
  [2, true, true],
  [24, true, false],
  [25, false, false],
  [25, true, false],
] as const)(
  'repays only the shipping port with %i loans (index %s, local first %s)',
  (size, indexed, localFirst) => {
    const { b, x, f, draw, bank } = voyage(90)
    draw()
    const own = bank.book[0]
    const other = { ...own, base: 'another-port', balance: 100 }
    if (localFirst) bank.book.push(other)
    else bank.book.unshift(other)
    while (bank.book.length < size) bank.book.push({ ...other })
    bank.loans += (size - 1) * 100
    const total = bank.loans
    const cash = { ...x, advanced: 380, reserves: 60 }
    const pay = () => repayCargo(b, f, mine, cash, 40)
    if (indexed) withLoanIndex(pay)
    else pay()
    expect(other.balance).toBe(100)
    expect(own.balance).toBe(240)
    expect(x.advanced).toBe(240)
    expect(cash.advanced).toBe(340)
    expect(cash.reserves).toBe(20)
    expect(bank.loans).toBe(total - 40)
    expect(bank.cash).toBe(1e6 - 240)
  },
)

it('leaves cash and the loan book intact when the port has no matching cargo debt', () => {
  const { b, x, f, draw, bank } = voyage(90)
  draw()
  const own = bank.book[0]
  bank.book = [
    { ...own, base: 'another-port' },
    { ...own, cargo: false },
    { ...own, name: '製鋼所' },
  ]
  bank.loans = 3 * own.balance
  const before = structuredClone(bank)
  const reserves = x.reserves
  repayCargo(b, f, mine, x, 40)
  expect(bank).toEqual(before)
  expect(x.reserves).toBe(reserves)
  expect(x.advanced).toBe(280)
})

it('discounts the unsecured inquiry line by unpaid payroll without calling old principal', () => {
  const { x, draw, bank } = waitingMine()
  x.arrears = 100
  draw()
  // Half the unsecured line plus half of the 40 Cr stock.
  expect(x.advanced).toBe(132.5)
  x.arrears = 200
  x.reserves = 400
  draw()
  expect(bank.loans).toBe(132.5)
  expect(x.reserves).toBe(400)
})

it('keeps the invoice bridge for a producer owing wages', () => {
  const { x, draw } = voyage(300)
  x.earningsTrend = 12
  x.turnoverTrend = 150
  x.arrears = 100
  draw()
  expect(x.advanced).toBe(1080)
})

it('uses the earliest pickup only until a dated order supersedes it', () => {
  const { w, b } = waitingMine()
  const route = { from: b.id, to: 'b1', cycle: 120, item: copper,
    seller: b.ownerId, buyer: w.bases.b1.ownerId, next: w.day + 12 }
  w.lines = { a: route, b: { ...route, next: w.day + 6 } } as unknown as typeof w.lines
  const row = () => paymentPlan(w).get(b)?.get(copper)
  expect(row()?.days).toBe(6)
  b.supplyOrders![copper] = 20
  w.agreements = { a: { ...route, state: '有効', next: w.day + 30,
    quantity: 20, interval: 30, expires: w.day + 360, unitPrice: 4 } } as unknown as typeof w.agreements
  expect(row()?.days).toBe(30)
  expect(row()?.waiting).toBeUndefined()
})
