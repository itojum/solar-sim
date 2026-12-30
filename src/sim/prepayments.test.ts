import { commission } from './investment'
import { clearRuins } from './industrialPolicy'
import { buyForExport, reviewOreLots } from './warehouse'
import { sellOutput } from './sales'
import { settleCash } from './business'
import { START_DAY, YEAR } from './core'
import { cancelOrders } from './recall'
import { expect, it } from 'vitest'
import { createWorld, relationKey } from './index'
import { dueAgreements, ordersByPort, type Agreement } from './agreements'
import { settleContract, type Contract } from './commerce'
import {
  paymentTerms,
  fundShipment,
  loadPayment,
  repayMerchants,
  reserveLot,
} from './prepayments'
import { credit, lineKey, recordShipment } from './lines'
import { creditMonth, openBank } from './credit'
import { layOutBusiness, layOutWorld } from './shapes'
import { paymentPlan } from './paymentPlan'
import type { Ship } from './types'

const item = 15
function pair() {
  const w = createWorld(2026)
  const [from, to] = Object.values(w.bases).filter(
    (b, i, all) => all.findIndex((x) => x.ownerId === b.ownerId) === i,
  )
  to.bodyId = 'mars'
  w.relations[relationKey(from.ownerId, to.ownerId)] = 95
  const f = w.factions[to.ownerId]
  f.bank = openBank()
  f.tradeProfit = 5e7
  from.merchants = 0
  to.merchants = 1000
  const x = ((from.businesses ??= {}).製鋼所 = layOutBusiness({
    state: '稼働',
    reason: '',
    profit: 0,
    reserves: 0,
    losses: 0,
    rate: 1,
    earningsTrend: 10,
  }))
  from.plant!.price[item] = 10
  const p = to.plant!
  p.stock[item] = p.made[item] = 0
  p.target[item] = p.used[item] = 10
  const key = lineKey(from, to, item)
  recordShipment(w, from, to, item, 10, 3, 120)
  const a: Agreement = {
    from: from.id,
    to: to.id,
    item,
    buyer: to.ownerId,
    seller: from.ownerId,
    start: w.day,
    expires: w.day + 360,
    next: w.day + 30,
    interval: 30,
    quantity: 10,
    unitPrice: 10,
    ordered: 10,
    inTransit: 10,
    delivered: 0,
    renewals: 0,
    misses: 0,
    state: '有効',
    reason: '',
  }
  w.agreements = { [key]: a }
  const c: Contract = {
    item,
    quantity: 10,
    unitPrice: 10,
    cost: 80,
    goodsCr: 100,
    seller: a.seller,
    buyer: a.buyer,
  }
  const ship = {
    originId: from.id,
    targetId: to.id,
    ownerId: a.seller,
    contract: c,
    agreement: { key, start: a.start, quantity: 10 },
  } as Ship
  return { w, from, to, x, f, a, key, c, ship }
}

it('locks terms for the lot and revisits both ratings on renewal', () => {
  const { w, from, to, a, x, f } = pair()
  expect(paymentTerms(w, from, to, item, a)).toMatchObject({
    deposit: 30,
    loading: 40,
    acceptance: 30,
  })
  a.inTransit = 0
  a.delivered = 10
  expect(paymentTerms(w, from, to, item, a)).toMatchObject({
    seller: 1,
    buyer: 1,
    deposit: 35,
    loading: 30,
    acceptance: 35,
  })
  f.bank!.crisis = true
  expect(reserveLot(w, a, 100)).toBe(45)
  x.delinquent = 2
  f.bank!.crisis = false
  expect(paymentTerms(w, from, to, item, a).deposit).toBe(45)
  a.reprice = true
  expect(paymentTerms(w, from, to, item, a)).toMatchObject({
    seller: -1,
    buyer: 1,
    deposit: 15,
    loading: 40,
    acceptance: 45,
  })
  a.delivered = 4
  x.delinquent = 0
  to.merchants = -credit(w, to)
  expect(paymentTerms(w, from, to, item, a)).toMatchObject({
    seller: -1,
    buyer: -1,
    deposit: 25,
    loading: 50,
    acceptance: 25,
  })
})

