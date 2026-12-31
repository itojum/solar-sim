import { exportWorld } from './worldSnapshot'
import { endedOrder, exportOrder, orderNumber, orderRow, setOrderNumber, setOrderState } from './loanLedger'
import { RegionalBooks, withRegionalBooks } from './regionalBooks'
import { expect, it } from 'vitest'
import {
  dueAgreements,
  fillLocalOrder,
  ordersByPort,
  placeOrder,
} from './agreements'
import { createWorld, relationKey } from './index'
import { commerce, settleContract } from './commerce'
import { found } from './economy'
import { lineKey } from './lines'
import { retention } from './products'

function pair(space = false) {
  const w = createWorld(2026),
    a = w.bases.b0,
    b = space
      ? found(w, w.factions.f1, 'colony', 'moon', '月面基地', 50000)
      : w.bases.b1
  b.merchants = 1e10
  for (const x of Object.values(w.bases))
    if (x !== a && x !== b) x.blockade = 'f0'
  w.relations[relationKey(a.ownerId, b.ownerId)] = 95
  const i = 21,
    p = a.plant!,
    q = b.plant!
  p.target[i] = q.target[i] = 10000
  p.stock[i] = 11000
  q.stock[i] = 8400
  p.price[i] = 14
  p.unitCost![i] = 12
  q.price[i] = 46
  q.productionCost![i] = 45
  q.made[i] = q.used[i] = 300
  const key = lineKey(a, b, i)
  commerce(w)
  return { w, a, b, p, q, i, key, terms: w.agreements![key] }
}
it('prices local terms once, fulfills an actual recurrent order and renegotiates only on expiry', () => {
  const { w, a, p, q, i, terms } = pair()
  const fields = Object.keys(terms)
  expect(terms.delivered).toBe(300)
  expect(a.supplyOrders![i]).toBe(60)
  const price = terms.unitPrice
  const before = q.stock[i],
    supply = p.stock[i]
  q.price[i] = 80
  q.productionCost![i] = 80
  w.day = terms.next
  commerce(w)
  // One month's use in total: the contract lot, and the rest at spot.
  expect(q.stock[i] - before).toBe(300)
  expect(supply - p.stock[i]).toBe(300)
  expect(terms.quantity).toBeLessThan(300)
  expect(terms.unitPrice).toBe(price)
  expect(terms.delivered).toBe(300 + terms.quantity)
  expect(terms.delivered).toBe(terms.ordered)
  w.day = terms.expires
  commerce(w)
  expect(terms.renewals).toBe(1)
  expect(Object.keys(terms)).toEqual(fields)
  expect(terms.expires).toBe(w.day + 360)
  expect(terms.unitPrice).toBeGreaterThan(price)
})
it('sells more than the contract to a partner that is still short, without touching the contract', () => {
  const { w, p, q, i, terms } = pair()
  q.stock[i] = 2000
  p.stock[i] = 20000
  const before = q.stock[i],
    supply = p.stock[i],
    { delivered, unitPrice, quantity } = terms
  w.day = terms.next
  commerce(w)
  const bought = q.stock[i] - before
  expect(bought).toBeGreaterThan(quantity)
  expect(supply - p.stock[i]).toBeCloseTo(bought)
  expect(terms).toMatchObject({ unitPrice, quantity })
  expect(terms.delivered).toBe(delivered + quantity)
  // The contract price no longer covers the cost. The extra lot still sells
  // at the spot price, and the contract still counts a missed delivery.
  p.price[i] = unitPrice + 1
  q.stock[i] = 2000
  w.day = terms.next
  commerce(w)
  expect(q.stock[i]).toBeGreaterThan(2000)
  expect(terms.misses).toBe(1)
  expect(terms.delivered).toBe(delivered + quantity)
})
it('refills a depleted store beyond a contract that already covers the monthly order', () => {
  const { w, p, q, i, terms } = pair()
  terms.quantity = 0.22 * q.target[i]
  q.stock[i] = 0
  q.used[i] = 0.3 * q.target[i]
  p.stock[i] = p.target[i] = 10 * q.target[i]
  q.price[i] = 80
  q.productionCost![i] = 80
  w.day = terms.next
  commerce(w)
  expect(q.stock[i]).toBeGreaterThan(terms.quantity * 1.5)
  expect(q.stock[i]).toBeLessThanOrEqual(0.68 * q.target[i])
})
it('does not create supply, ship at a loss or retain a cancelled order', () => {
  const { w, a, p, q, i, terms } = pair()
  const before = q.stock[i]
  // Dearer than the buyer's bid, so neither the contract nor a spot sale pays.
  p.price[i] = 100
  for (let n = 0; n < 6; n++) {
    w.day = terms.next
    commerce(w)
    if (n === 0) expect(terms.state).toBe('保留')
  }
  expect(terms.state).toBe('終了')
  expect(q.stock[i]).toBe(before)
  expect(a.supplyOrders![i]).toBe(0)
})
it('stops embargoed contracts immediately and cancels future production orders', () => {
  const { w, a, b, i, terms } = pair()
  w.relations[relationKey(a.ownerId, b.ownerId)] = -20
  w.day++
  commerce(w)
  expect(terms.state).toBe('終了')
  expect(a.supplyOrders![i]).toBe(0)
})
it.each([true, false])(
  'counts physical arrivals against a booked space shipment exactly once, success=%s',
  (success) => {
    const { w, a, b, q, i, terms } = pair(true)
    const s = Object.values(w.ships).find(
      (s) => s.agreement?.key === lineKey(a, b, i),
    )!
    expect(terms.delivered).toBe(0)
    expect(terms.inTransit).toBe(terms.ordered)
    expect(w.unposted?.filter((d) => d.item === i) ?? []).toHaveLength(0)
    const before = q.stock[i]
    const expected = success
      ? Math.min(
          q.target[i] - before,
          terms.ordered * retention(i, s.route!.arrive - s.route!.depart),
        )
      : 0
    q.price[i] = 1
    w.day = s.route!.arrive
    settleContract(w, s, success)
    settleContract(w, s, success)
    expect(terms.inTransit).toBe(0)
    expect(terms.delivered).toBeCloseTo(expected)
    expect(q.stock[i] - before).toBeCloseTo(expected)
    expect(w.unposted!.at(-1)!.value).toBeCloseTo(terms.unitPrice * expected)
  },
)

