import { bookSale } from './accounts'
import { sellOutput } from './sales'
import { closeExternal, collectExternal } from './externalCredit'
import { merchantFlow } from './merchantOffice'
import { importRoom } from './importFunds'
import type { Business, World } from './types'
import { prepareInfrastructure } from './infrastructure'
import { expect, it, vi } from 'vitest'
import { OrderBook } from './orderBook'
import { coldWorld, relationKey, step } from './index'
import { groundMarket, groundArrivals } from './ground'
import { invalidateBases } from './baseIndex'
import { auctionAgreements, placeOrder, dueAgreements } from './agreements'
import { tariff } from './tariff'
import { reviewSupply } from './regionalPolicy'
import { newArrivals, released } from './resale'
import { localFreight, type Port } from './portQuotes'
import { products } from './products'

const item = 15
function setup() {
  const w = coldWorld(2026)
  const source = w.bases.b0,
    local = w.bases.b19,
    foreign = w.bases.b1
  w.relations[relationKey(source.ownerId, foreign.ownerId)] = 100
  for (const b of Object.values(w.bases)) {
    if (b !== source && b !== local && b !== foreign) {
      b.blockade = 'test'
      continue
    }
    const line = () => Array<number>(products.length).fill(0)
    b.merchants = 100000
    b.plant = {
      price: line(),
      target: line(),
      stock: line(),
      inputs: line(),
      used: line(),
      made: line(),
      welfare: 1,
    }
    b.plant.price[item] = 60
    b.plant.target[item] = 1000
    b.plant.stock[item] = 100
  }
  for (const [b, units, net] of [
    [local, 80, 90],
    [foreign, 70, 110],
  ] as const) {
    const p = b.plant!
    p.used[item] = p.inputs[item] = units
    p.stock[item] = 0
    p.target[item] = units / 0.22
    const transport = localFreight(source, b, item, 60)
    const duty = tariff(w, source.ownerId, b.ownerId, item)
    p.price[item] = (net * 2 - 60 + transport) * (1 + duty)
  }
  return { w, source, local, foreign }
}
const clear = (w: ReturnType<typeof coldWorld>) =>
  groundMarket(w, dueAgreements(w), new Map(), new Map())

it('shares receipts across opening cargo, contracts, spot sales and onward shipping', () => {
  const { w, source, local, foreign } = setup()
  foreign.blockade = 'closed'
  placeOrder(w, source, local, item, 20, 75)
  w.day += 30
  bookSale(w, source, local, item, 2, 75, 100)
  local.plant!.stock[item] += 2
  const orders = OrderBook.begin(w)
  groundMarket(w, dueAgreements(w), new Map(), new Map(), new Map(), undefined, orders)
  const port = local as Port
  const held = port.plant.stock[item]
  expect(w.unposted!.length).toBeGreaterThan(2)
  expect(orders.at(port).arrivals?.[item]).toBeCloseTo(held)
  expect(newArrivals(w, port.id, item)).toBeCloseTo(held)
  expect(released(w, port, item, held)).toBeCloseTo(0)
  w.unposted = []
  expect(OrderBook.begin(w).at(port).arrivals).toBeUndefined()
  expect(released(w, port, item, held)).toBe(held)
})

it('reports a lone plant’s uncovered inputs even without a new order', () => {
  const { w, source, local, foreign } = setup()
  source.blockade = local.blockade = 'closed'
  const p = foreign.plant!
  const next = item + 1
  p.target[next] = 100
  p.inputs[next] = 27
  const inbound = new Float64Array(products.length)
  inbound[next] = 25
  const remaining = groundMarket(w, [], new Map([[foreign.id, inbound]]), new Map())
  const flow = w.ground!.flows[foreign.id]
  // The preceding item has an actual unfilled request. The next item
  // has a shortfall but no open request to transfer to space carriers.
  expect(remaining.get(foreign as Port)?.[item]).toBeCloseTo(70)
  expect(remaining.get(foreign as Port)?.[next]).toBe(0)
  expect(flow.curtailed[next]).toBeCloseTo(2)
  expect(flow.ordered[next]).toBeCloseTo(2)
  expect(flow.unmet[next]).toBeCloseTo(2)
})
it('leaves a single seller for the second buyer when a flight fills the first bid', () => {
  const { w, source, local, foreign } = setup()
  const pending = new Map<string, Float64Array>()
  const remaining = groundMarket(w, [], pending, new Map(), new Map(), (port, i, amount) => {
    if (port !== foreign || i !== item) return 0
    const manifest = new Float64Array(products.length)
    manifest[i] = amount
    pending.set(port.id, manifest)
    return amount
  })
  expect(pending.get(foreign.id)?.[item]).toBeCloseTo(70)
  expect(remaining.get(foreign as Port)?.[item]).toBe(0)
  expect(w.ground!.flows[foreign.id].unmet[item]).toBeCloseTo(0)
  expect(local.plant!.stock[item]).toBeCloseTo(80)
  expect(source.plant!.stock[item]).toBeCloseTo(20)
  expect(w.ground!.flows[local.id].alternate[item]).toBe(0)
})

it('counts pooled input losses in a market without opening orders', () => {
  const { w, source, local, foreign } = setup()
  foreign.blockade = 'closed'
  for (const b of [source, local]) {
    const p = b.plant!
    p.inputs[item] = p.target[item] = 100
    p.stock[item] = 75
    p.used[item] = 0
  }
  const remaining = clear(w)
  for (const b of [source, local]) {
    expect(remaining.get(b as Port)?.[item]).toBe(0)
    expect(w.ground!.flows[b.id].curtailed[item]).toBeCloseTo(25)
  }
})

it('exports for a higher net return even when a domestic plant goes short', () => {
  const { w, source, local, foreign } = setup()
  const copy = structuredClone(w)
  copy.bases = Object.fromEntries(Object.entries(copy.bases).reverse())
  invalidateBases(copy)
  for (const world of [w, copy]) {
    clear(world)
    const stock = (id: string) => world.bases[id].plant!.stock[item]
    expect(stock(source.id)).toBeCloseTo(0)
    expect(stock(foreign.id)).toBeCloseTo(70)
    expect(stock(local.id)).toBeCloseTo(30)
    expect(world.ground!.flows[local.id].curtailed[item]).toBeCloseTo(50)
    expect(world.ground!.flows[source.id].exports[item]).toBeCloseTo(70)
    const net = world.unposted!.reduce(
      (total, d) => total + d.value - (d.freight ?? 0),
      0,
    )
    expect(net).toBeCloseTo(70 * 110 + 30 * 90)
  }
})
it('records each immediate load with its own transport costs when the next buyer reuses the working row', () => {
  const { w, source, local, foreign } = setup()
  const plant = source.plant!
  plant.stock[item] = plant.target[item] = 200
  plant.unitCost = products.map(() => 40)
  plant.embeddedFreight = products.map(() => 3)
  const plain = structuredClone(w)
  clear(w)
  expect(w.unposted?.map(d => d.to)).toEqual([foreign.id, local.id])
  // Post the same two deliveries through the ordinary receipt API.
  // The first buyer and the visible foreign receipt must remain intact.
  const from = plain.bases[source.id]
  for (const { to: id, quantity } of w.unposted!) {
    const to = plain.bases[id]
    const freight = localFreight(from, to, item, 60)
    const gross = 1 + tariff(plain, from.ownerId, to.ownerId, item)
    const price = (60 + freight + to.plant!.price[item] / gross) / 2
    const shipping = quantity * freight
    from.plant!.stock[item] -= quantity
    to.plant!.stock[item] += quantity
    bookSale(plain, from, to, item, quantity, price,
      quantity * 40 + shipping, from.ownerId, shipping, 3 * quantity,
      undefined, undefined, undefined, 0, 0, undefined, false)
  }
  expect(w.unposted).toEqual(plain.unposted)
  expect(w.deals).toEqual(plain.deals)
  for (const b of [local, foreign]) {
    expect(b.merchants).toBe(plain.bases[b.id].merchants)
    expect(b.plant!.embeddedFreight).toEqual(plain.bases[b.id].plant!.embeddedFreight)
  }
})