it('charges the deposit once, funds only the difference on loading and preserves it on reload', () => {
  const { w, from, to, x, a, c, ship, key } = pair()
  ordersByPort(w)
  ordersByPort(w)
  expect(x.customerFunds).toBe(30)
  expect(to.merchants).toBe(970)
  expect(x.revenue).toBeUndefined()
  expect(loadPayment(w, from, to, c, a, 39)).toBe(false)
  expect(a.deposit).toBe(30)
  expect(loadPayment(w, from, to, c, a, 40)).toBe(true)
  expect(a.deposit).toBeUndefined()
  expect(x.reserves).toBe(70)
  expect(to.merchants).toBe(930)
  w.ships = {
    test: { ...ship, route: { arrive: w.day + 90, depart: w.day } } as Ship,
  }
  expect(paymentPlan(w).get(from)?.get(item)?.afloat).toBe(30)
  const copy = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(copy)
  expect(copy.agreements![key].payment).toEqual(a.payment)
  expect(copy.bases[from.id].businesses!.製鋼所.customerFunds).toBe(70)
  expect(copy.ships.test.contract?.prepaid).toBe(70)
})

it.each([10, 4, 0])(
  'nets the advance exactly once for %i accepted units',
  (accepted) => {
    const { w, from, to, x, a, c, ship } = pair()
    expect(loadPayment(w, from, to, c, a, 100)).toBe(true)
    expect(x.customerFunds).toBe(70)
    to.plant!.target[item] = accepted
    settleContract(w, ship, accepted > 0)
    const invoice = w.unposted!.at(-1)!
    expect(invoice.value).toBeCloseTo(accepted * 10)
    expect(to.merchants).toBeCloseTo(1000 - invoice.value - invoice.tariff)
    expect(x.customerFunds).toBeUndefined()
    expect(x.reserves).toBe(0)
    const n = w.unposted!.length
    settleContract(w, ship, true)
    expect(w.unposted).toHaveLength(n)
  },
)

it('refunds an expired order even after spending the advance, then reimburses the guarantor', () => {
  const { w, a, to, from, x } = pair()
  ordersByPort(w)
  x.reserves = 5
  a.misses = 6
  dueAgreements(w)
  dueAgreements(w)
  expect(a.state).toBe('終了')
  expect(to.merchants).toBe(1000)
  expect(from.merchants).toBe(-25)
  expect(x.merchantDue).toBe(25)
  expect(x.reserves).toBe(0)
  x.reserves = 40
  repayMerchants(from, x, x)
  expect(x.reserves).toBe(15)
  expect(from.merchants).toBe(0)
})

it('refunds the next deposit and both onboard lots before cancellation, even on repeat calls', () => {
  const { w, from, to, c, a, x, ship } = pair()
  const parcel = { ...c }
  loadPayment(w, from, to, c, a, 100)
  loadPayment(w, from, to, parcel, a, 100)
  reserveLot(w, a, 100)
  ship.parcels = [{ contract: parcel }]
  expect(x.reserves).toBe(170)
  cancelOrders(w, ship, from)
  cancelOrders(w, ship, from)
  expect(x.reserves).toBe(0)
  expect(to.merchants).toBe(1000)
  expect(x.customerFunds).toBeUndefined()
  expect(a.inTransit).toBe(0)
})

it('does not take an advance for a resale or sign an unfunded next lot', () => {
  const { w, from, to, x, c, a } = pair()
  c.resale = true
  expect(loadPayment(w, from, to, c, a, 100)).toBe(true)
  expect(reserveLot(w, a, 29)).toBeUndefined()
  expect(x.reserves).toBe(0)
  expect(to.merchants).toBe(1000)
  expect(a.deposit).toBeUndefined()
})

function oreLot() {
  const data = pair()
  const { from, to, w, a, c, x } = data
  const bank = (w.factions[from.ownerId].bank = openBank())
  bank.cash = bank.equity = 1000
  from.businesses!.銅鉱山 = x
  const row = () => Array<number>(40).fill(0)
  from.enterpriseStock = { quantity: row(), value: row(), shipped: row() }
  from.enterpriseStock.quantity[9] = 10
  from.enterpriseStock.value[9] = 60
  from.plant!.price[9] = 10
  from.plant!.made[9] = from.plant!.used[9] = 0
  to.plant!.used[9] = to.plant!.target[9] = 10
  to.plant!.made[9] = to.plant!.stock[9] = 0
  a.item = c.item = 9
  return { ...data, bank }
}

