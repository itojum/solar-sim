import { expect, it } from 'vitest'
import { close, settleCash } from './business'
import { advanceCargo, openBank } from './credit'
import { START_DAY } from './core'
import { economy } from './economy'
import { createWorld, step } from './index'
import { settleMerchants } from './invoices'
import { displaced, shortage, type Port } from './portQuotes'
import { forfeit, recordSales } from './sales'
import { layOutBusiness } from './shapes'
import type { Business } from './types'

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

it('limits substitution to raw materials and industrial inputs', () => {
  const { b } = town()
  const p = b.plant
  for (let i = 0; i < 40; i++) {
    p.used[i] = p.made[i] = 10
    p.stock[i] = p.target[i]
  }
  Object.assign(b.stock, b.reserves)
  p.productionCost = Array(40).fill(10)
  p.spoiled = p.unpaid = undefined
  const open = p.made.flatMap((_, i) => (displaced(b, i) > 0 ? [i] : []))
  expect(open).toEqual([
    0, 1, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
    24, 25, 33, 34, 35, 36,
  ])
  expect(shortage(b, 1)).toBeCloseTo(10, 8)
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