it('retains ledger order when a lapsed contract is removed and signed again', () => {
  const { w, a, b, i, terms, key } = pair()
  // The first auction has already iterated the ledger. A subsequent route
  // must be visible in the same order as in a fresh copy loaded from JSON.
  const second = i + 1
  b.plant!.used[second] = 100
  placeOrder(w, a, b, second, 10, 20)
  const secondKey = lineKey(a, b, second)
  const other = w.agreements![secondKey]
  terms.state = '終了'
  terms.ended = w.day
  w.day += 89
  dueAgreements(w)
  placeOrder(w, a, b, i, 15, 21, 'spot')
  expect(w.agreements![key]).toBe(terms)
  w.day++
  dueAgreements(w)
  expect(w.agreements![key]).toBeUndefined()
  placeOrder(w, a, b, i, 15, 21, 'spot')
  const replacement = w.agreements![key]
  expect(replacement).not.toBe(terms)
  w.day = replacement.next
  const loaded = JSON.parse(JSON.stringify(w)) as typeof w
  const due = dueAgreements(w)
  expect(due.indexOf(other)).toBeGreaterThanOrEqual(0)
  expect(due.indexOf(replacement)).toBeGreaterThan(due.indexOf(other))
  expect(due).toEqual(dueAgreements(loaded))
  ordersByPort(w)
  ordersByPort(loaded)
  expect(a.supplyOrders).toEqual(loaded.bases[a.id].supplyOrders)
  expect(replacement.misses).toBe(1)
  expect(terms.misses).toBe(0)
})

it('keeps the original payment field order after renewal without payment terms', () => {
  const { w, a, b, i, terms } = pair()
  terms.reprice = true
  placeOrder(w, a, b, i, 10, 20)
  expect(terms.payment).toBeUndefined()
  placeOrder(w, a, b, i, 10, 20, undefined, {
    seller: 0, buyer: 0, deposit: 30, loading: 40, acceptance: 30,
  })
  const keys = Object.keys(JSON.parse(JSON.stringify(terms)))
  expect(keys).toContain('payment')
  expect(keys).toContain('fulfilledAtRenewal')
  expect(keys.indexOf('payment')).toBeLessThan(keys.indexOf('fulfilledAtRenewal'))
})