it('pays the mine once at pickup and uses the net invoice to settle the merchant loan', () => {
  const { w, from, to, c, x, bank, ship, a } = oreLot()
  expect(reserveLot(w, a, 100)).toBe(30)
  expect(loadPayment(w, from, to, c, a, 100)).toBe(true)
  expect(x.reserves).toBe(100)
  expect(x.customerFunds).toBeUndefined()
  expect(bank.cash).toBe(970)
  expect(bank.loans).toBe(30)
  expect(from.enterpriseStock!.quantity[9]).toBe(0)
  expect(c.purchase).toMatchObject({ quantity: 10, value: 100, borrowed: 30 })
  w.ships = {
    lot: { ...ship, route: { arrive: w.day + YEAR, depart: w.day } } as Ship,
  }
  expect(paymentPlan(w).get(from)?.get(9)?.afloat ?? 0).toBe(0)
  const copy = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(copy)
  expect(copy.ships.lot.contract!.purchase).toEqual(c.purchase)
  const sales = sellOutput(from, '銅鉱山', [9])
  expect(sales).toMatchObject({
    revenue: 100,
    soldCost: 60,
    stockChange: -60,
    collected: 100,
  })
  x.profit = 0
  x.stockChange = sales.stockChange
  x.capacity = 1000
  settleCash(from, x, sales.collected)
  expect(x.reserves).toBe(60)
  expect(sellOutput(from, '銅鉱山', [9]).revenue).toBe(0)
  w.day += YEAR
  c.unitPrice = 12
  settleContract(w, ship, true)
  expect(bank.loans).toBeCloseTo(0)
  expect(bank.cash).toBeCloseTo(1000 + 30 * bank.rate)
  expect(from.merchants).toBeCloseTo(20 - 30 * bank.rate)
  expect(x.reserves).toBe(60)
  expect(from.enterpriseStock!.landed).toBeUndefined()
})

it.each([0, 4])(
  'keeps risk with merchants for %i accepted units',
  (accepted) => {
    const { w, from, to, c, x, bank, ship, a } = oreLot()
    expect(loadPayment(w, from, to, c, a, 100)).toBe(true)
    to.plant!.target[9] = accepted
    settleContract(w, ship, accepted > 0)
    expect(x.reserves).toBe(100)
    expect(x.merchantDue).toBeUndefined()
    expect(bank.book[0]).toMatchObject({ merchant: 0, balance: 30 })
    expect(from.merchants).toBeCloseTo(accepted * 10 - 70)
    expect(to.merchants).toBeCloseTo(
      1000 - accepted * 10 - w.unposted!.at(-1)!.tariff,
    )
  },
)

it('buys only uncommitted ore and releases excess prepayment even on cancellation', () => {
  const { w, from, to, c, x, bank, ship, a } = oreLot()
  from.enterpriseStock!.shipped[9] = 8
  reserveLot(w, a, 100)
  expect(loadPayment(w, from, to, c, a, 100)).toBe(true)
  expect(x.reserves).toBe(20)
  expect(from.enterpriseStock!.quantity[9]).toBe(8)
  expect(to.merchants).toBe(930)
  expect(bank.loans).toBe(0)
  cancelOrders(w, ship, from)
  cancelOrders(w, ship, from)
  expect(to.merchants).toBe(1000)
  expect(from.merchants).toBe(-20)
  expect(x.reserves).toBe(20)
})

it('leaves inventory and deposit untouched when the bank declines', () => {
  const { w, from, to, c, x, bank, a } = oreLot()
  reserveLot(w, a, 100)
  bank.crisis = true
  expect(loadPayment(w, from, to, c, a, 100)).toBe(false)
  expect(a.deposit).toBe(30)
  expect(x.reserves).toBe(30)
  expect(bank.loans).toBe(0)
  expect(c.purchase).toBeUndefined()
  expect(from.enterpriseStock!.quantity[9]).toBe(10)
})

