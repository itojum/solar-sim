import * as depot from './depot'
import { layOutWorld } from './shapes'
import { rations } from './materialId'
import { it, expect, vi } from 'vitest'
import * as resale from './resale'
import { createWorld, resources, relationKey } from './index'
import { commerce, settleContract } from './commerce'
import { PortOrders } from './orderBook'
import { found } from './economy'
import { advanceTravel } from './travel'
import { arrivals, launch, transfer, resupply } from './logistics'
import { products, retention } from './products'
import { tariff } from './tariff'
import { berths, handlingRoom, survey } from './lines'

// 軌道計算の丸め差が燃料費にも伝わる。整数や識別子は厳密に比較する。
function reference(value: unknown): unknown {
  if (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    !Number.isInteger(value)
  )
    return expect.closeTo(value, 10)
  if (Array.isArray(value)) return value.map(reference)
  if (ArrayBuffer.isView(value)) return value
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [key, reference(v)]),
    )
  return value
}

function setup(remote = false) {
  const w = createWorld(2026)
  const a = w.bases.b0,
    b = remote
      ? found(w, w.factions.f1, 'colony', 'moon', '月面都市', 20000)
      : w.bases.b1
  for (const port of Object.values(w.bases))
    if (port !== a && port !== b) port.blockade = 'f0'
  w.relations[relationKey(a.ownerId, b.ownerId)] = 90
  const line = (v: number) => Array<number>(products.length).fill(v)
  for (const port of [a, b]) {
    port.merchants = 1e12
    port.plant = {
      price: products.map((p) => p.price),
      target: line(1000),
      stock: line(640),
      made: line(0),
      used: line(0),
      inputs: line(0),
      welfare: 1,
    }
    for (let i = 0; i < 5; i++) {
      const r = resources[i]
      port.plant.target[i] = port.reserves[r]
      port.plant.stock[i] = port.stock[r] = port.reserves[r] * 0.68
    }
  }
  const p = a.plant!,
    q = b.plant!
  function order(i: number) {
    p.stock[i] = p.target[i] * 1.05
    q.stock[i] = 0
    p.price[i] = products[i].price * 0.65
    q.price[i] = products[i].price * 2.5
    if (i < 5) {
      a.stock[resources[i]] = p.stock[i] = p.target[i]
      b.stock[resources[i]] = 0
    }
  }
  return { w, a, b, p, q, order }
}

it.each([
  { age: 59, rival: 21, viable: true, expected: 21 },
  { age: 60, rival: 21, viable: true, expected: 34 },
  { age: 60, rival: rations, viable: true, expected: rations },
  { age: 60, rival: 21, viable: false, expected: 21 },
])('shares the last slot with a delayed dock ($age, $rival, $viable)', ({
  age, rival, viable, expected,
}) => {
  const { w, a, b, p, q, order } = setup(true)
  b.facilities[5] = { type: '造船所', level: 10 }
  b.industry = 1000
  b.handling = { day: w.day, count: berths(b) - 1 }
  order(rival)
  q.price[rival] = 500
  order(34)
  q.dockWait = { 34: w.day - age }
  if (!viable) {
    // Clear the initial ask after duty and quality, but not the flight cost.
    p.quality = products.map(() => 1)
    p.quality[34] = 0.99
    q.price[34] = ((p.price[34] + 0.001) * (1 + tariff(w, a.ownerId, b.ownerId, 34))) / 0.99
  }
  const hold = vi.spyOn(depot, 'hold')
  try {
    commerce(w)
    if (!viable)
      expect(hold).toHaveBeenCalledWith(a, w.day, '運賃込みで採算割れ')
  } finally {
    hold.mockRestore()
  }
  expect(handlingRoom(w, b)).toBe(0)
  const ships = Object.values(w.ships).filter((s) => s.targetId === b.id)
  expect(ships.map((s) => s.contract?.item)).toEqual([expected])
})