it('trades off a profitable new export against restoring domestic supply after an actual shortage', () => {
  const { w, source, local, foreign } = setup()
  // The supplier itself has no replenishment order.
  source.plant!.target[item] = 100
  // Replay the same new orders and stocks next month, without carrying
  // any already negotiated contracts into this comparison.
  const next = structuredClone(w)
  function net(world: typeof w) {
    return world.unposted!.reduce(
      (sum, d) => sum + d.value - (d.freight ?? 0),
      0,
    )
  }
  clear(w)
  next.day += 30
  next.ground = structuredClone(w.ground!)
  reviewSupply(next)
  const policy = next.regionalPolicy!.byOwner[source.ownerId]
  expect(policy.shortage[item]).toBeCloseTo(50 / 80)
  expect(policy.restricted[item]).toBe(true)
  clear(next)
  expect(next.bases[foreign.id].plant!.stock[item]).toBe(0)
  expect(next.bases[local.id].plant!.stock[item]).toBeCloseTo(80)
  expect(next.bases[source.id].plant!.stock[item]).toBeCloseTo(20)
  expect(next.ground!.flows[local.id].curtailed[item]).toBe(0)
  expect(net(w) - net(next)).toBeCloseTo(70 * 110 - 50 * 90)
})

it('honours committed domestic quantities before the spot auction', () => {
  const { w, source, local, foreign } = setup()
  placeOrder(w, source, local, item, 80, 75)
  w.day += 30
  clear(w)
  expect(local.plant!.stock[item]).toBeCloseTo(80)
  expect(foreign.plant!.stock[item]).toBeCloseTo(20)
})
it('uses a second source once, in order of delivered price, without buying the same lot twice', () => {
  const { w, source, local, foreign } = setup()
  const p = source.plant!
  p.stock[item] = 30
  const q = foreign.plant!
  q.price[item] = 72
  q.stock[item] = 150
  q.target[item] = 100
  q.used[item] = q.inputs[item] = 0
  clear(w)
  expect(local.plant!.stock[item]).toBeCloseTo(80)
  expect(w.ground!.flows[local.id].alternate[item]).toBeCloseTo(50)
  expect(q.stock[item]).toBeCloseTo(100)
})
it('keeps slow deliveries outside both stores and settles once upon receipt across a save', () => {
  const { w, source, local, foreign } = setup()
  local.blockade = 'closed'
  foreign.damage = 0.8
  clear(w)
  const load = w.ground!.transit[0]
  expect(foreign.merchants).toBeCloseTo(100000 - load.items[0].invoice)
  foreign.businesses = {
    商社: { state: '閉鎖' } as import('./types').Business,
  }
  expect(load.arrive).toBeGreaterThan(w.day)
  expect(foreign.plant!.stock[item]).toBe(0)
  expect(source.plant!.stock[item] + load.items[0].quantity).toBeCloseTo(100)
  groundArrivals(w)
  const waiting = w.ground!.transit
  groundArrivals(w)
  expect(w.ground!.transit).toBe(waiting)
  const copy = JSON.parse(JSON.stringify(w)) as typeof w
  for (const world of [w, copy]) {
    world.day = load.arrive
    groundArrivals(world)
    groundArrivals(world)
    expect(world.ground!.transit).toHaveLength(0)
    expect(world.unposted).toHaveLength(1)
    const bill = world.unposted![0]
    expect(world.bases[foreign.id].merchants).toBeCloseTo(
      100000 - bill.value - bill.tariff,
    )
    expect(world.bases[foreign.id].plant!.stock[item]).toBeCloseTo(70)
  }
  expect(JSON.parse(JSON.stringify(copy))).toEqual(
    JSON.parse(JSON.stringify(w)),
  )
})
it('restores the same monthly market across a JSON save', () => {
  const w = coldWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const saved = JSON.parse(JSON.stringify(w)) as typeof w
  for (let i = 0; i < 31; i++) {
    step(w)
    step(saved)
  }
  expect(JSON.parse(JSON.stringify(saved))).toEqual(
    JSON.parse(JSON.stringify(w)),
  )
})

it('reverses the distribution when the export net falls to 80 Cr', () => {
  const { w, source, local, foreign } = setup()
  const freight = localFreight(source, foreign, item, 60)
  foreign.plant!.price[item] =
    (80 * 2 - 60 + freight) *
    (1 + tariff(w, source.ownerId, foreign.ownerId, item))
  clear(w)
  expect(local.plant!.stock[item]).toBeCloseTo(80)
  expect(foreign.plant!.stock[item]).toBeCloseTo(20)
  expect(w.ground!.flows[local.id].curtailed[item]).toBe(0)
  expect(w.unposted!.reduce((n, d) => n + d.value - d.freight!, 0)).toBeCloseTo(
    80 * 90 + 20 * 80,
  )
})

it('keeps lone surface demand for ships without admitting a synthetic ground delivery', () => {
  const { w, source, local, foreign } = setup()
  foreign.bodyId = 'moon'
  invalidateBases(w)
  const orders = clear(w)
  const flow = w.ground!.flows[foreign.id]
  expect(flow.ordered[item]).toBeCloseTo(70)
  expect(flow.unmet[item]).toBeCloseTo(70)
  expect(orders.get(foreign as Port)![item]).toBeCloseTo(70)
  expect(foreign.plant!.stock[item]).toBe(0)
  expect(source.plant!.stock[item] + local.plant!.stock[item]).toBeCloseTo(100)
})

it('does not take payment from a successor when the destination changes owner in transit', () => {
  const { w, local, foreign } = setup()
  local.blockade = 'closed'
  foreign.damage = 0.8
  clear(w)
  foreign.ownerId = local.ownerId
  invalidateBases(w)
  w.day = w.ground!.transit[0].arrive
  groundArrivals(w)
  expect(w.ground!.transit).toHaveLength(0)
  expect(foreign.plant!.stock[item]).toBe(0)
  expect(w.unposted).toHaveLength(1)
  expect(w.unposted![0].profit).toBeLessThan(0)
  expect(w.unposted![0].value).toBe(0)
  expect(Object.values(w.agreements!)[0].inTransit).toBe(0)
})

it('accepts food only when route costs fit the local bid', () => {
  const { w, source, local, foreign } = setup()
  foreign.blockade = 'test'
  for (const b of [source, local]) {
    b.plant!.lastBasicCost = [0, 0, 0, 2, 0]
    b.plant!.target[3] = 100
    b.reserves.food = 150
    b.stock.food = b.plant!.stock[3] = b === source ? 150 : 0
    prepareInfrastructure(b)
    b.infrastructure!.coverage = 1
  }
  source.plant!.price[3] = 2
  const efficient = localFreight(source, local, 3, 2)
  expect(efficient).toBeGreaterThan(localFreight(source, source, 3, 2))
  local.infrastructure!.coverage = 0.25
  const costly = localFreight(source, local, 3, 2)
  expect(costly).toBeGreaterThan(efficient)
  local.plant!.price[3] = 2 + (efficient + costly) / 2
  const improved = structuredClone(w)
  improved.bases[local.id].infrastructure!.coverage = 1
  clear(w)
  clear(improved)
  expect(local.stock.food).toBe(0)
  expect(improved.bases[local.id].stock.food).toBeGreaterThan(0)
  expect(improved.bases[local.id].plant!.deliveries![3]!.share).toBe(1)
})