it('finances a backhaul without a deposit and keeps other voyages outstanding', () => {
  const { w, from, to, c, bank, ship } = oreLot()
  const second = { ...c, quantity: 5 }
  c.quantity = 5
  expect(loadPayment(w, from, to, c, undefined, 0, true)).toBe(true)
  expect(loadPayment(w, from, to, second, undefined, 0, true)).toBe(true)
  expect(bank.loans).toBe(100)
  settleContract(w, ship, true)
  expect(bank.loans).toBe(50)
  expect(bank.book[0].merchant).toBe(50)
})

it('writes off only the overdue portion while the second voyage is in flight', () => {
  const { w, from, to, c, bank, ship } = oreLot()
  c.quantity = 5
  const second = { ...c }
  expect(loadPayment(w, from, to, c, undefined, 0, true)).toBe(true)
  expect(loadPayment(w, from, to, second, undefined, 0, true)).toBe(true)
  const loan = bank.book[0]
  settleContract(w, ship, false)
  expect(loan).toMatchObject({ merchant: 50, balance: 100 })
  w.day = START_DAY
  for (let i = 0; i < 4; i++) {
    creditMonth(w)
    w.day += 90
  }
  expect(loan).toMatchObject({ merchant: 50, balance: 50, missed: 0 })
  expect(bank.writeOff).toBeGreaterThanOrEqual(50)
  expect(bank.book).toContain(loan)
})

function warehouse(monthly = 10) {
  const data = oreLot()
  const { from } = data
  const p = from.plant!
  p.stock[9] = 10
  p.target[9] = 30
  ;(p.inquiries ??= Array(40).fill(0))[9] = monthly
  ;(p.netback ??= Array(40).fill(0))[9] = 15
  ;(p.unitCost ??= Array(40).fill(0))[9] = 10
  return data
}

it('pays before a ship exists and carries the same principal through split shipments', () => {
  const { w, from, to, x, c, bank, ship } = warehouse()
  buyForExport(w)
  buyForExport(w)
  expect(from.oreLots?.[9]).toMatchObject({
    quantity: 10,
    value: 100,
    borrowed: 100,
  })
  expect(x.reserves).toBe(100)
  expect(from.plant!.stock[9]).toBe(10)
  expect(from.enterpriseStock!.quantity[9]).toBe(0)
  expect(bank.loans).toBe(100)
  const copy = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(copy)
  expect(copy.bases[from.id].oreLots).toEqual(from.oreLots)
  w.day += 30
  from.plant!.price[9] = 20
  c.quantity = 4
  const second = { ...c, quantity: 6 }
  expect(loadPayment(w, from, to, c, undefined, 0, true)).toBe(true)
  expect(c.purchase?.stored).toMatchObject({
    quantity: 4,
    value: 40,
    borrowed: 40,
    day: w.day - 30,
  })
  expect(from.oreLots?.[9]).toMatchObject({
    quantity: 6,
    value: 60,
    borrowed: 60,
  })
  expect(loadPayment(w, from, to, second, undefined, 0, true)).toBe(true)
  expect(from.oreLots?.[9]).toBeUndefined()
  expect(x.reserves).toBe(100)
  expect(bank.loans).toBe(100)
  settleContract(w, ship, true)
  expect(bank.loans).toBeCloseTo(60)
  expect(from.enterpriseStock!.purchases![9]).toEqual({
    revenue: 100,
    cost: 60,
  })
})

it('uses the deposit for the remaining mine stock and the loading payment for warehouse debt', () => {
  const { w, from, to, x, c, a, bank, ship } = warehouse()
  reserveLot(w, a, 100)
  buyForExport(w)
  expect(from.oreLots?.[9]?.quantity).toBe(7)
  expect(bank.loans).toBe(70)
  expect(x.reserves).toBe(100)
  expect(loadPayment(w, from, to, c, a, 40)).toBe(true)
  expect(c.purchase?.stored?.borrowed).toBe(30)
  expect(x.reserves).toBe(100)
  expect(x.customerFunds).toBeUndefined()
  expect(to.merchants).toBe(930)
  expect(bank.loans).toBe(30)
  settleContract(w, ship, true)
  expect(bank.loans).toBeCloseTo(0)
  expect(from.merchants).toBeCloseTo(0)
  expect(x.reserves).toBe(100)
})