it('loads a rejected priority lot on the regular departure using the last slot', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, b, q, order } = setup(true)
  b.facilities[5] = { type: '造船所', level: 1 }
  b.industry = 1000
  b.handling = { day: w.day, count: berths(b) - 1 }
  order(21)
  q.price[21] = 500
  q.target[21] = 60
  order(34)
  q.target[34] = 0.1
  q.dockWait = { 34: w.day - 60 }
  const copy = structuredClone(w)
  commerce(w)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  commerce(copy)
  expect(e.world!.counts[230]).toBeGreaterThan(0)
  expect(e.world!.counts[231]).toBeGreaterThan(1)
  expect(copy.ships).toEqual(reference(w.ships))
  expect(copy.agreements).toEqual(reference(w.agreements))
  const ships = Object.values(w.ships)
  expect(ships.map((s) => s.contract?.item)).toEqual([21])
  expect(ships[0].parcels?.map((p) => p.contract.item)).toEqual([34])
  expect(handlingRoom(w, b)).toBe(0)
})

it('gives at most one contested slot to the same dock', () => {
  const { w, b, q, order } = setup(true)
  b.facilities[5] = { type: '造船所', level: 10 }
  b.industry = 1000
  b.handling = { day: w.day, count: berths(b) - 2 }
  for (const i of [21, 22, 34, 36]) order(i)
  q.price[21] = q.price[22] = 500
  q.dockWait = { 34: w.day - 60, 36: w.day - 60 }
  commerce(w)
  const items = Object.values(w.ships).flatMap((s) => [
    s.contract?.item,
    ...(s.parcels ?? []).map((parcel) => parcel.contract.item),
  ])
  // One ordinary order keeps its slot. Both remaining orders share holds.
  expect(handlingRoom(w, b)).toBe(0)
  expect(items.filter((i) => i === 21 || i === 22).sort()).toEqual([21, 22])
  expect(items.filter((i) => i === 34 || i === 36).sort()).toEqual([34, 36])
  expect(Object.values(w.ships).some((s) =>
    s.parcels?.some((p) => [34, 36].includes(p.contract.item)),
  )).toBe(true)
})

it('clears basic and processed goods on Earth without double-counting inventory', () => {
  const { w, a, b, p, q, order } = setup()
  order(0)
  order(2)
  order(21)
  const total = [...p.stock]
  commerce(w)
  for (const i of [0, 2, 21]) {
    expect(q.stock[i]).toBeGreaterThan(0)
    expect(p.stock[i] + q.stock[i]).toBeCloseTo(total[i])
    const deal = w.unposted!.find((d) => d.item === i)!
    expect(deal.profit).toBeGreaterThan(0)
    expect(deal.value * (1 + tariff(w, a.ownerId, b.ownerId, i))).toBeLessThan(
      q.price[i] * deal.quantity,
    )
  }
  expect(b.stock.water).toBe(q.stock[0])
  expect(a.stock.energy).toBe(p.stock[2])
  expect(Object.keys(w.ships)).toHaveLength(0)
})

it('keeps ground sales open when both ports have exhausted handling slots', () => {
  const { w, a, b, q, order } = setup()
  for (const port of [a, b]) port.handling = { day: w.day, count: berths(port) }
  order(21)
  commerce(w)
  expect(q.stock[21]).toBeGreaterThan(0)
  expect(handlingRoom(w, a)).toBe(0)
  expect(handlingRoom(w, b)).toBe(0)
})

it('checks a lone supplier on a real flight without estimating its ranking', () => {
  const { w, b, order } = setup(true)
  order(21)
  const estimate = vi.spyOn(resale, 'shippingEstimate')
  try {
    commerce(w)
    expect(estimate).not.toHaveBeenCalled()
    const ship = Object.values(w.ships).find((s) => s.targetId === b.id)
    expect(ship?.contract?.item).toBe(21)
    expect(ship?.freighter?.hullId).toBeTruthy()
  } finally {
    estimate.mockRestore()
  }
})