it('preserves renewal order after a reload and the first supplier manifest', () => {
  const { w, key, terms } = pair()
  w.day = terms.expires
  dueAgreements(w)
  expect(terms.reprice).toBe(true)
  const loaded = JSON.parse(JSON.stringify(w)) as typeof w
  for (const world of [w, loaded]) {
    const a = world.agreements![key]
    fillLocalOrder(world, a, 1, 10)
    world.day = a.expires
    dueAgreements(world)
    expect(Object.keys(JSON.parse(JSON.stringify(a))).slice(-2)).toEqual([
      'fulfilledAtRenewal',
      'reprice',
    ])
    fillLocalOrder(world, a, 1, 10, [{ owner: 'c0', units: 1, cost: 3 }])
    world.day = a.expires
    dueAgreements(world)
    expect(Object.keys(JSON.parse(JSON.stringify(a))).slice(-2)).toEqual([
      'suppliers',
      'reprice',
    ])
  }
  expect(JSON.stringify(terms)).toBe(JSON.stringify(loaded.agreements![key]))
})

it('resolves both ports again when the base table changes under an existing ledger', () => {
  const { w, a, b, i, terms } = pair()
  w.day = terms.next
  expect(dueAgreements(w)).toContain(terms)
  const replacement = structuredClone(w.bases)
  w.bases = replacement
  replacement[b.id].plant!.used[i] = 0
  ordersByPort(w)
  expect(replacement[a.id].supplyOrders![i]).toBe(0)
  expect(a.supplyOrders![i]).toBe(60)
  replacement[b.id].ownerId = a.ownerId
  dueAgreements(w)
  expect(terms.state).toBe('終了')
})

it('reconciles open, expired and missed commodity agreements in batches in Wasm', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, a, b, terms, key } = pair(true)
  const copy = (item: number) => {
    const k = lineKey(a, b, item)
    const line = w.lines![key]
    w.lines![k] = { ...line, item }
    return (w.agreements![k] = { ...terms, item, deposit: undefined })
  }
  const retired = copy(20)
  retired.ended = w.day - 90
  retired.inTransit = 0
  retired.state = '終了'
  const missed = copy(22)
  missed.misses = 5
  missed.next = w.day
  terms.expires = w.day
  const { reviewLines } = await import('./lines')
  function review(world: typeof w) {
    const local = dueAgreements(world)
    const routes = reviewLines(world)
    ordersByPort(world)
    return {
      local,
      routes,
      agreements: world.agreements,
      lines: world.lines,
      orders: world.bases[a.id].supplyOrders,
    }
  }
  const expected = review(structuredClone(w))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(review(structuredClone(w))).toEqual(expected)
  for (const kind of [138, 139, 140]) expect(e.world!.counts[kind]).toBeGreaterThan(0)
  expect(expected.agreements![lineKey(a, b, 20)]).toBeUndefined()
  expect(expected.agreements![lineKey(a, b, 22)].state).toBe('終了')
})

it('reuses numeric terms across review and delivery, then resumes from an independent save', () => {
  const { w, terms, key } = pair()
  const reference = structuredClone(terms)
  const books = new RegionalBooks()
  withRegionalBooks(books, () => dueAgreements(w))
  expect(terms.quantity).toBeUndefined()
  expect(Object.getOwnPropertyDescriptor(terms, 'unitPrice')?.get).toBeUndefined()
  const row = orderRow(terms)!
  expect(row.columns.quantity[row.id]).toBe(reference.quantity)
  expect(JSON.stringify(exportOrder(terms))).toBe(JSON.stringify(reference))
  const saved = structuredClone(exportWorld(w))
  const next = saved.agreements![key]
  expect(next).toStrictEqual(reference)
  w.day = saved.day = reference.next
  withRegionalBooks(books, () => commerce(w))
  withRegionalBooks(new RegionalBooks(), () => commerce(saved))
  expect(orderRow(terms)).toBe(row)
  expect(orderRow(next)!.columns).not.toBe(row.columns)
  expect(orderNumber(terms, 'delivered')).toBeGreaterThan(reference.delivered)
  expect(exportOrder(next)).toStrictEqual(exportOrder(terms))
})