it.each([40, 150])(
  'balances the landed invoice against a producer price of %i',
  (producer) => {
    const { w, source, local, foreign } = setup()
    local.blockade = 'test'
    const prices = (source.plant!.salePrice = Array(40).fill(0))
    prices[item] = producer
    const seller = source.merchants!,
      buyer = foreign.merchants!
    clear(w)
    const [d] = w.unposted!
    expect(d.freight).toBeGreaterThan(0)
    expect(buyer - foreign.merchants!).toBeCloseTo(d.value + d.tariff)
    expect(source.merchants! - seller).toBeCloseTo(
      d.value - producer * d.quantity,
    )
    expect(foreign.office!.current.imports).toBeCloseTo(d.value + d.tariff)
    expect(source.office!.current.exports).toBeCloseTo(d.value)
  },
)

it('blocks an insolvent or closed buyer and permits a funded reopening', () => {
  const { w, local, foreign } = setup()
  local.blockade = 'test'
  const desk = { state: '閉鎖', reserves: 0 } as import('./types').Business
  foreign.businesses = { 商社: desk }
  clear(w)
  expect(foreign.plant!.stock[item]).toBe(0)
  expect(w.ground!.flows[foreign.id].entryMargin).toBeGreaterThan(0)
  desk.state = '稼働'
  for (const cash of [-1, 0]) {
    foreign.merchants = cash
    w.factions[foreign.ownerId].tradeProfit = 1e12
    clear(w)
    expect(foreign.plant!.stock[item]).toBe(0)
    expect(foreign.merchants).toBe(cash)
  }
  foreign.merchants = 100000
  clear(w)
  expect(foreign.plant!.stock[item]).toBeCloseTo(70)
})

it('prefers better value among affordable offers but never exceeds the cash bid', () => {
  const { w, source, local, foreign } = setup()
  const p = local.plant!
  p.stock[item] = 100
  p.used[item] = p.inputs[item] = 0
  p.price[item] = 70
  p.quality = Array(40).fill(1)
  p.quality[item] = 4
  const expensive = structuredClone(w)
  expensive.bases[local.id].plant!.price[item] = foreign.plant!.price[item] + 1
  clear(w)
  expect(p.stock[item]).toBeCloseTo(30)
  expect(source.plant!.stock[item]).toBe(100)
  clear(expensive)
  expect(expensive.bases[local.id].plant!.stock[item]).toBe(100)
  expect(expensive.bases[source.id].plant!.stock[item]).toBeCloseTo(30)
})

it('limits the seller discount to cash and reserves after payroll and arrears', () => {
  const { w, source, local, foreign } = setup()
  local.blockade = 'test'
  source.merchants = 100
  const desk = {
    state: '稼働',
    reserves: 220,
    payroll: 15,
    arrears: 5,
  } as import('./types').Business
  source.businesses = { 商社: desk }
  source.plant!.salePrice = Array(40).fill(0)
  source.plant!.salePrice[item] = 150
  clear(w)
  const [d] = w.unposted!
  expect(d.quantity).toBeGreaterThan(0)
  expect(d.quantity).toBeLessThan(70)
  expect(d.quantity * 150 - d.value).toBeCloseTo(300)
  expect(source.merchants).toBeCloseTo(0)
  expect(desk.reserves).toBeCloseTo(20)
  expect(source.plant!.stock[item]).toBeCloseTo(100 - d.quantity)
  expect(foreign.plant!.stock[item]).toBeCloseTo(d.quantity)
  expect(foreign.merchants).toBeCloseTo(100000 - d.value - d.tariff)
})

it('does not ship or charge for an unfunded discount', () => {
  const { w, source, local, foreign } = setup()
  local.blockade = 'test'
  source.merchants = 0
  source.businesses = {}
  source.plant!.salePrice = Array(40).fill(150)
  clear(w)
  expect(source.plant!.stock[item]).toBe(100)
  expect(foreign.plant!.stock[item]).toBe(0)
  expect(foreign.merchants).toBe(100000)
  expect(source.merchants).toBe(0)
})

it('rechecks the producer price in transit and releases the unused invoice', () => {
  const { w, source, local, foreign } = setup()
  local.blockade = 'test'
  foreign.damage = 0.8
  clear(w)
  const load = w.ground!.transit[0]
  source.merchants = 20
  source.businesses = {}
  source.plant!.salePrice = Array(40).fill(load.items[0].price + 10)
  w.day = load.arrive
  groundArrivals(w)
  const [d] = w.unposted!
  expect(d.quantity).toBeCloseTo(2)
  expect(source.merchants).toBeCloseTo(0)
  expect(foreign.plant!.stock[item]).toBeCloseTo(2)
  expect(foreign.merchants).toBeCloseTo(100000 - d.value - d.tariff)
})

it.each([0, 1])('honors the last %i Cr of shared supplier credit before the cap', room => {
  const { w, source, local, foreign } = setup()
  local.blockade = 'test'
  foreign.merchants = 0
  merchantFlow(foreign)
  foreign.office!.last = { ...foreign.office!.current, sales: 3200 }
  source.businesses = {
    商社: { state: '稼働', reserves: 5100, payroll: 100 } as Business,
  }
  const claim = {
    from: source.id, seller: source.ownerId, buyer: foreign.ownerId, due: w.day + 60,
  }
  w.external = {
    debts: {
      [foreign.id]: [
        { ...claim, kind: 'loan', balance: 300 },
        { ...claim, kind: 'credit', balance: 500 - room },
      ],
    },
    bills: {}, pairs: {}, committed: {},
  }
  clear(w)
  const invoice = w.unposted?.[0]
  expect((invoice?.value ?? 0) + (invoice?.tariff ?? 0)).toBeCloseTo(room)
  expect(source.businesses.商社.reserves).toBeCloseTo(5100 - room)
  expect(foreign.merchants).toBeCloseTo(0)
  expect(w.external.debts[foreign.id].reduce((n, d) => n + d.balance, 0)).toBeCloseTo(800)
})

