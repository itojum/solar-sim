import { YEAR, relationKey } from './core'
import { reviewServices, serviceOrders, supplies } from './services'
import { businessDebt, openBank } from './credit'
import { serviceProductivity } from './serviceProductivity'
import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import {
  channels,
  relayRate,
  reserveClients,
  reserveMonthlyClients,
  settleClients,
  localClients,
  remoteClients,
} from './clientServices'

it('matches corporate receipts with purchases in both money and provider volume', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  for (const k of channels) {
    let bought = 0,
      sold = 0,
      received = 0,
      supplied = 0
    for (const b of Object.values(w.bases)) {
      const c = b.serviceMarket?.[k].clients
      if (!c) continue
      expect(c.bought).toBeLessThanOrEqual(c.budget + 1e-6)
      bought += c.bought
      sold += c.sales
      received += c.received
      supplied += c.supplied
    }
    expect(bought).toBeGreaterThan(0)
    expect(bought).toBeCloseTo(sold, 5)
    expect(received).toBeCloseTo(supplied, 4)
  }
})
it('protects basic orders and releases unspent balances without creating funds', () => {
  const b = createWorld(0).bases.b0
  const shop = b.businesses!.製鋼所
  Object.assign(shop, {
    state: '稼働',
    newHire: false,
    reserves: 110,
    workers: 1,
    payroll: 100,
    turnoverTrend: 10000,
    arrears: 0,
  })
  b.businesses = { 製鋼所: shop }
  b.businessOffice = undefined
  b.stock.energy = 1
  const m = b.serviceMarket!.情報通信
  Object.assign(m, { capacity: 10, basic: 10, orders: 12, price: 1 })
  const book = reserveClients(b)!
  expect(shop.reserves).toBeCloseTo(100)
  localClients(b, '情報通信')
  expect(m.clients!.sales).toBe(0)
  settleClients(b, book)
  expect(shop.reserves).toBeCloseTo(110)
  expect(shop.serviceCoverage).toBe(0)
  shop.reserves = 0
  reserveClients(b)
  expect(m.clients!.budget).toBe(0)
})

it('rewards fulfilled work without penalising unfunded orders or legacy saves', () => {
  expect(serviceProductivity()).toBe(1)
  expect(serviceProductivity(0)).toBe(1)
  expect(serviceProductivity(0.5)).toBe(1.03)
  expect(serviceProductivity(1)).toBe(1.06)
  expect(serviceProductivity(1, 5)).toBeCloseTo(1.09)
  expect(serviceProductivity(0, 5)).toBe(1)
})

it('compares foreign bids by quality, books only delivered work and limits hiring on inquiries', () => {
  const w = createWorld(2026)
  const a = w.bases.b0,
    b = w.bases.b1
  const key = relationKey(a.ownerId, b.ownerId)
  w.relations[key] = 80
  for (const site of [a, b]) {
    site.stock.energy = 1
    Object.assign(site.serviceMarket!.情報通信, { need: 1, served: 1 })
    Object.assign(site.serviceMarket!['金融・保険'], {
      price: 1,
      quality: 1,
      orders: 0,
      served: 0,
      remoteOut: 0,
      remoteIncome: 0,
      capacity: 0,
      imports: 0,
      exports: 0,
      clients: { budget: 0, sales: 0, bought: 0, received: 0, supplied: 0 },
    })
  }
  const seller = a.serviceMarket!['金融・保険'],
    buyer = b.serviceMarket!['金融・保険']
  buyer.clients!.budget = 50
  seller.price = 2
  seller.capacity = 5
  const clear = () => remoteClients(w, [b, a], '金融・保険')
  clear()
  expect(seller.clients!.sales).toBe(0)
  seller.quality = 3
  w.relations[key] = -100
  clear()
  expect(seller.clients!.inquiries).toBeUndefined()
  expect(buyer.imports).toBe(0)
  w.relations[key] = 80
  clear()
  expect(seller.clients!.inquiries).toBe(40)
  expect(seller.clients!.foreignSales).toBe(10)
  expect(buyer.clients!.received).toBe(15)
  expect(seller.clients!.supplied).toBe(15)
  expect(seller.capacity).toBe(0)
  expect(seller.exports).toBe(10)
  expect(buyer.imports).toBe(10)
  expect(serviceOrders(seller)).toBeCloseTo(11.5)
  expect(serviceOrders({ ...seller, clients: undefined })).toBe(0)
  expect(serviceOrders(buyer)).toBeCloseTo(40)
  expect(serviceOrders(buyer, 2)).toBeCloseTo(2)
  expect(serviceOrders(buyer, 0)).toBe(0)
  clear()
  expect(seller.clients!.inquiries).toBe(80)
  expect(seller.clients!.sales).toBe(10)
})

