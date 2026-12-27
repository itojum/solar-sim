import { serviceProductivity } from './serviceProductivity'
import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import {
  channels,
  reserveClients,
  settleClients,
  localClients,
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
})