it('rechecks the last handling slot between dispatches and resets it next month', () => {
  const { w, a, b, order } = setup(true)
  order(21)
  order(28)
  a.handling = { day: w.day, count: berths(a) - 1 }
  commerce(w)
  expect(handlingRoom(w, a)).toBe(0)
  expect(b.handling?.count).toBe(1)
  w.day += 30
  expect(handlingRoom(w, a)).toBe(berths(a))
  commerce(w)
  expect(a.handling).toEqual({ day: w.day, count: 2 })
  expect(b.handling).toEqual(a.handling)
})

it('checks a distant route again in the next survey period', () => {
  const { w, a, b, p, q, order } = setup(true)
  b.bodyId = 'mars'
  const f = w.factions[a.ownerId]
  f.tech.propulsion = f.tech.navigation = 5
  for (const hull of a.parked!) hull.engine = 5
  for (const item of [21, 28]) {
    p.target[item] = q.target[item] = 4000
    order(item)
  }
  // The survey phase depends on the colony ID, which follows all opening cities.
  if (survey(w, a, b)) w.day += 30
  expect(survey(w, a, b)).toBe(false)
  for (let month = 0; month < 8 && !survey(w, a, b); month++) {
    commerce(w)
    expect(Object.keys(w.ships)).toHaveLength(0)
    w.day += 30
  }
  commerce(w)
  expect(Object.keys(w.ships)).toHaveLength(1)
})

it('counts a ship just dispatched this month before ordering another hull', () => {
  const { w, a, p, q, order } = setup(true)
  a.parked!.length = 1
  for (const item of [21, 28]) {
    p.target[item] = q.target[item] = 10000
    order(item)
  }
  commerce(w)
  const [ship] = Object.values(w.ships)
  expect(ship.returnRoute!.arrive).toBeLessThanOrEqual(w.day + 30)
  expect(a.hails?.count).toBe(1)
  expect(a.dispatchHold?.reason).toBe('配備船の到着待ち')
  expect(a.shipOrders).toBeUndefined()
})

it('respects embargoes, blocked ports and unprofitable prices', () => {
  const { w, a, b, p, q, order } = setup()
  order(21)
  w.relations[relationKey(a.ownerId, b.ownerId)] = -1
  commerce(w)
  expect(q.stock[21]).toBe(0)
  w.relations[relationKey(a.ownerId, b.ownerId)] = 90
  b.blockade = 'f2'
  commerce(w)
  expect(q.stock[21]).toBe(0)
  delete b.blockade
  q.price[21] = p.price[21] * 0.99
  commerce(w)
  expect(q.stock[21]).toBe(0)
})

it('serves domestic shortages while preserving the strategic reserve', () => {
  const { w, a, b, p, q, order } = setup()
  b.ownerId = a.ownerId
  order(37)
  commerce(w)
  expect(q.stock[37]).toBeGreaterThan(0)
  expect(p.stock[37]).toBeGreaterThanOrEqual(0.95 * p.target[37])
  expect(w.deals?.length ?? 0).toBe(0)
})

it('dispatches products on a real Earth-to-Moon flight and only books the amount received', () => {
  const { w, a, b, p, q, order } = setup(true)
  order(21)
  const metal = a.stock.metal
  const initial = p.stock[21]
  commerce(w)
  const ship = Object.values(w.ships)[0]
  const c = ship.contract!
  expect(c.item).toBe(21)
  expect(p.stock[21] + c.quantity).toBeCloseTo(initial)
  expect(a.stock.metal).toBeLessThan(metal)
  expect(q.stock[21]).toBe(0)
  expect(ship.route!.to).toBe(b.bodyId)
  w.day = ship.route!.arrive
  arrivals(w)
  expect(q.stock[21]).toBeCloseTo(
    c.quantity * retention(c.item, ship.route!.arrive - ship.route!.depart),
  )
  expect(w.unposted!.at(-1)!.profit).toBeGreaterThan(0)
  expect(w.unposted!.at(-1)!.freight).toBeCloseTo(c.cost - c.procurement!)
  expect(q.stockFreight![21] * q.stock[21]).toBeCloseTo(c.cost - c.procurement!)
})