it('limits research licenses to active research, returns the excess, and pays no royalty twice', () => {
  const b = createWorld(2026).bases.b0
  const shop = b.businesses!.製鋼所
  b.businesses = { 製鋼所: shop }
  Object.assign(shop, {
    workers: 10,
    payroll: 1000,
    turnoverTrend: 10000,
    reserves: 10000,
    newHire: false,
    state: '稼働',
  })
  b.stock.energy = 10
  b.equipment!.製鋼所.tools = 4
  const book = reserveClients(b)!
  const m = b.serviceMarket!['教育・職業訓練']
  Object.assign(m, { price: 1, capacity: 1000, orders: 0, basic: 0 })
  expect(m.clients!.budget).toBeGreaterThan(2)
  Object.assign(b.academy!, { researchers: 0, spent: 2 })
  localClients(b, '教育・職業訓練')
  expect(m.clients!.sales).toBe(0)
  b.academy!.researchers = 1
  localClients(b, '教育・職業訓練')
  localClients(b, '教育・職業訓練')
  expect(m.clients!.sales).toBeCloseTo(2)
  expect(m.clients!.bought).toBeCloseTo(2)
  expect(b.academy!.spent).toBe(2)
  b.businessOffice = undefined
  settleClients(b, book)
  expect(shop.clientCost).toBeCloseTo(2)
  expect(shop.reserves).toBeCloseTo(9998)
})

it('charges only the local business for outstanding loan servicing and funds software from cash', () => {
  const b = createWorld(2026).bases.b0
  const bank = openBank()
  const loan = {
    base: b.id,
    name: '製鋼所',
    principal: 5000,
    stake: 0,
    balance: 3000,
    rate: 0.09,
    missed: 0,
    age: 0,
  }
  bank.book.push(loan, { ...loan, home: true }, { ...loan, base: 'other' })
  const debt = businessDebt(bank, b.id)!
  expect(debt.get('製鋼所')).toBe(3000)
  const shop = b.businesses!.製鋼所
  Object.assign(shop, {
    newHire: false,
    state: '稼働',
    workers: 1,
    payroll: 100,
    reserves: 1e10,
  })
  b.businesses = { 製鋼所: shop }
  const copy = structuredClone(b)
  reserveClients(copy)
  const book = reserveClients(b, debt)!
  const m = b.serviceMarket!.情報通信
  expect(
    b.serviceMarket!['金融・保険'].clients!.budget -
      copy.serviceMarket!['金融・保険'].clients!.budget,
  ).toBeCloseTo((3000 * 0.012 * 30) / YEAR)
  expect(m.clients!.softwareBudget).toBeGreaterThan(0)
  m.clients!.bought = m.clients!.budget / 2
  settleClients(b, book)
  expect(m.clients!.softwarePaid).toBeCloseTo(m.clients!.softwareBudget! / 2)
  expect(loan.balance).toBe(3000)
})

it.each([100, 120])(
  'settles prepaid services once before taxes and loss decisions at revenue %i',
  (revenue) => {
    const b = createWorld(0).bases.b0
    const shop = b.businesses!.医療
    b.businesses = { 医療: shop }
    Object.assign(shop, {
      reserves: 200,
      payroll: 87,
      workers: 1,
      losses: 2,
      state: '稼働',
      newHire: false,
      turnoverTrend: 1000,
      earningsTrend: 0,
      arrears: 0,
      stockChange: 0,
      subsidy: 0,
    })
    const book = reserveClients(b)!
    const bank = b.serviceMarket!['金融・保険'].clients!
    bank.bought = 5
    expect(bank.budget).toBeGreaterThanOrEqual(5)
    b.businessOffice = undefined
    Object.assign(b.serviceMarket!.医療, {
      served: revenue,
      price: 1,
      orders: revenue,
      remoteIn: 0,
      remoteIncome: 0,
    })
    settleClients(b, book, true)
    reviewServices(b, true)
    const net = revenue * (1 - supplies) - 87 - 5
    expect(shop.profit).toBeCloseTo(net)
    expect(shop.reserves).toBeCloseTo(200 + net - 0.2 * Math.max(0, net))
    expect(shop.earningsTrend).toBeCloseTo(net * 0.15)
    expect(shop.losses).toBe(net < 0 ? 3 : 0)
  },
)

it('returns only excess withholding when a closed production ledger crosses into loss', () => {
  const b = createWorld(0).bases.b0
  const shop = b.businesses!.製鋼所
  b.businesses = { 製鋼所: shop }
  Object.assign(shop, {
    reserves: 200,
    payroll: 80,
    workers: 1,
    state: '稼働',
    newHire: false,
    turnoverTrend: 1000,
    profit: 3,
    earningsTrend: 3,
  })
  const book = reserveClients(b)!
  b.serviceMarket!['金融・保険'].clients!.bought = 5
  b.businessOffice = undefined
  settleClients(b, book, true)
  expect(shop.profit).toBeCloseTo(-2)
  expect(shop.reserves).toBeCloseTo(200 - 5 + 0.6)
  expect(shop.earningsTrend).toBeCloseTo(3 - 0.15 * 5)
})