it('funds only the matched surface invoice and carries the same claim through save and repayment or default', () => {
  const { w, source, local, foreign } = setup()
  local.blockade = 'test'
  source.businesses = {
    商社: {
      state: '稼働',
      reserves: 5100,
      payroll: 100,
      profit: 20,
      losses: 0,
      cost: 10,
    } as Business,
  }
  const desk = source.businesses.商社
  merchantFlow(foreign)
  foreign.office!.last = { ...foreign.office!.current, sales: 3200 }
  foreign.merchants = 0
  clear(w)
  const d = w.unposted![0]
  expect(d.value + d.tariff).toBeCloseTo(800)
  expect(source.plant!.stock[item] + foreign.plant!.stock[item]).toBeCloseTo(
    100,
  )
  expect(foreign.merchants).toBeCloseTo(0)
  expect(desk.reserves).toBeCloseTo(4300)
  const book = w.external!
  const pair = book.pairs[source.ownerId + '|' + foreign.ownerId]
  expect(book.debts[foreign.id]).toHaveLength(1)
  expect(book.debts[foreign.id][0].balance).toBeCloseTo(pair.credit)
  const loaded: World = JSON.parse(JSON.stringify(w))
  for (const world of [w, loaded]) {
    world.day += 90
    const port = world.bases[foreign.id]
    port.merchants = 300
    expect(importRoom(world, port)).toBe(0)
    collectExternal(world, port)
    closeExternal(world)
    expect(world.external!.debts[port.id][0].balance).toBeCloseTo(500)
    expect(port.merchants).toBeCloseTo(0)
  }
  expect(loaded.external).toEqual(book)
  const port = loaded.bases[foreign.id]
  port.merchants = 600
  collectExternal(loaded, port)
  closeExternal(loaded)
  expect(port.merchants).toBeCloseTo(100)
  expect(loaded.bases[source.id].businesses!.商社.reserves).toBeCloseTo(5100)
  expect(loaded.external!.debts[foreign.id]).toBeUndefined()
  w.day += 270
  closeExternal(w)
  closeExternal(w)
  expect(pair.loss).toBeCloseTo(500)
  expect(desk.profit).toBeCloseTo(-480)
  expect(desk.reserves).toBeCloseTo(4600)
  expect(book.debts[foreign.id]).toBeUndefined()
})

it.each(['gift', 'loan', 'procurement', 'cash'] as const)(
  'uses a real food lot and the proper payer for %s',
  (kind) => {
    const { w, source, local, foreign } = setup()
    local.blockade = 'test'
    const seller = w.factions[source.ownerId],
      buyer = w.factions[foreign.ownerId]
    w.relations[relationKey(source.ownerId, foreign.ownerId)] =
      kind === 'loan' ? 30 : 90
    const donor = kind === 'procurement' ? buyer : seller
    donor.budget = {
      reserves: 10000,
      revenue: 120000,
      spending: 1000,
    } as import('./budget').Budget
    for (const b of [source, foreign]) {
      const p = b.plant!
      p.target[item] = 0
      p.stock[item] = 0
      p.inputs[item] = p.used[item] = 0
      p.target[3] = 1000
      b.reserves.food = 1500
      b.stock.food = p.stock[3] = b === source ? 1000 : 0
      p.price[3] = b === source ? 1 : 8
      p.used[3] = 100
    }
    foreign.merchants = kind === 'cash' ? 10000 : 0
    clear(w)
    const d = w.unposted![0]
    expect(d.item).toBe(3)
    expect(d.quantity).toBeGreaterThan(0)
    expect(foreign.stock.food).toBeCloseTo(d.quantity)
    expect(source.stock.food).toBeCloseTo(1000 - d.quantity)
    if (kind === 'cash') {
      expect(w.external).toBeUndefined()
      expect(foreign.merchants).toBeCloseTo(10000 - d.value - d.tariff)
      expect(donor.budget.reserves).toBe(10000)
      return
    }
    const book = w.external!
    const paid = d.value + d.tariff
    expect(paid).toBeCloseTo(100)
    expect(book.pairs[seller.id + '|' + buyer.id][kind]).toBeCloseTo(paid)
    expect(donor.budget.reserves).toBeCloseTo(10000 - paid)
    expect(foreign.merchants).toBeCloseTo(0)
    if (kind === 'loan') {
      expect(book.bills[seller.id]).toBeUndefined()
      expect(book.debts[foreign.id][0].balance).toBeCloseTo(paid)
      w.day += 180
      foreign.merchants = paid
      collectExternal(w, foreign)
      closeExternal(w)
      expect(donor.budget.reserves).toBeCloseTo(10000)
      expect(foreign.merchants).toBeCloseTo(0)
    } else expect(book.bills[donor.id]).toBeCloseTo(paid)
    expect(book.debts[foreign.id]).toBeUndefined()
  },
)

function unpaidFood() {
  const { w, source, local, foreign: b } = setup()
  local.blockade = 'test'
  for (const port of [source, b]) {
    const p = port.plant!
    p.target[item] = p.stock[item] = p.inputs[item] = p.used[item] = 0
    p.target[3] = 1000
    port.reserves.food = 1500
    port.stock.food = p.stock[3] = port === source ? 1000 : 0
    p.price[3] = port === source ? 1 : 8
    p.used[3] = 100
  }
  b.merchants = 150
  const seller = source.ownerId,
    buyer = b.ownerId
  const pair = {
    seller,
    buyer,
    credit: 100,
    loan: 0,
    loss: 0,
    procurement: 0,
    publicLoss: 0,
    gift: 0,
    repaid: 0,
  }
  w.external = {
    committed: {},
    bills: {},
    debts: {
      [b.id]: [
        {
          from: source.id,
          seller,
          buyer,
          kind: 'credit',
          due: w.day,
          balance: 100,
        },
      ],
    },
    pairs: { [seller + '|' + buyer]: pair },
  }
  return { w, source, b, pair }
}

it('holds even cash food orders on the due date until the debt is repaid', () => {
  const { w, source, b, pair } = unpaidFood()
  w.day--
  expect(importRoom(w, b)).toBeGreaterThanOrEqual(150)
  w.day++
  expect(importRoom(w, b)).toBe(0)
  clear(w)
  clear(w)
  expect(source.stock.food).toBe(1000)
  expect(b.stock.food).toBe(0)
  expect(b.merchants).toBe(150)
  collectExternal(w, b)
  closeExternal(w)
  expect(pair.repaid).toBe(100)
  expect(b.merchants).toBe(50)
  expect(importRoom(w, b)).toBeGreaterThanOrEqual(50)
  clear(w)
  expect(b.stock.food).toBeGreaterThan(0)
  expect(source.stock.food + b.stock.food).toBeCloseTo(1000)
})

it('keeps the food order on hold after a partial payment despite a cash inflow', () => {
  const { w, b, pair } = unpaidFood()
  b.merchants = 40
  clear(w)
  expect(b.stock.food).toBe(0)
  collectExternal(w, b)
  closeExternal(w)
  expect(pair.repaid).toBe(40)
  b.merchants = 70
  clear(w)
  expect(b.stock.food).toBe(0)
  expect(b.merchants).toBe(70)
  collectExternal(w, b)
  closeExternal(w)
  expect(pair.repaid).toBe(100)
  expect(b.merchants).toBe(10)
  expect(importRoom(w, b)).toBeGreaterThanOrEqual(10)
})
it('settles a same-month ground sale once, including both manufacturers on the contract', () => {
  const { w, source, foreign } = setup()
  foreign.blockade = 'closed'
  ownedSteel(source)
  clear(w)
  const a = Object.values(w.agreements!)[0]
  expect(a.suppliers!.co0).toMatchObject({
    ordered: 24,
    pending: 0,
    delivered: 24,
  })
  expect(a.suppliers!.co1.delivered).toBeCloseTo(16)
  const sale = sellOutput(source, '製鋼所', [item])
  expect(sale.revenue).toBeCloseTo(80 * 60)
  const accounts = source.plots!.製鋼所.accounts!
  expect(accounts.co0.stock).toBeCloseTo(6)
  expect(accounts.co1.stock).toBeCloseTo(4)
  expect(source.enterpriseStock!.quantity[item]).toBeCloseTo(10)
  expect(accounts.co0.sales).toBeCloseTo(24 * 60)
})