it.each(['loss', 'embargo'])(
  'books a single expense and no sale on %s',
  (reason) => {
    const { w, a, b, q, order } = setup(true)
    order(21)
    commerce(w)
    const ship = Object.values(w.ships)[0]
    const c = ship.contract!
    if (reason === 'embargo')
      w.relations[relationKey(a.ownerId, b.ownerId)] = -5
    settleContract(w, ship, reason === 'embargo')
    settleContract(w, ship, true)
    expect(q.stock[21]).toBe(0)
    expect(w.unposted).toHaveLength(1)
    expect(w.unposted![0].profit).toBeCloseTo(-c.cost)
  },
)

it('does not ship grid electricity even when shipping urgent food relief', () => {
  const { w, a, b, order } = setup(true)
  order(2)
  order(3)
  b.plant!.stock[rations] = 0
  a.balance.food = a.balance.energy = 10000
  resupply(w, b)
  const ship = Object.values(w.ships)[0]
  expect(ship.cargo.energy).toBe(0)
  expect(ship.cargo.food).toBeGreaterThan(0)
})

it('charges duty to the buyer while blocking sanctioned product lines', () => {
  const { w, a, b, order, q } = setup()
  order(21)
  order(28)
  w.relations[relationKey(a.ownerId, b.ownerId)] = -25
  commerce(w)
  expect(q.stock[21]).toEqual(0)
  expect(q.stock[28]).toBeGreaterThan(0)
  const sale = w.unposted!.find((d) => d.item === 28)!
  expect(sale.tariff).toBeCloseTo(0.65 * sale.value)
  expect(sale.profit).toBeGreaterThan(0)
  expect(sale.value + sale.tariff).toBeLessThan(q.price[28] * sale.quantity)
})

function replacement(remote = false) {
  const ctx = setup(remote)
  const { w, b, p, q, order } = ctx
  const i = remote ? 21 : 15
  order(i)
  q.stock[i] = 1000
  q.used[i] = q.made[i] = 100
  q.productionCost = Array(products.length).fill(100)
  if (!remote) p.price[i] = 2
  const buyer = w.factions[b.ownerId]
  // The opening policy has already been selected, independent of later value changes.
  buyer.policy = '自由貿易'
  function protect() {
    buyer.safeguards = {
      [i]: {
        started: w.day,
        until: w.day + 30,
        reapplyAfter: w.day + 90,
        rate: 0.12,
        baseline: 1,
        recent: 10,
        outputBefore: 10,
        outputNow: 1,
      },
    }
  }
  return { ...ctx, protect }
}

it.each([false, true])(
  'chooses the cheapest delivered steel with emergency duty %s',
  (active) => {
    const { w, b, p, q, protect } = replacement()
    const rival = w.bases.b2
    delete rival.blockade
    rival.ownerId = b.ownerId
    rival.plant = structuredClone(p)
    rival.plant.price[15] = 2.2
    if (active) protect()
    commerce(w)
    expect(q.stock[15]).toBeCloseTo(1100)
    expect(p.stock[15]).toBeCloseTo(active ? 1050 : 950)
    expect(rival.plant.stock[15]).toBeCloseTo(active ? 950 : 1050)
  },
)

it('resumes substitution when the extra duty expires', () => {
  const { w, q, protect } = replacement()
  q.productionCost![15] = 2.2
  protect()
  commerce(w)
  expect(q.stock[15]).toBe(1000)
  w.day += 30
  commerce(w)
  expect(q.stock[15]).toBeCloseTo(1100)
})

it.each([false, true])(
  'rechecks optional imports on arrival with emergency duty %s',
  (active) => {
    const { w, a, b, q, protect } = replacement(true)
    commerce(w)
    const ship = Object.values(w.ships)[0]
    const c = ship.contract!
    expect(c.item).toBe(21)
    expect(c.quantity).toBeGreaterThan(10)
    w.day = ship.route!.arrive
    q.stock[21] = 990
    q.productionCost![21] =
      c.unitPrice * (1 + tariff(w, a.ownerId, b.ownerId, 21)) * 1.01
    if (active) protect()
    settleContract(w, ship, true)
    if (active) expect(q.stock[21]).toBeCloseTo(1000)
    else expect(q.stock[21]).toBeGreaterThan(1000)
  },
)