it('batches distant jobs only on active orbital links and releases unfilled telemetry', () => {
  const w = createWorld(3),
    b = w.bases.b0,
    h = w.bases.b1
  b.bodyId = 'mars'
  b.stock.energy = 1
  b.orbitalLink = {
    owner: b.ownerId,
    crew: 50,
    mw: 1000,
    gridFuel: 0,
    freightFuel: 0,
    hullMetal: 0,
  }
  expect(relayRate(h, b, 0.5)).toBeCloseTo(2 / 3)
  b.blockade = h.ownerId
  expect(relayRate(h, b, 0.5)).toBe(0.5)
  delete b.blockade
  const shop = b.businesses!.製鋼所
  Object.assign(shop, {
    state: '稼働',
    newHire: false,
    workers: 10,
    reserves: 500,
    payroll: 100,
    arrears: 0,
  })
  b.businesses = { 製鋼所: shop }
  const book = reserveClients(b)!
  const it = b.serviceMarket!.情報通信.clients!
  expect(it.telemetryBudget).toBeGreaterThan(0)
  settleClients(b, book)
  expect(shop.reserves).toBeCloseTo(500)
  expect(it.telemetryPaid).toBe(0)
})

it('keeps prior coverage until an unfunded client settles, then accepts new funding', () => {
  const b = createWorld(2026).bases.b0
  const x = b.businesses!.製鋼所
  Object.assign(x, {
    workers: 8, payroll: 40, newHire: false, state: '稼働',
    reserves: 120, customerFunds: 80, serviceCoverage: 0.75,
    arrears: 0, merchantDue: 0, advanced: 0, float: 0, cost: undefined,
  })
  b.businesses = { 製鋼所: x }
  b.equipment!.製鋼所.tools = 2
  b.bodyId = 'mars'
  b.stock.energy = 1
  b.blockade = undefined
  const copy = structuredClone(b)
  const full = reserveClients(copy)!
  const monthly = reserveMonthlyClients(b)!
  expect(monthly.tickets).toHaveLength(0)
  expect(full.tickets).toHaveLength(1)
  expect(x.serviceCoverage).toBe(0.75)
  expect(b.serviceMarket!.情報通信.clients!.telemetryBudget).toBe(0)
  expect(b.serviceMarket).toEqual(copy.serviceMarket)
  settleClients(copy, full, true)
  settleClients(b, monthly, true)
  expect(x).toEqual(copy.businesses!.製鋼所)
  expect(x.serviceCoverage).toBe(0)
  expect(x.reserves).toBe(120)
  x.customerFunds = 0
  const next = reserveMonthlyClients(b)!
  expect(next.tickets).toHaveLength(1)
  const data = b.serviceMarket!.情報通信.clients!
  data.bought = data.budget
  settleClients(b, next, true)
  expect(x.serviceCoverage).toBeGreaterThan(0)
  expect(x.reserves).toBeLessThan(120)
})

it('drops old tickets when a workplace closes between monthly reservations', () => {
  const b = createWorld(2026).bases.b0
  const shop = b.businesses!.製鋼所
  Object.assign(shop, {
    state: '稼働',
    newHire: false,
    workers: 1,
    payroll: 10,
    reserves: 100,
    customerFunds: 0, merchantDue: 0, advanced: 0, float: 0, arrears: 0,
  })
  b.businesses = { 製鋼所: shop }
  const book = reserveMonthlyClients(b)!
  expect(book.tickets).toHaveLength(1)
  settleClients(b, book)
  shop.state = '閉鎖'
  const cash = shop.reserves
  const next = reserveMonthlyClients(b)!
  expect(next.tickets).toHaveLength(0)
  expect(next.office).toBe(0)
  settleClients(b, next)
  expect(shop.reserves).toBe(cash)
})

it('moves inquiries past spent licences but keeps a sold-out research host', () => {
  const w = createWorld(2026)
  const first = w.bases.b0, next = w.bases.b1
  const buyer = w.bases.b2, peer = w.bases.b3
  next.ownerId = first.ownerId = 'f0'
  peer.ownerId = buyer.ownerId = 'f1'
  w.relations[relationKey(first.ownerId, buyer.ownerId)] = 80
  const channel = '教育・職業訓練'
  for (const b of [first, next, buyer, peer]) {
    const seller = b === first || b === next
    b.blockade = undefined
    b.stock.energy = 1
    Object.assign(b.serviceMarket!.情報通信, { need: 1, served: 1 })
    Object.assign(b.serviceMarket![channel], {
      price: b === first ? 1 : 2,
      quality: 1, served: 0, remoteOut: 0, capacity: seller ? 1 : 0,
      clients: { budget: seller ? 0 : 5, bought: 0, sales: 0, supplied: 0, received: 0 },
    })
    if (seller) Object.assign(b.academy!, { researchers: 1, spent: b === first ? 1 : 10 })
  }
  remoteClients(w, [first, next, buyer, peer], channel)
  expect(buyer.serviceMarket![channel].clients!.bought).toBe(3)
  expect(peer.serviceMarket![channel].clients!.bought).toBe(0)
  expect(first.serviceMarket![channel].clients!.inquiries).toBe(2)
  expect(next.serviceMarket![channel].clients!.inquiries).toBe(5)
})