it('unloads paid fuel at an unmaintained depot without reopening ordinary commerce', () => {
  const { w, source, local, foreign } = setup()
  local.blockade = 'closed'
  foreign.maintenancePaid = 0
  foreign.stock.fuel = 0
  source.stock.fuel = source.reserves.fuel
  for (const b of [source, foreign]) {
    const p = b.plant!
    p.price[4] = b === source ? 1 : 100
    p.target[4] = 100
    p.used[4] = 100
    p.stock[4] = b.stock.fuel
  }
  clear(w)
  const load = w.ground!.transit.find((x) => x.to === foreign.id)!
  expect(load.items.map((x) => x.item)).toEqual([4])
  expect(load.arrive - w.day).toBe(130) // 160 days less the current closing period
  expect(foreign.merchants).toBeLessThan(100000)
  expect(foreign.stock.fuel).toBe(0)
  w.day = load.arrive
  groundArrivals(w)
  expect(foreign.stock.fuel).toBeGreaterThan(0)
})

it('skips offers on a body with no orders but keeps its missing industrial inputs', () => {
  const { w, source, foreign } = setup()
  const seller = structuredClone(source) as Port
  const factory = structuredClone(foreign) as Port
  seller.bodyId = factory.bodyId = 'moon'
  seller.id = 'b1000'
  factory.id = 'b1001'
  w.bases[seller.id] = seller
  w.bases[factory.id] = factory
  invalidateBases(w)
  seller.plant.stock[item] = 1200
  factory.plant.target[item] = 100
  factory.plant.stock[item] = 75
  factory.plant.used[item] = 0
  factory.plant.inputs[item] = 100
  const orders = new OrderBook()
  const ask = vi.spyOn(orders.at(seller), 'ask')
  const run = () =>
    groundMarket(w, [], new Map(), new Map(), new Map(), undefined, orders)
  run()
  expect(ask).not.toHaveBeenCalledWith(item)
  expect(w.ground!.flows[factory.id].curtailed[item]).toBe(25)
  factory.plant.stock[item] = 0
  run()
  expect(ask).toHaveBeenCalledWith(item)
  expect(factory.plant.stock[item]).toBeGreaterThan(0)
})

it.each([1, 0.999])('delivers fresh food to urban crews at damage %s without accelerating general goods', damage => {
  const { w, source, local, foreign } = setup()
  local.blockade = 'closed'
  foreign.damage = damage
  foreign.maintenancePaid = 1
  foreign.stock.food = 0
  source.stock.food = source.reserves.food
  for (const b of [source, foreign]) {
    const p = b.plant!
    p.price[3] = b === source ? 1 : 100
    p.target[3] = 100
    p.used[3] = 100
    p.stock[3] = b.stock.food
  }
  clear(w)
  const load = w.ground!.transit.find(x =>
    x.to === foreign.id && x.items.some(x => x.item === 3),
  )!
  expect(load.arrive - w.day).toBe(130)
  expect(load.items.map(x => x.item)).toEqual([3])
  expect(foreign.merchants).toBeLessThan(100000)
  expect(foreign.stock.food).toBe(0)
  w.day = load.arrive
  groundArrivals(w)
  expect(foreign.stock.food).toBeGreaterThan(0)
  expect(foreign.stock.food).toBeLessThan(load.items[0].quantity)
  expect(foreign.plant!.stock[item]).toBe(0)
})

it('limits manual receipts by staff and shares the cap across all relief lots', () => {
  const { w, source, local, foreign } = setup()
  local.blockade = 'closed'
  foreign.damage = 1
  foreign.stock.fuel = 0
  foreign.stock.water = 0
  source.stock.fuel = source.reserves.fuel
  source.stock.water = source.reserves.water
  for (const b of [source, foreign]) {
    const p = b.plant!
    for (const i of [0, 4]) {
      p.price[i] = b === source ? 1 : 100
      p.target[i] = 100
      p.used[i] = 100
      p.stock[i] = i === 0 ? b.stock.water : b.stock.fuel
    }
  }
  foreign.labor = { force: 0 } as NonNullable<typeof foreign.labor>
  clear(w)
  expect(w.ground!.transit).toHaveLength(0)
  foreign.labor!.force = 1
  clear(w)
  const loads = w.ground!.transit.flatMap(x => x.items)
  expect(loads.reduce((n,x) => n+x.quantity*products[x.item].mass,0)).toBeCloseTo(1)
})

it('still dispatches the remainder on the slow route after paid relief fills the manual quota', () => {
  const { w, source, local, foreign } = setup()
  local.blockade = 'closed'
  foreign.damage = 0.96
  foreign.maintenancePaid = 1
  foreign.labor = { force: 1 } as NonNullable<typeof foreign.labor>
  foreign.stock.fuel = 0
  source.stock.fuel = source.reserves.fuel
  for (const b of [source, foreign]) {
    const p = b.plant!
    p.price[4] = b === source ? 1 : 100
    p.target[4] = 100
    p.used[4] = 100
    p.stock[4] = b.stock.fuel
  }
  const fuel = source.stock.fuel
  clear(w)
  const loads = w.ground!.transit.filter(x => x.items.some(p => p.item === 4))
  expect(loads.map(x => x.arrive - w.day)).toEqual([130, 170])
  const lots = loads.flatMap(x => x.items.filter(p => p.item === 4))
  expect(lots[0].quantity * products[4].mass).toBeCloseTo(1)
  expect(lots[0].quantity + lots[1].quantity).toBeCloseTo(fuel - source.stock.fuel)
})

it('quotes unmet maintenance fuel for a ruined city without booking a sale', () => {
  const { w, source, local, foreign } = setup()
  local.blockade = 'closed'
  foreign.damage = 1
  foreign.stock.fuel = 0
  foreign.balance.fuel = 0
  foreign.maintenance = { ...foreign.stock, fuel: 3 }
  foreign.businesses = { 商社: { state: '閉鎖' } as import('./types').Business }
  foreign.labor = { force: 2 } as NonNullable<typeof foreign.labor>
  source.stock.fuel = source.reserves.fuel
  for (const b of [source, foreign]) {
    const p = b.plant!
    p.price[4] = b === source ? 1 : 100
    p.target[4] = 100
    p.used[4] = 0
    p.stock[4] = b.stock.fuel
  }
  clear(w)
  expect(w.ground!.flows[foreign.id].reliefMargin).toBeGreaterThan(0)
  expect(w.ground!.transit).toHaveLength(0)
  const cash = foreign.merchants
  foreign.merchants = 0
  w.factions[foreign.ownerId].bank = undefined
  clear(w)
  expect(w.ground!.flows[foreign.id].reliefMargin).toBeUndefined()
  foreign.merchants = cash
  foreign.maintenance.fuel = 0
  clear(w)
  expect(w.ground!.flows[foreign.id].reliefMargin).toBeUndefined()
})

it('clears real ground lots in Wasm with the same quotes, bookings and arrival balances', async () => {
  const {testEngine} = await import('../test/wasm')
  const {setEngine} = await import('../wasm/engine')
  const {w} = setup()
  function run(world: World) {
    clear(world)
    const loads = structuredClone(world.ground!.transit)
    for(let i=0;i<30;i++) {
      world.day++
      groundArrivals(world)
    }
    return {loads,ground: world.ground, buyers: [world.bases.b19,world.bases.b1], seller:world.bases.b0}
  }
  const expected = run(structuredClone(w))
  const e = testEngine()
  setEngine(e)
  try {
    const result = run(structuredClone(w))
    expect(e.world!.counts[64]).toBe(0) // The first ranking is already part of the quote.
    expect(e.world!.counts[62]).toBe(0)
    for (const rule of [238, 158]) expect(e.world!.counts[rule]).toBeGreaterThan(0)
    expect(result).toEqual(expected)
  } finally {
    setEngine(undefined)
  }
})