it('rebuilds offers when an unsupplied good becomes available off rotation', () => {
  const { w, p, q, order } = setup()
  order(21)
  p.stock[21] = 0
  commerce(w, 6)
  expect(q.stock[21]).toBe(0)
  order(21)
  commerce(w, 6)
  expect(q.stock[21]).toBeGreaterThan(0)
})

it('funds a higher landed bid only for persistent dock shortages', () => {
  const { w, a, b, p, q, order } = setup(true)
  b.facilities[5] = { type: '造船所', level: 10 }
  b.industry = 1000
  order(34)
  p.price[34] = 105
  q.price[34] = 100
  const start = w.day
  commerce(w)
  expect(q.dockWait?.[34]).toBe(start)
  expect(Object.keys(w.ships)).toHaveLength(0)
  w.day += 300
  const restored = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(restored)
  const market = restored.bases[b.id].plant!
  expect(market.dockWait?.[34]).toBe(start)
  const broke = JSON.parse(JSON.stringify(restored)) as typeof w
  broke.bases[b.id].merchants = -1e12
  commerce(broke)
  expect(Object.keys(broke.ships)).toHaveLength(0)
  market.quality = products.map(() => 2)
  commerce(restored)
  expect(Object.keys(restored.ships)).toHaveLength(0)
  commerce(w)
  const ship = Object.values(w.ships).find((s) => s.targetId === b.id)!
  const contract = ship?.contract
  expect(contract?.dockBid).toBeGreaterThan(105)
  expect(contract!.dockBid).toBeLessThanOrEqual(200)
  expect(q.price[34]).toBe(100)
  const landed = contract!.unitPrice * (1 + tariff(w, a.ownerId, b.ownerId, 34))
  const saved = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(saved)
  expect(saved.ships[ship.id].contract?.dockBid).toBe(contract!.dockBid)
  saved.bases[b.id].plant!.target[34] = contract!.quantity
  commerce(saved)
  expect(saved.bases[b.id].plant!.dockWait?.[34]).toBeUndefined()
  expect(landed).toBeGreaterThan(100)
  expect(landed).toBeLessThanOrEqual(contract!.dockBid!)
  w.day = ship.route!.arrive
  settleContract(w, ship, true)
  const sale = w.unposted!.find((d) => d.item === 34)!
  expect(sale.value / sale.quantity).toBeCloseTo(contract!.unitPrice)
  q.stock[34] = q.target[34] * 2
  commerce(w)
  expect(q.dockWait?.[34]).toBeUndefined()
})

it('places one electronics pilot with separate suppliers for copper and resin', () => {
  const { w, a, b, p, q, order } = setup(true)
  const rival = w.bases.b2
  delete rival.blockade
  rival.merchants = 1e12
  w.relations[relationKey(rival.ownerId, b.ownerId)] = 90
  order(9)
  order(18)
  rival.plant = structuredClone(p)
  rival.plant.stock[9] = 640
  p.stock[18] = 640
  b.industry = 1000
  q.price[9] = q.price[18] = 200
  q.pilotOrder = {
    product: 24,
    inputs: [
      [9, 20],
      [18, 10],
    ],
    margin: 100,
  }
  commerce(w)
  const shipments = Object.values(w.ships).filter(
    (s) => s.targetId === b.id && s.contract?.pilot,
  )
  expect(shipments.map((s) => s.originId).sort()).toEqual([a.id, rival.id])
  expect(shipments.map((s) => s.contract!.item).sort((x, y) => x - y)).toEqual([
    9, 18,
  ])
  expect(
    shipments.every(
      (s) =>
        s.contract!.pilot!.product === 24 && s.contract!.pilot!.since === w.day,
    ),
  ).toBe(true)
})