it('protects local needs, ignores unprofitable leads and limits purchases to available credit', () => {
  const { w, from, x, bank } = warehouse()
  const p = from.plant!
  p.netback![9] = 9
  buyForExport(w)
  expect(from.oreLots?.[9]).toBeUndefined()
  p.netback![9] = 15
  p.target[9] = 50
  buyForExport(w)
  expect(from.oreLots?.[9]).toBeUndefined()
  p.target[9] = 30
  bank.equity = 80
  buyForExport(w)
  expect(bank.loans).toBe(20)
  expect(x.reserves).toBe(20)
  expect(from.oreLots?.[9]?.quantity).toBe(2)
})

it('matures warehouse debt when stock is consumed or waits three months without rolling it over', () => {
  const { w, from, x, bank } = warehouse()
  buyForExport(w)
  from.plant!.stock[9] = 6
  from.merchants = 40
  reviewOreLots(w, from)
  expect(bank.loans).toBe(60)
  expect(from.oreLots?.[9]?.quantity).toBe(6)
  w.day += 90
  reviewOreLots(w, from)
  expect(bank.book[0]).toMatchObject({ balance: 60, merchant: 0 })
  expect(from.oreLots?.[9]?.borrowed).toBe(0)
  buyForExport(w)
  expect(x.reserves).toBe(100)
})

it('can buy for an active sea order without speculative demand', () => {
  const { w, from, a, key } = warehouse()
  from.plant!.inquiries![9] = 0
  from.plant!.target[9] = 2
  ;(from.supplyOrders ??= Array(40).fill(0))[9] = 5
  a.quantity = 5
  expect(w.lines![key]).toBeDefined()
  buyForExport(w)
  expect(from.oreLots?.[9]?.quantity).toBeCloseTo(0.36)
})

it('reconciles a local sale after closing before the next export survey', () => {
  const { w, from, x, bank } = warehouse()
  buyForExport(w)
  from.plant!.stock[9] = 4
  from.enterpriseStock!.shipped[9] = 6
  from.merchants = 60
  buyForExport(w)
  expect(from.oreLots?.[9]).toMatchObject({ quantity: 4, borrowed: 40 })
  expect(bank.loans).toBe(40)
  expect(x.reserves).toBe(100)
})

it('continues monthly deliveries while stock waits and a prior shipment is in flight', () => {
  const { w, from, to, c, x, bank, ship } = warehouse(4)
  const p = from.plant!
  p.target[9] = 12
  const start = w.day
  buyForExport(w)
  buyForExport(w)
  expect(x.reserves).toBe(40)
  w.day += 30
  p.price[9] = 12
  bank.rate = 0.08
  buyForExport(w)
  expect(x.reserves).toBe(80)
  const copy = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(copy)
  expect(copy.bases[from.id].mineAgreements).toEqual(from.mineAgreements)
  expect(copy.bases[from.id].oreLots).toEqual(from.oreLots)
  c.quantity = 6
  expect(loadPayment(w, from, to, c, undefined, 0, true)).toBe(true)
  expect(c.purchase?.stored?.batches?.map((l) => [l.day, l.borrowed])).toEqual([
    [start, 40],
    [start + 30, 20],
  ])
  expect(from.oreLots?.[9]).toMatchObject({
    quantity: 2,
    borrowed: 20,
    rate: 0.08,
  })
  p.stock[9] -= 6
  w.day += 30
  buyForExport(w)
  expect(x.reserves).toBe(100)
  expect(bank.loans).toBe(100)
  settleContract(w, ship, true)
  expect(bank.loans).toBeCloseTo(40)
  expect(x.reserves).toBe(100)
  w.day = start + 120
  reviewOreLots(w, from)
  expect(from.oreLots?.[9]?.borrowed).toBeCloseTo(20)
  expect(bank.book[0].merchant).toBeCloseTo(20)
})

it('caps unsent stock, reprices at renewal and ends when demand disappears', () => {
  const { w, from, x } = warehouse(2)
  const p = from.plant!
  p.target[9] = 6
  from.merchants = 200
  for (let i = 0; i < 4; i++) {
    buyForExport(w)
    w.day += 30
  }
  expect(x.reserves).toBe(60)
  expect(from.oreLots?.[9]?.quantity).toBe(6)
  w.day = from.mineAgreements![9].expires
  p.price[9] = 11
  p.inquiries![9] = 3
  p.target[9] = 9
  buyForExport(w)
  expect(x.reserves).toBe(93)
  expect(from.mineAgreements?.[9]).toMatchObject({ monthly: 3, price: 11 })
  w.day += 30
  p.inquiries![9] = 0
  buyForExport(w)
  expect(from.mineAgreements?.[9]).toBeUndefined()
  expect(from.oreLots?.[9]?.value).toBe(93)
})