it('keeps contract precedence and skips dormant calls when reusing the local schedule', () => {
  const { w, source, local, foreign } = setup()
  // Insert the later ID first. Only one of these buyers can be fully served.
  const later = placeOrder(w, source, local, item, 80, 75)!
  const first = placeOrder(w, source, foreign, item, 70, 80)!
  const next = item + 1
  const idle = local.plant!
  idle.used[next] = 20
  idle.target[next] = 100
  idle.stock[next] = 100
  const dormant = placeOrder(w, source, local, next, 20, 75)!
  const refresh = () => {
    w.day += 30
    source.plant!.stock[item] = 100
    local.plant!.stock[item] = foreign.plant!.stock[item] = 0
    // Compare against grouping and sorting a fresh ledger each turn.
    const reference = structuredClone(w)
    clear(reference)
    groundMarket(w, auctionAgreements(w), new Map(), new Map())
    expect(w.ground).toEqual(reference.ground)
    expect(w.agreements).toEqual(reference.agreements)
    expect(w.unposted).toEqual(reference.unposted)
    expect(dormant.delivered).toBe(20)
  }
  refresh()
  expect(first.delivered).toBeGreaterThan(70)
  const prior = first.delivered
  first.next = w.day + 60
  refresh()
  expect(first.delivered).toBe(prior)
  later.state = '終了'
  later.ended = w.day
  refresh()
  expect(first.delivered).toBeGreaterThan(prior)
  invalidateBases(w)
  refresh()
})

it('prices two contracts together and consumes the shared seller in order', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, source, local, foreign } = setup()
  placeOrder(w, source, local, item, 80, 75)
  placeOrder(w, source, foreign, item, 70, 80)
  w.day += 30
  const ref = structuredClone(w)
  clear(ref)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  // Grow after approval and before dispatch. The second buyer must still
  // see the first buyer's payment and the remaining seller stock.
  const { GroundSales } = await import('./groundSales')
  const commit = GroundSales.prototype.commit
  const grow = vi.spyOn(GroundSales.prototype, 'commit').mockImplementationOnce(
    function (this: InstanceType<typeof GroundSales>, supply, posting) {
      e.world!.utilities.memory.grow(1)
      commit.call(this, supply, posting)
    },
  )
  onTestFinished(() => grow.mockRestore())
  clear(w)
  expect(grow).toHaveBeenCalled()
  expect(e.world!.counts[256]).toBe(1) // Precedence and both prices together.
  expect(e.world!.counts[64]).toBe(0)
  expect(w.agreements).toEqual(ref.agreements)
  expect(w.ground).toEqual(ref.ground)
  expect(w.unposted).toEqual(ref.unposted)
  expect(source.plant!.stock[item]).toBeCloseTo(0)
})

it('pools regional orders before credit allocation and redistributes uncovered inputs in batches', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, source, local, foreign } = setup()
  // Equal prices allow pooling. The warehouse covers part of the machine's
  // inputs, and an inbound manifest covers another part.
  source.plant!.price[item] = local.plant!.price[item]
  foreign.blockade = 'test'
  local.merchants = 1
  w.factions[local.ownerId].bank = undefined
  for (let i = 16; i < 26; i++) {
    for (const b of [source, local]) {
      const p = b.plant!
      p.price[i] = 30
      p.target[i] = 100
      p.stock[i] = b === source ? 70 : 0
      p.inputs[i] = b === source ? 0 : 95
      p.used[i] = p.inputs[i]
    }
  }
  function run(world: World) {
    const cargo = new Float64Array(products.length)
    cargo[16] = 5
    const pending = new Map([[source.id, cargo]])
    const left = groundMarket(world, [], pending, new Map())
    return { ground: world.ground, left: [...left.values()] }
  }
  const reference = run(structuredClone(w))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const result = run(w)
  expect(result).toEqual(reference)
  expect(result.ground!.flows[local.id].curtailed[16]).toBeCloseTo(20)
  expect(e.world!.counts[49]).toBe(0)
  for (const rule of [21, 48, 50]) expect(e.world!.counts[rule]).toBe(1)
})

it('keeps both warehouses in order after an unfunded foreign bid', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, source, local, foreign } = setup()
  source.plant!.stock[item] = 50
  const second = structuredClone(source)
  second.id = 'b1000'
  w.bases[second.id] = second
  invalidateBases(w)
  // The foreign buyer bids more, but cannot pay even the first lot.
  // The next buyer needs both of the identically priced warehouses.
  foreign.merchants = -1
  foreign.businesses = undefined
  w.factions[foreign.ownerId].bank = undefined
  const reference = structuredClone(w)
  clear(w)
  expect(foreign.plant!.stock[item]).toBe(0)
  expect(local.plant!.stock[item]).toBeCloseTo(80)
  expect(w.unposted?.map(d => d.from)).toEqual([source.id, second.id])
  setEngine(testEngine())
  onTestFinished(() => setEngine(undefined))
  clear(reference)
  expect(w.ground).toEqual(reference.ground)
  expect(w.unposted).toEqual(reference.unposted)
})

it('keeps a dearer fallback when only that invoice can unlock supplier credit', () => {
  const { w, source, local, foreign } = setup()
  w.factions[foreign.ownerId].bank = undefined
  foreign.businesses = undefined
  merchantFlow(foreign)
  foreign.office!.last = { ...foreign.office!.current, sales: 100000 }
  local.businesses = {
    商社: { state: '稼働', reserves: 100000, payroll: 0 } as Business,
  }
  source.plant!.target[item] = 100
  const seller = local.plant!
  seller.price[item] = 110
  seller.stock[item] = seller.target[item] = 100
  seller.used[item] = seller.inputs[item] = 0
  const buyer = foreign.plant!
  // This other order consumes almost all of the opening allocation.
  // The contract therefore spends more than the first item's share.
  buyer.target[16] = buyer.used[16] = 100000
  buyer.price[16] = 100
  placeOrder(w, source, foreign, item, 20, 75)
  w.day += 30
  const gross = 1 + tariff(w, source.ownerId, foreign.ownerId, item)
  const invoice = (from: typeof source) => {
    const ask = from.plant!.price[item]
    const floor = ask + localFreight(from, foreign, item, ask)
    return 70 * ((floor + buyer.price[item] / gross) / 2) * gross
  }
  // The first quote cannot use supplier credit. The next one exceeds
  // available cash, so its uncovered portion is still eligible.
  const difference = (invoice(local) - invoice(source)) / 2
  foreign.merchants = 20 * 75 * gross + invoice(source) + difference
  clear(w)
  expect(w.unposted?.map(d => d.from)).toEqual([source.id, local.id])
  expect(w.ground!.flows[foreign.id].alternate[item]).toBeGreaterThan(0)
  expect(w.external?.debts[foreign.id]?.[0]?.balance).toBeCloseTo(difference)
})