it('batches pilot bids across suppliers and carries the dispatched parcels into the next manifest in Wasm', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, a, b, p, q, order } = setup(true)
  const other = w.bases.b2
  delete other.blockade
  other.merchants = 1e12
  w.relations[relationKey(other.ownerId, b.ownerId)] = 90
  order(9)
  order(18)
  order(34)
  other.plant = structuredClone(p)
  other.plant.stock[9] = 640
  p.stock[18] = 640
  b.facilities[5] = { type: '造船所', level: 10 }
  b.industry = 1000
  q.dockWait = { 34: w.day - 60 }
  q.price[9] = q.price[18] = 200
  q.pilotOrder = {
    product: 24,
    inputs: [
      [9, 20],
      [18, 10],
    ],
    margin: 100,
  }
  const expected = structuredClone(w)
  commerce(expected)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  commerce(w)
  for (const rule of [127, 128, 129, 131]) expect(e.world!.counts[rule]).toBe(1)
  expect(q.pilotOrder.status).toBe('ordered')
  expect(w.ships).toEqual(reference(expected.ships))
  expect(b.plant).toEqual(reference(expected.bases[b.id].plant))
  const manifests = e.world!.counts[126]
  setEngine(undefined)
  expected.day += 30
  commerce(expected)
  setEngine(e)
  w.day += 30
  commerce(w)
  expect(e.world!.counts[126]).toBe(manifests + 1)
  expect(w.ships).toEqual(reference(expected.ships))
  expect(w.agreements).toEqual(reference(expected.agreements))
  expect(a.plant).toEqual(reference(expected.bases[a.id].plant))
  expect(b.plant).toEqual(reference(expected.bases[b.id].plant))
})

it('defers an unprofitable scheduled sailing with the same retry day in Wasm', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { lineKey, recordShipment } = await import('./lines')
  const { w, a, b, p, q } = setup(true)
  q.used[15] = 20
  p.price[15] = 1000
  q.price[15] = 5
  recordShipment(w, a, b, 15, 20, 100)
  const key = lineKey(a, b, 15)
  w.lines![key].next = w.day
  w.lines![key].misses = 2
  const expected = structuredClone(w)
  commerce(expected)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  commerce(w)
  expect(w.lines![key]).toEqual(expected.lines![key])
  expect(w.lines![key].next).toBe(w.day + 90)
  expect(e.world!.counts[197]).toBe(1)
})

it('keeps the direct sailing plan after a rejected stop reuses the Wasm ledger', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const stops = await import('./secondPort')
  const { w, a, p, q, order } = setup(true)
  a.parked!.length = 1
  for (const item of [21, 28]) {
    p.target[item] = q.target[item] = 10000
    order(item)
  }
  const expected = structuredClone(w)
  commerce(expected)
  const e = testEngine()
  const stop = vi.spyOn(stops, 'quoteStop').mockImplementation(() => {
    // The optional stop was priced but declined. Its scratch space
    // no longer contains the direct shipment's quantity and action.
    e.world!.ledger(231, 91, (d) => d.fill(0))
    return undefined
  })
  setEngine(e)
  onTestFinished(() => {
    stop.mockRestore()
    setEngine(undefined)
  })
  commerce(w)
  expect(stop).toHaveBeenCalled()
  expect(a.hails).toEqual(expected.bases[a.id].hails)
  expect(a.dispatchHold).toEqual(expected.bases[a.id].dispatchHold)
  expect(w.ships).toEqual(reference(expected.ships))
})