it('normalizes recurring orders by voyage interval and actual shipment size', () => {
  const { w, from, a, key } = warehouse(0)
  from.plant!.stock[9] = 40
  ;(from.supplyOrders ??= Array(40).fill(0))[9] = 5
  a.interval = 90
  a.quantity = 15
  w.lines![key].quantity = 6
  buyForExport(w)
  expect(from.mineAgreements?.[9]?.monthly).toBe(2)
  w.day += 30
  from.supplyOrders[9] = 1
  buyForExport(w)
  expect(from.mineAgreements?.[9]?.monthly).toBe(2)
  expect(from.oreLots?.[9]?.quantity).toBe(3)
})

it('applies one loading advance across two dated purchases before collecting the balance', () => {
  const { w, from, to, x, a, c, bank, ship } = warehouse(5)
  from.plant!.target[9] = 15
  buyForExport(w)
  w.day += 30
  buyForExport(w)
  expect(loadPayment(w, from, to, c, a, 100)).toBe(true)
  expect(c.purchase?.stored?.batches?.map((l) => l.borrowed)).toEqual([0, 30])
  expect(bank.loans).toBeCloseTo(30)
  expect(x.reserves).toBe(100)
  settleContract(w, ship, true)
  expect(bank.loans).toBeCloseTo(0)
  expect(x.reserves).toBe(100)
})

it('returns the advance for merchant cargo to the second port on cancellation', () => {
  const { w, from, to, c, x, bank, ship, a } = warehouse()
  const first = Object.values(w.bases).find((b) => b !== from && b !== to)!
  const before = first.merchants
  buyForExport(w)
  expect(loadPayment(w, from, to, c, a, 100)).toBe(true)
  ship.targetId = first.id
  ship.contract = undefined
  ship.parcels = [
    { contract: c, stop: { targetId: to.id, route: ship.route! } },
  ]
  expect(to.merchants).toBe(930)
  cancelOrders(w, ship, from)
  expect(first.merchants).toBe(before)
  expect(to.merchants).toBe(1000)
  expect(x.reserves).toBe(100)
  expect(bank.book[0].merchant).toBe(0)
})

it('scales scheduled ore purchases by the staff actually hired', () => {
  const { w, from, x } = warehouse()
  from.office = {
    posts: 4,
    idle: 0,
    current: {
      sales: 0,
      imports: 0,
      exports: 0,
      advances: 0,
      purchases: 0,
      rent: 0,
    },
  }
  from.businesses!.商社 = { ...x, jobs: 4, workers: 2 }
  buyForExport(w)
  expect(from.oreLots?.[9]?.quantity).toBe(6.25)
  expect(from.office.current.purchases).toBe(62.5)
})

it.each([0, 4, 10])(
  'reserves the unpaid balance and releases it once on acceptance of %i',
  (accepted) => {
    const { w, from, to, ship, a, c, x } = pair()
    reserveLot(w, a, 100)
    expect(fundShipment(w, from, to, c, a)).toBe(true)
    const bill = (c.escrow ?? 0) + (c.prepaid ?? 0)
    expect(to.merchants).toBeCloseTo(1000 - bill)
    expect(x.customerFunds).toBe(70)
    to.plant!.target[item] = accepted
    to.businesses!.商社 = { ...x, state: '閉鎖' }
    settleContract(w, ship, accepted > 0)
    settleContract(w, ship, true)
    const d = w.unposted!.at(-1)!
    expect(d.quantity).toBeCloseTo(accepted)
    expect(to.merchants).toBeCloseTo(1000 - d.value - d.tariff)
    expect(x.customerFunds).toBeUndefined()
    expect(c.escrow).toBeUndefined()
  },
)