it('keeps the negative item budget when a contract spends another product’s cash share', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, source, local, foreign } = setup()
  foreign.blockade = 'test'
  local.merchants = 5000
  local.businesses = undefined
  w.factions[local.ownerId].bank = undefined
  const p = local.plant!
  p.target[16] = p.used[16] = 10000
  p.price[16] = 100
  placeOrder(w, source, local, item, 20, 75)
  w.day += 30
  const expected = structuredClone(w)
  clear(expected)
  expect(expected.bases[local.id].plant!.stock[item]).toBeCloseTo(20)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  clear(w)
  expect(local.plant!.stock[item]).toBeCloseTo(20)
  expect(w.ground).toEqual(expected.ground)
  expect(w.unposted).toEqual(expected.unposted)
})

it('rechecks a rejected fixed price after an earlier delivery changes the buyer grade', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, source, local, foreign } = setup()
  local.plant!.stock[item] = 100
  local.plant!.price[item] = 60
  local.plant!.used[item] = local.plant!.inputs[item] = 0
  for (const b of [source, local, foreign])
    b.plant!.quality = products.map(() => 1)
  source.plant!.quality![item] = 1.1
  foreign.plant!.quality![item] = 1.5
  placeOrder(w, source, foreign, item, 30, 75)
  // At grade 1.5 the buyer rejects 130. The first lot lowers its grade
  // to 1.1, so the second contract must be admitted in the same round.
  const second = placeOrder(w, local, foreign, item, 40, 130)!
  w.day += 30
  const reference = structuredClone(w)
  clear(reference)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  clear(w)
  expect(e.world!.counts[158]).toBeGreaterThan(0)
  expect(second.delivered).toBe(80)
  expect(w.agreements).toEqual(reference.agreements)
  expect(w.ground).toEqual(reference.ground)
  expect(w.unposted).toEqual(reference.unposted)
})

function ownedSteel(source: World['bases'][string]) {
  source.plots = {
    製鋼所: {
      item,
      active: 1,
      streak: 1,
      book: 100,
      pledged: 0,
      lots: ['', 'co0', 'co1'].map((owner, k) => ({
        owner,
        units: [5, 3, 2][k],
        made: 0,
        sales: 0,
        result: 0,
      })),
    },
  }
  const p = source.plant!
  p.made[item] = 100
  sellOutput(source, '製鋼所', [item])
  p.made[item] = 0
}

it('posts successive ground sales with both owners, customs, merchant cash and stock in Wasm', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, source, local, foreign } = setup()
  ownedSteel(source)
  placeOrder(w, source, local, item, 50, 75)
  placeOrder(w, source, foreign, item, 50, 80)
  w.day += 30
  function run(world: World) {
    clear(world)
    return {
      sites: [world.bases[source.id], world.bases[local.id], world.bases[foreign.id]],
      deals: world.unposted,
      agreements: world.agreements,
      ground: world.ground,
    }
  }
  const reference = run(structuredClone(w))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(run(w)).toEqual(reference)
  expect(e.world!.counts[158]).toBe(1)
  expect(w.unposted).toHaveLength(2)
  expect(source.plots!.製鋼所.accounts!.co0.delivered).toBeCloseTo(30)
})

it('uses free reserves on the domestic contract before financing a dutiable delivery', async ({
  onTestFinished,
}) => {
  const { openBank } = await import('./credit')
  const { marketEngine, testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, source, local, foreign } = setup()
  source.plant!.stock[item] = foreign.plant!.stock[item] = 40
  foreign.plant!.used[item] = foreign.plant!.inputs[item] = 0
  foreign.plant!.price[item] = 60
  local.plant!.stock[item] = 180
  local.merchants = 20
  local.businesses = {
    商社: { state: '稼働', reserves: 3100, payroll: 100, arrears: 10 } as Business,
  }
  const bank = w.factions[local.ownerId].bank = openBank()
  bank.cash = bank.equity = 1000000
  for (const port of [source, foreign]) placeOrder(w, port, local, item, 40, 75)
  w.day += 30
  const reference = structuredClone(w)
  setEngine(marketEngine())
  onTestFinished(() => setEngine(undefined))
  const rate = tariff(w, foreign.ownerId, local.ownerId, item)
  groundMarket(w, auctionAgreements(w), new Map(), new Map())
  expect(w.unposted?.map(d => d.from)).toEqual([source.id, foreign.id])
  expect(local.plant!.stock[item]).toBeCloseTo(260)
  expect(local.businesses.商社.reserves).toBeCloseTo(110)
  // After the first invoice only 10 Cr is available above protected payroll.
  expect(bank.loans).toBeCloseTo(40 * 75 * (1 + rate) - 10)
  setEngine(testEngine())
  clear(reference)
  expect(w.unposted).toEqual(reference.unposted)
  expect(w.agreements).toEqual(reference.agreements)
  expect(bank).toEqual(reference.factions[local.ownerId].bank)
})

it('settles an import from firm reserves and a bank in the same Wasm invoice', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { openBank } = await import('./credit')
  const { w, source, local, foreign } = setup()
  foreign.blockade = 'test'
  local.merchants = 10
  local.businesses = { 商社: { state: '稼働', reserves: 90, payroll: 20 } as Business }
  const bank = w.factions[local.ownerId].bank = openBank()
  bank.cash = bank.equity = 1000000
  bank.deposits = 0
  placeOrder(w, source, local, item, 20, 75)
  w.day += 30
  const expected = structuredClone(w)
  clear(expected)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  clear(w)
  expect(bank.loans).toBeGreaterThan(0)
  expect(e.world!.counts[42]).toBe(0)
  expect(bank).toEqual(expected.factions[local.ownerId].bank)
  expect(local.merchants).toBe(expected.bases[local.id].merchants)
  expect(local.businesses).toEqual(expected.bases[local.id].businesses)
  expect(w.ground).toEqual(expected.ground)
})

it('uses the cash left by a previous contract when the bank terms do not change', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { openBank } = await import('./credit')
  const { w, source, local, foreign } = setup()
  local.plant!.stock[item] = 100
  local.plant!.used[item] = local.plant!.inputs[item] = 0
  foreign.merchants = 2100
  foreign.businesses = undefined
  w.factions[foreign.ownerId].bank = openBank()
  for (const seller of [source, local])
    placeOrder(w, seller, foreign, item, 20, 75)
  w.day += 30
  const expected = structuredClone(w)
  clear(expected)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  clear(w)
  const delivered = foreign.plant!.stock[item]
  expect(delivered).toBeGreaterThan(20)
  expect(delivered).toBeLessThan(40)
  expect(foreign.merchants).toBe(expected.bases[foreign.id].merchants)
  expect(w.agreements).toEqual(expected.agreements)
  expect(w.ground).toEqual(expected.ground)
})

it('quotes two sellers against the same import loan without repeating the second invoice', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { openBank } = await import('./credit')
  const { w, source, local, foreign } = setup()
  local.plant!.stock[item] = source.plant!.stock[item] = 35
  local.plant!.price[item] = 60
  local.plant!.used[item] = local.plant!.inputs[item] = 0
  // Stock just below the safety target prevents a new refill order between deliveries.
  foreign.plant!.stock[item] = 150
  foreign.merchants = 10
  foreign.businesses = { 商社: { state: '稼働', reserves: 90, payroll: 20 } as Business }
  const bank = w.factions[foreign.ownerId].bank = openBank()
  bank.cash = bank.equity = 1000000
  bank.deposits = 0
  for (const seller of [source, local])
    placeOrder(w, seller, foreign, item, 35, 75)
  w.day += 30
  const expected = structuredClone(w)
  clear(expected)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  clear(w)
  expect(foreign.plant!.stock[item]).toBeCloseTo(220)
  expect(bank.loans).toBeGreaterThan(0)
  expect(bank).toEqual(expected.factions[foreign.ownerId].bank)
  expect(foreign.merchants).toBe(expected.bases[foreign.id].merchants)
  expect(w.agreements).toEqual(expected.agreements)
  expect(w.ground).toEqual(expected.ground)
  expect(e.world!.counts[158]).toBe(1)
})