it('retains all shortlisted goods when the first supplier triggers the risk ledger', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { SpaceBids } = await import('./commerceWasm')
  const { collectSpace } = await import('./shippingMarket')
  const { OrderBook } = await import('./orderBook')
  const { w, a, b, p, q, order } = setup(true)
  const from = { ...a, plant: p }, to = { ...b, plant: q }
  const book = OrderBook.begin(w)
  const offers = products.map((_, i) => {
    if (i !== 21 && i !== 28) return []
    order(i)
    return [{ from, row: book.at(from), ask: 0, surveyed: new Map() }]
  })
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const seen: number[] = []
  const spot = new SpaceBids(w, [from, to], (_, __, item) => {
    seen.push(item)
    e.world!.ledger(239, 121, d => d.fill(0))
    return 0
  })
  collectSpace(w, [from, to], [{ to, row: book.at(to) }], offers,
    0, w.day, new Set(), () => 1000, () => 0, spot)
  expect(seen).toEqual([21, 28])
})

it('carries a bounded product lot on an emigrant ship and settles it once independently of entry', () => {
  const { w, a, b, p, q, order } = setup(true)
  const f = w.factions[a.ownerId]
  order(21)
  q.price[21] = 500
  q.target[21] = 60
  const route = transfer(w, a.bodyId, b.bodyId, f)!
  const ship = launch(w, 'cargo', f, a, route, b.id, { water: 0, metal: 0, energy: 0, food: 0, fuel: 0 })
  ship.travel = 'migration'
  ship.passengers = 200
  ship.berths = 190
  const stock = p.stock[21]
  commerce(w)
  const c = ship.parcels![0].contract
  expect(c.item).toBe(21)
  expect(c.quantity).toBeGreaterThan(0)
  expect(c.quantity * products[21].mass).toBeLessThanOrEqual(8)
  expect(c.quantity * products[21].volume).toBeLessThanOrEqual(12)
  expect(p.stock[21]).toBeCloseTo(stock - c.quantity)
  expect(ship.freighter).toBeUndefined()
  const cancelled = structuredClone(w)
  cancelled.bases[b.id].blockade = 'test'
  advanceTravel(cancelled, [ship.id])
  expect(cancelled.bases[a.id].plant!.stock[21]).toBeCloseTo(stock)
  expect(cancelled.ships[ship.id]).toBeUndefined()
  b.unrest = 90
  w.day = route.arrive
  advanceTravel(w, [ship.id])
  expect(ship.travel).toBe('return')
  expect(ship.parcels).toBeUndefined()
  expect(q.stock[21]).toBeGreaterThan(0)
  const delivered = q.stock[21]
  advanceTravel(w, [ship.id])
  expect(q.stock[21]).toBe(delivered)
})

it('skips only local surface runs on repeated space inquiries', async ({ onTestFinished }) => {
  const { w, a, b, p, order } = setup()
  order(21)
  const { open } = await import('./portQuotes')
  const { newRing } = await import('./frontier')
  const ground = await import('./ground')
  for (const id of ['b2', 'b3', 'b4', 'b5', 'b6', 'b7']) {
    const seller = w.bases[id]
    delete seller.blockade
    seller.ownerId = a.ownerId
    seller.plant = structuredClone(p)
    seller.parked = structuredClone(a.parked)
  }
  w.bases.b3.bodyId = w.bases.b4.bodyId = 'moon'
  w.bases.b7.ring = newRing(1000, a.ownerId, 1)
  const ask = vi.spyOn(PortOrders.prototype, 'ask')
  const market = vi.spyOn(ground, 'groundMarket')
  onTestFinished(() => {
    ask.mockRestore()
    market.mockRestore()
  })
  market.mockImplementation((...args) => {
    const trySpace = args[5]!
    for (const buyer of [b, w.bases.b3, b, w.bases.b3, w.bases.b7]) {
      if (!open(buyer)) throw Error('closed buyer')
      ask.mockClear()
      // A zero price ceiling keeps all offers available for the next inquiry.
      expect(trySpace(buyer, 21, 1, 0)).toBe(0)
      const ids = ask.mock.contexts.map((row) => (row as PortOrders).port.id)
      expect(ids).toEqual(buyer === b ? ['b3', 'b4', 'b7']
        : buyer.ring ? ['b0', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7']
          : ['b0', 'b2', 'b5', 'b6', 'b7'])
    }
    return new Map()
  })
  commerce(w)
  expect(market).toHaveBeenCalledOnce()
})