it('cancels buyer finance if the exporter cannot pay the mine', () => {
  const { w, from, to, c, bank, a } = oreLot()
  bank.cash = bank.equity = 0
  to.merchants = 0
  to.businesses = {}
  const buyer = w.factions[to.ownerId].bank!
  buyer.cash = buyer.equity = 1000
  expect(fundShipment(w, from, to, c, a)).toBe(false)
  expect(buyer.cash).toBe(1000)
  expect(buyer.book).toHaveLength(0)
  expect(to.merchants).toBe(0)
  expect(c.escrow).toBeUndefined()
  expect(from.enterpriseStock!.quantity[9]).toBe(10)
})

it('keeps a guaranteed refund separate from import credit across a partial collection and reload', () => {
  const { w, a, from, to, x } = pair()
  ordersByPort(w)
  x.reserves = 5
  a.misses = 6
  dueAgreements(w)
  expect(to.merchants).toBe(1000)
  expect(from.merchants).toBe(-25)
  x.arrears = 1
  x.reserves = 18
  x.customerFunds = 8
  repayMerchants(from, x, x)
  expect(x.merchantDue).toBe(25)
  x.arrears = 0
  repayMerchants(from, x, x)
  expect(x.reserves).toBe(8)
  expect(from.merchants).toBe(-15)
  const copy = structuredClone(w)
  layOutWorld(copy)
  const port = copy.bases[from.id]
  const producer = port.businesses!.製鋼所
  expect(producer.merchantDue).toBe(15)
  producer.reserves += 20
  repayMerchants(port, producer, producer)
  repayMerchants(port, producer, producer)
  expect(producer.reserves).toBe(13)
  expect(producer.merchantDue).toBeUndefined()
  expect(port.merchants).toBe(0)
  expect(port.merchantCredit).toBeUndefined()
})

it('passes a refund debt to the reopened plant without paying it twice', () => {
  const { w, a, from, x } = pair()
  ordersByPort(w)
  x.reserves = 5
  a.misses = 6
  dueAgreements(w)
  x.state = '閉鎖'
  x.wageClaim = 2
  x.closedDay = w.day - 41 * YEAR
  const project = {
    name: '製鋼所',
    investment: 30,
    months: 1,
    progress: 1,
    cost: { food: 0, fuel: 0, energy: 0, water: 0, metal: 0 },
  }
  from.factoryProjects = [project]
  clearRuins(from, w.day)
  expect(from.merchantRefundLoss).toBeUndefined()
  commission(w, from, w.factions[from.ownerId], project)
  from.factoryProjects = []
  clearRuins(from, w.day)
  expect(from.merchantRefundLoss).toBeUndefined()
  const successor = from.businesses!.製鋼所
  expect(successor.merchantDue).toBe(25)
  expect(successor.arrears).toBe(2)
  repayMerchants(from, successor, successor)
  expect(from.merchants).toBe(-25)
  successor.reserves -= 2
  successor.arrears = 0
  const cash = successor.reserves
  repayMerchants(from, successor, successor)
  repayMerchants(from, successor, successor)
  expect(successor.reserves).toBeCloseTo(cash - 25)
  expect(from.merchants).toBe(0)
  expect(successor.merchantDue).toBeUndefined()
})

it.each([0, 10, 25])(
  'writes off only the unpaid guarantee after recovering %i',
  (paid) => {
    const { w, a, from, to, x } = pair()
    ordersByPort(w)
    x.reserves = 5
    a.misses = 6
    dueAgreements(w)
    expect(x.merchantDue).toBe(25)
    x.reserves = paid
    repayMerchants(from, x, x)
    x.state = '閉鎖'
    x.closedDay = w.day
    clearRuins(from, w.day + 39 * YEAR)
    expect(from.merchantRefundLoss).toBeUndefined()
    // Old saves have no loss counter. Load one before clearance.
    const copy = structuredClone(w)
    delete copy.bases[from.id].merchantRefundLoss
    layOutWorld(copy)
    const b = copy.bases[from.id]
    const owner = copy.factions[b.ownerId]
    const bank = (owner.bank = openBank())
    const before = structuredClone({ bank, accounts: owner.accounts })
    const cash = b.merchants
    expect(cash).toBe(paid - 25)
    const day = copy.day + 41 * YEAR
    clearRuins(b, day)
    expect(b.businesses!.製鋼所).toBeUndefined()
    expect(25).toBe(paid + (b.merchantRefundLoss ?? 0))
    if (paid === 25) expect(b.merchantRefundLoss).toBeUndefined()
    expect(b.merchants).toBe(cash)
    expect(copy.bases[to.id].merchants).toBe(1000)
    expect({ bank, accounts: owner.accounts }).toEqual(before)
    const loaded = structuredClone(copy)
    layOutWorld(loaded)
    const port = loaded.bases[b.id]
    clearRuins(port, day + 30)
    expect(port.merchantRefundLoss).toBe(b.merchantRefundLoss)
    expect(port.merchants).toBe(cash)
  },
)