it('reviews missed orders and renews the same indexed contract as a plain ledger', () => {
  const { w, a, terms, key } = pair()
  const plain = structuredClone(w)
  const reference = plain.agreements![key]
  const books = new RegionalBooks()
  for (let i = 1; i <= 2; i++) {
    w.day = plain.day = reference.next
    ordersByPort(plain)
    withRegionalBooks(books, () => ordersByPort(w))
    expect(orderNumber(terms, 'misses')).toBe(i)
    expect(exportOrder(terms)).toStrictEqual(reference)
    expect(a.supplyOrders).toEqual(plain.bases[a.id].supplyOrders)
  }
  terms.reprice = reference.reprice = true
  fillLocalOrder(plain, reference, 12, 23)
  withRegionalBooks(books, () => fillLocalOrder(w, terms, 12, 23))
  expect(orderNumber(terms, 'misses')).toBe(0)
  expect(exportOrder(terms)).toStrictEqual(reference)
})

it('reuses a retired ID only after delivery and keeps the live route order', () => {
  const { w, a, b, i, terms, key } = pair()
  const other = i + 1
  b.plant!.used[other] = 100
  placeOrder(w, a, b, other, 10, 20)
  const second = w.agreements![lineKey(a, b, other)]
  withRegionalBooks(new RegionalBooks(), () => {
    dueAgreements(w)
    const old = orderRow(terms)!
    const id = old.id
    setOrderState(terms, endedOrder)
    terms.ended = w.day - 90
    setOrderNumber(terms, 'inTransit', 1)
    dueAgreements(w)
    expect(w.agreements![key]).toBe(terms)
    setOrderNumber(terms, 'inTransit', 0)
    dueAgreements(w)
    expect(orderRow(terms)).toBeUndefined()
    placeOrder(w, a, b, i, 15, 21, 'spot')
    const fresh = w.agreements![key]
    expect(orderRow(fresh)!.id).toBe(id)
    expect(old.id).toBe(-1)
    setOrderNumber(terms, 'next', Infinity)
    w.day = orderNumber(fresh, 'next')
    const due = dueAgreements(w)
    expect(due.indexOf(second)).toBeGreaterThanOrEqual(0)
    expect(due.indexOf(fresh)).toBeGreaterThan(due.indexOf(second))
    ordersByPort(w)
    expect(orderNumber(fresh, 'misses')).toBe(1)
  })
})

it('keeps a single contract table and stable live handles beyond its initial capacity', () => {
  const { w, terms, key } = pair()
  const copy = { ...terms }
  w.agreements = { [key]: terms }
  for (let i = 0; i < 150; i++) w.agreements['extra' + i] = { ...copy, quantity: i + 1 }
  withRegionalBooks(new RegionalBooks(), () => dueAgreements(w))
  const first = orderRow(terms)!
  const last = orderRow(w.agreements.extra149)!
  expect(first.columns).toBe(last.columns)
  expect(first.columns.quantity.buffer).toBe(last.columns.interval.buffer)
  expect(first.columns.quantity[first.id]).toBe(copy.quantity)
  expect(first.columns.quantity[last.id]).toBe(150)
})

it('retains ended numeric routes until their deadline across a reload and late delivery', () => {
  const { w, terms, key } = pair()
  const other = { ...terms, inTransit: 3, misses: 6 }
  terms.misses = 6
  w.agreements = { [key]: terms, late: other }
  withRegionalBooks(new RegionalBooks(), () => {
    dueAgreements(w)
    const row = orderRow(terms)!
    expect(row.columns.state).toBeInstanceOf(Uint8Array)
    expect(row.columns.state.buffer).toBe(row.columns.misses.buffer)
    expect(row.columns.state[row.id]).toBe(endedOrder)
    expect(terms.state).toBeUndefined()
    w.day += 30
    dueAgreements(w)
    ordersByPort(w)
    expect(orderNumber(terms, 'misses')).toBe(6)
  })
  const saved = structuredClone(exportWorld(w))
  expect(saved.agreements![key].state).toBe('終了')
  for (const world of [w, saved]) {
    withRegionalBooks(new RegionalBooks(), () => {
      world.day += 59
      dueAgreements(world)
      expect(Object.keys(world.agreements!)).toEqual([key, 'late'])
      world.day++
      dueAgreements(world)
      expect(Object.keys(world.agreements!)).toEqual(['late'])
      const late = world.agreements!.late
      setOrderNumber(late, 'inTransit', 0)
      dueAgreements(world)
      expect(world.agreements).toEqual({})
      expect(late.state).toBe('終了')
    })
  }
})