it('reuses only the spherical distance for unchanged endpoint coordinates', () => {
  const { source, local } = setup()
  Object.assign(source.weather, { lat: 20, lon: 10 })
  Object.assign(local.weather, { lat: 50, lon: 80 })
  const freight = () => localFreight(source, local, 3, 2)
  const sin = vi.spyOn(Math, 'sin')
  try {
    freight()
    sin.mockClear()
    const again = freight()
    expect(sin).not.toHaveBeenCalled()
    local.weather.lon += 0.000001
    const moved = freight()
    expect(moved).not.toBe(again)
    expect(moved).toBe(localFreight(structuredClone(source), structuredClone(local), 3, 2))
    source.weather.lat += 0.001
    expect(freight()).toBe(localFreight(structuredClone(source), structuredClone(local), 3, 2))
    expect(freight()).not.toBe(moved)
  } finally {
    sin.mockRestore()
  }
})

it('keeps fallback order after selecting the best quote from four sellers', async () => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, source, foreign, local } = setup()
  source.plant!.stock[item] = 15
  source.plant!.target[item] = 15
  const sellers = [foreign, structuredClone(foreign), structuredClone(foreign)]
  for (const [j, seller] of sellers.entries()) {
    if (j) seller.id = 'other' + j
    const p = seller.plant!
    p.stock[item] = 25
    p.price[item] = 62 + j
    p.target[item] = 25
    p.used[item] = p.inputs[item] = 0
    w.bases[seller.id] = seller
  }
  invalidateBases(w)
  const reference = structuredClone(w)
  clear(w)
  expect(local.plant!.stock[item]).toBeCloseTo(80)
  expect(w.ground!.flows[local.id].alternate[item]).toBeGreaterThan(0)
  setEngine(testEngine())
  try {
    clear(reference)
    expect(w.ground).toEqual(reference.ground)
    expect(w.unposted).toEqual(reference.unposted)
    expect(w.agreements).toEqual(reference.agreements)
  } finally {
    setEngine(undefined)
  }
})

it('reuses a price ladder after the buyers, grades and market size change', () => {
  const { w, local, source, foreign } = setup()
  clear(w)
  expect(local.plant!.stock[item]).toBeCloseTo(30)
  // Start the next auction with the former seller bidding for stock.
  // A cloned world has no cached rows and must post the same journal.
  for (const blocked of [true, false]) {
    w.day += 30
    foreign.blockade = blocked ? 'closed' : undefined
    for (const [b, price, quantity] of [
      [source, 190, 0],
      [local, 70, 35],
      [foreign, 55, 45],
    ] as const) {
      const p = b.plant!
      p.price[item] = price
      p.stock[item] = quantity
      p.target[item] = quantity || 300
      p.used[item] = p.inputs[item] = quantity ? 0 : 66
      p.quality = products.map(() => 1)
      if (b === local) p.quality[item] = blocked ? 0.9 : 1.05
    }
    const cold = structuredClone(w)
    clear(w)
    clear(cold)
    expect(source.plant!.stock[item]).toBeGreaterThan(0)
    expect(JSON.stringify(w)).toBe(JSON.stringify(cold))
  }
})

it('rechecks the seller after a flight takes stock left by two surface contracts', () => {
  const { w, source, local, foreign } = setup()
  placeOrder(w, source, local, item, 20, 75)
  placeOrder(w, source, foreign, item, 15, 80)
  w.day += 30
  const book = OrderBook.begin(w)
  book.startOpening([source as Port, local as Port, foreign as Port])
  const seller = book.at(source as Port)
  seller.spare(item)
  expect(seller.onHand(item)).toBe(100)
  let loaded = 0
  groundMarket(w, auctionAgreements(w), new Map(), new Map(), new Map(), (_, i) => {
    if (i === item && !loaded) {
      expect(source.plant!.stock[item]).toBeCloseTo(65)
      // The seller also loads a parcel bound for a different destination.
      loaded = 50
      source.plant!.stock[item] -= loaded
      expect(seller.onHand(item)).toBeCloseTo(15)
    }
    return 0
  }, book)
  expect(loaded).toBe(50)
  expect(w.unposted?.map(d => d.quantity)).toEqual([15, 20, 15])
  expect(source.plant!.stock[item]).toBeCloseTo(0)
  expect(local.plant!.stock[item] + foreign.plant!.stock[item] + loaded).toBeCloseTo(100)
})

it('keeps the landed minimum and the runner-up when a higher ask wins on quality', () => {
  const { w, source, local, foreign } = setup()
  const a = source.plant!, b = local.plant!
  a.stock[item] = a.target[item] = 45
  b.stock[item] = b.target[item] = 35
  b.used[item] = b.inputs[item] = 0
  b.price[item] = 64
  b.quality = products.map(() => 1)
  b.quality[item] = 2.25
  const gross = 1 + tariff(w, local.ownerId, foreign.ownerId, item)
  const floor = b.price[item] + localFreight(local, foreign, item, b.price[item])
  const best = ((floor + foreign.plant!.price[item] / gross) / 2) * gross / 1.5
  let ceiling = Infinity
  groundMarket(w, [], new Map(), new Map(), new Map(), (to, i, _, limit) => {
    if (to === foreign && i === item) ceiling = limit
    return 0
  })
  expect(ceiling).toBeCloseTo(best)
  expect(w.unposted?.map(d => d.from)).toEqual([local.id, source.id])
  expect(w.ground!.flows[foreign.id].alternate[item]).toBeCloseTo(35)
  expect(foreign.plant!.stock[item]).toBeCloseTo(70)
})

it('uses the current owners if a flight changes the lot ledger after opening', () => {
  const { w, source, foreign } = setup()
  foreign.blockade = 'closed'
  let updated = false
  groundMarket(w, [], new Map(), new Map(), new Map(), (_, i) => {
    if (i === item && !updated) {
      ownedSteel(source)
      updated = true
    }
    return 0
  })
  expect(updated).toBe(true)
  const suppliers = Object.values(w.agreements!)[0].suppliers!
  expect(suppliers.co0.delivered).toBeCloseTo(24)
  expect(suppliers.co1.delivered).toBeCloseTo(16)
  expect(source.plots!.製鋼所.accounts!.co0.stock).toBeCloseTo(6)
  expect(source.plots!.製鋼所.accounts!.co1.stock).toBeCloseTo(4)
})

it('keeps two offers from a single country in price order without checking import concentration', () => {
  const { w, source, local, foreign } = setup()
  const p = local.plant!
  p.used[item] = p.inputs[item] = 0
  p.stock[item] = p.target[item] = 40
  p.price[item] = 61
  source.plant!.stock[item] = source.plant!.target[item] = 35
  const premium = vi.fn(() => 0.08)
  groundMarket(w, [], new Map(), new Map(), new Map(), undefined, new OrderBook(), undefined, premium)
  expect(premium).not.toHaveBeenCalled()
  expect(w.unposted?.map(d => d.from)).toEqual([source.id, local.id])
  expect(foreign.plant!.stock[item]).toBeCloseTo(70)
  expect(w.ground!.flows[foreign.id].alternate[item]).toBeCloseTo(35)
})
