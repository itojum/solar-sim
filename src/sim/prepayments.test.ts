import { cancelOrders } from './recall'
import { expect, it } from 'vitest'
import { createWorld, relationKey } from './index'
import { dueAgreements, ordersByPort, type Agreement } from './agreements'
import { settleContract, type Contract } from './commerce'
import {
  paymentTerms,
  loadPayment,
  repayMerchants,
  reserveLot,
} from './prepayments'
import { credit, lineKey, recordShipment } from './lines'
import { openBank } from './credit'
import { inquiryPlan } from './products'
import { layOutBusiness, layOutWorld } from './shapes'
import { paymentPlan } from './paymentPlan'
import type { Ship } from './types'

const item = 9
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
  from.merchants = to.merchants = 0
  const x = ((from.businesses ??= {}).銅鉱山 = layOutBusiness({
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
  expect(to.merchants).toBe(-30)
  expect(x.revenue).toBeUndefined()
  expect(loadPayment(w, from, to, c, a, 39)).toBe(false)
  expect(a.deposit).toBe(30)
  expect(loadPayment(w, from, to, c, a, 40)).toBe(true)
  expect(a.deposit).toBeUndefined()
  expect(x.reserves).toBe(70)
  expect(to.merchants).toBe(-70)
  w.ships = {
    test: { ...ship, route: { arrive: w.day + 90, depart: w.day } } as Ship,
  }
  expect(paymentPlan(w).get(from)?.get(item)?.afloat).toBe(30)
  const copy = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(copy)
  expect(copy.agreements![key].payment).toEqual(a.payment)
  expect(copy.bases[from.id].businesses!.銅鉱山.customerFunds).toBe(70)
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
    expect(to.merchants).toBeCloseTo(-invoice.value - invoice.tariff)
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
  expect(to.merchants).toBe(0)
  expect(from.merchants).toBe(-25)
  expect(x.merchantDue).toBe(25)
  expect(x.reserves).toBe(0)
  x.reserves = 40
  repayMerchants(from, x, x)
  expect(x.reserves).toBe(15)
  expect(from.merchants).toBe(0)
})

it('limits pilot batches by prior sales and remaining stock', () => {
  expect(inquiryPlan(100, 0, 0)).toBe(15)
  expect(inquiryPlan(100, 45, 0)).toBe(0)
  expect(inquiryPlan(100, 0, 70)).toBe(70)
  expect(inquiryPlan(100, 208, 70)).toBe(2)
  expect(inquiryPlan(100, 0, 200)).toBe(100)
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
  expect(to.merchants).toBe(0)
  expect(x.customerFunds).toBeUndefined()
  expect(a.inTransit).toBe(0)
})

it('does not take an advance for a resale or sign an unfunded next lot', () => {
  const { w, from, to, x, c, a } = pair()
  c.resale = true
  expect(loadPayment(w, from, to, c, a, 100)).toBe(true)
  expect(reserveLot(w, a, 29)).toBeUndefined()
  expect(x.reserves).toBe(0)
  expect(to.merchants).toBe(0)
  expect(a.deposit).toBeUndefined()
})