it('adds multiple write-offs to the same port without clearing a living borrower', () => {
  const { w, from, x } = pair()
  from.merchantRefundLoss = 7
  x.merchantDue = 3
  for (const name of ['銅鉱山', '船体部材工場'])
    from.businesses![name] = {
      ...x,
      state: '閉鎖',
      closedDay: w.day - 41 * YEAR,
      merchantDue: 4,
    }
  clearRuins(from, w.day)
  clearRuins(from, w.day)
  expect(from.merchantRefundLoss).toBe(15)
  expect(from.businesses!.製鋼所.merchantDue).toBe(3)
  expect(from.merchants).toBe(0)
})

it('holds mixed-operator deposits outside the cooperative until inspection and refunds a cancellation once', () => {
  const { w, from, to, x, a, c, ship } = pair()
  from.plots = {
    製鋼所: {
      item,
      active: 1,
      streak: 0,
      book: 100,
      pledged: 0,
      lots: [
        { owner: 'co0', units: 3, made: 0, sales: 0, result: 0 },
        { owner: '', units: 7, made: 0, sales: 0, result: 0 },
      ],
    },
  }
  const before = to.merchants!
  expect(reserveLot(w, a, 1000)).toBeGreaterThan(0)
  expect(to.merchants).toBeCloseTo(before - a.deposit!)
  expect(x.reserves).toBe(0)
  expect(loadPayment(w, from, to, c, a, 1000)).toBe(true)
  expect(x.reserves).toBe(0)
  expect(to.merchants).toBeCloseTo(before - c.prepaid!)
  cancelOrders(w, ship, from)
  cancelOrders(w, ship, from)
  expect(to.merchants).toBeCloseTo(before)
  expect(x.reserves).toBe(0)
})

it('purchases export ore through the Wasm ledger and honors the loan limit on repeated calls', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, from, bank } = warehouse()
  bank.equity = 80
  const expected = structuredClone(w)
  buyForExport(expected)
  buyForExport(expected)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  buyForExport(w)
  buyForExport(w)
  expect(e.world!.counts[82]).toBeGreaterThan(0)
  expect(from.oreLots?.[9]?.quantity).toBe(2)
  expect(from).toEqual(expected.bases[from.id])
  expect(bank).toEqual(expected.factions[from.ownerId].bank)
})

it('funds the net invoice once, including the exporter loan and its possible rollback', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const engine = testEngine()
  onTestFinished(() => setEngine(undefined))
  for (const mode of ['deposit', 'new', 'ore', 'reject'] as const) {
    setEngine(undefined)
    const { w, from, to, c, a } = mode === 'ore' || mode === 'reject' ? oreLot() : pair()
    if (mode === 'deposit') reserveLot(w, a, 100)
    if (mode === 'reject') {
      const bank = w.factions[from.ownerId].bank!
      bank.cash = bank.equity = 0
    }
    to.merchants = 0
    to.businesses = {}
    const buyer = w.factions[to.ownerId].bank!
    buyer.cash = buyer.equity = 1000
    const ref = structuredClone({ w, from, to, c, a })
    const accepted = fundShipment(ref.w, ref.from, ref.to, ref.c, ref.a)
    setEngine(engine)
    expect(fundShipment(w, from, to, c, a)).toBe(accepted)
    expect(c).toEqual(ref.c)
    expect(a).toEqual(ref.a)
    expect(to.merchants).toBe(ref.to.merchants)
    expect(from.merchants).toBe(ref.from.merchants)
    expect(from.businesses).toEqual(ref.from.businesses)
    expect(buyer).toEqual(ref.w.factions[to.ownerId].bank)
    expect(w.factions[from.ownerId].bank).toEqual(ref.w.factions[from.ownerId].bank)
    expect(accepted).toBe(mode !== 'reject')
  }
  expect(engine.world!.counts[225]).toBe(4)
})
