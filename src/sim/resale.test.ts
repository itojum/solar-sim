import { expect, it, vi } from 'vitest'
import * as haul from './haul'
import * as duties from './tariff'
import { coldWorld, relationKey } from './index'
import { tariff } from './tariff'
import { departureMix, traceOrigins } from './origins'
import { products } from './products'
import { commerce, settleContract } from './commerce'
import { invalidateBases } from './baseIndex'
import { arrivals } from './logistics'
import { credit, berths } from './lines'
import { hulls, maxQuantity } from './freighter'
import {
  merchantOffer,
  released,
  planResale,
  shipResale,
  shippingEstimate,
} from './resale'
import type { Ship, World } from './types'
import type { Port } from './portQuotes'

const item = 9
function setup() {
  const w = coldWorld(2026)
  const [a, b, c] = Object.values(w.bases).filter(
    (x, k, all) => all.findIndex((y) => y.ownerId === x.ownerId) === k,
  ) as Port[]
  for (const from of [a, b, c]) {
    for (const to of [a, b, c])
      if (from !== to) w.relations[relationKey(from.ownerId, to.ownerId)] = 90
    const p = from.plant
    for (const line of [
      p.made,
      p.used,
      p.inputs,
      p.target,
      p.stock,
      p.inquiries,
    ])
      line?.fill(0)
    p.price[item] = p.unitCost![item] = from === c ? 1000 : from === b ? 5 : 3
    p.origins = { stock: Array.from(p.stock), mix: products.map(() => ({})) }
    from.merchants = 0
  }
  a.plant.origins!.stock[item] =
    a.plant.stock[item] =
    a.plant.target[item] =
      10000
  a.plant.origins!.mix[item] = { [a.ownerId]: 1 }
  c.plant.target[item] = 10000
  w.unposted = []
  for (const base of Object.values(w.bases))
    if (base !== a && base !== b && base !== c) base.blockade = 'test'
  return { w, a, b, c }
}

it('bids to resell goods with no local use, within available credit and storage, once', () => {
  const { w, a, b, c } = setup()
  const ports = [a, b, c]
  const plan = planResale(w, ports, new Map())
  const offer = plan.get(b)!.get(item)!
  expect(offer.outlet).toBe(c.id)
  expect(offer.quantity).toBeGreaterThan(0)
  expect(offer.quantity).toBeLessThanOrEqual(
    berths(b) * maxQuantity(w.factions[b.ownerId], item, hulls[0]),
  )
  expect(offer.quantity * offer.bid).toBeLessThanOrEqual(credit(w, b))
  expect(planResale(w, [c, b, a], new Map()).get(b)?.get(item)).toEqual(offer)
  expect(b.plant.stock[item]).toBe(0)
  expect(w.unposted).toEqual([])
  const incoming = new Float64Array(products.length)
  incoming[item] = offer.quantity
  expect(
    planResale(w, ports, new Map([[b.id, incoming]]))
      .get(b)
      ?.get(item),
  ).toBeUndefined()
  expect(
    planResale(w, ports, new Map(), new Map([[b.ownerId, credit(w, b)]]))
      .get(b)
      ?.get(item),
  ).toBeUndefined()
  w.relations[relationKey(b.ownerId, c.ownerId)] = -99
  expect(planResale(w, ports, new Map()).get(b)?.get(item)).toBeUndefined()
})

it('skips duty checks when free shipment cannot clear the resale margin', () => {
  const { w, a, b, c } = setup()
  const ports = [a, b, c]
  // The destination bids more than the source asks, but a trader needs
  // the loss allowance and storage as well, even at zero duty.
  c.plant.price[item] = 6
  const lookup = vi.spyOn(duties, 'tariff')
  try {
    expect(planResale(w, ports, new Map()).get(b)?.get(item)).toBeUndefined()
    expect(lookup).not.toHaveBeenCalledWith(w, b.ownerId, c.ownerId, item)
    c.plant.price[item] = 1000
    expect(planResale(w, ports, new Map()).get(b)?.get(item)).toBeDefined()
    expect(lookup).toHaveBeenCalledWith(w, b.ownerId, c.ownerId, item)
  } finally {
    lookup.mockRestore()
  }
})

function dispatch(
  w: World,
  a: Port,
  b: Port,
  quantity: number,
  resale: boolean,
) {
  const origins = departureMix(a, item)
  a.plant.stock[item] -= quantity
  shipResale(w, a, item, quantity)
  const unitPrice = resale ? 10 : 100
  return {
    originId: a.id,
    targetId: b.id,
    ownerId: a.ownerId,
    contract: {
      seller: a.ownerId,
      buyer: b.ownerId,
      item,
      quantity,
      resale,
      origins,
      importCr:
        quantity * unitPrice * (1 + tariff(w, a.ownerId, b.ownerId, item)),
      unitPrice,
      cost: quantity * a.plant.unitCost![item],
    },
  } as Ship
}

it('keeps the maker after re-export, clears each import once and carries unsold risk across reloads', () => {
  const { w, a, b, c } = setup()
  const purchase = dispatch(w, a, b, 10, true)
  expect(merchantOffer(w, b, item)).toBe(0)
  // The supplier has been restocked from a different country in transit.
  a.plant.origins!.mix[item] = { [c.ownerId]: 1 }
  settleContract(w, purchase, true)
  settleContract(w, purchase, true)
  expect(w.unposted).toHaveLength(1)
  expect(merchantOffer(w, b, item)).toBe(0)
  const duty = 100 * tariff(w, a.ownerId, b.ownerId, item)
  expect(w.unposted![0].tariff).toBeCloseTo(duty)
  expect(b.merchants).toBeCloseTo(-100 - duty)
  expect(b.plant.stock[item]).toBe(10)
  traceOrigins(w)
  w.unposted = []
  const copy = JSON.parse(JSON.stringify(w)) as World
  function resell(world: World) {
    const port = world.bases[b.id] as Port
    const customer = world.bases[c.id] as Port
    world.day += 30
    planResale(world, [port, customer], new Map())
    expect(port.merchants).toBeLessThan(-100 - duty)
    expect(merchantOffer(world, port, item)).toBe(10)
    const sale = dispatch(world, port, customer, 7, false)
    expect(merchantOffer(world, port, item)).toBe(3)
    expect(customer.plant.stock[item]).toBe(0)
    settleContract(world, sale, true)
    traceOrigins(world)
    expect(customer.plant.origins!.mix[item]).toEqual({
      [a.ownerId + '>' + b.ownerId]: 1,
    })
    expect(customer.plant.stock[item] + port.plant.stock[item]).toBe(10)
    expect(world.unposted![0].tariff).toBeCloseTo(
      700 * tariff(world, b.ownerId, c.ownerId, item),
    )
    return world.resale
  }
  expect(resell(w)).toEqual(resell(copy))
})

it.each(['loss', 'embargo', 'occupation'])(
  'leaves no speculative holding after %s',
  (reason) => {
    const { w, a, b, c } = setup()
    const purchase = dispatch(w, a, b, 10, true)
    if (reason === 'occupation') b.ownerId = c.ownerId
    if (reason === 'embargo')
      w.relations[relationKey(a.ownerId, b.ownerId)] = -100
    settleContract(w, purchase, reason !== 'loss')
    expect(w.resale?.[b.id]?.[item]).toBeUndefined()
    expect(w.unposted![0]).toMatchObject({ value: 0, tariff: 0, quantity: 0 })
    expect(b.plant.stock[item]).toBe(0)
    expect(b.merchants).toBe(0)
  },
)

it('does not levy import duty on a domestic shipment to the Moon', () => {
  const { w, a, b, c } = setup()
  c.ownerId = b.ownerId
  c.bodyId = 'moon'
  const estimate = shippingEstimate(w, b, c, item, 12)
  expect(estimate).toBeGreaterThan(12)
  settleContract(w, dispatch(w, a, b, 10, true), true)
  traceOrigins(w)
  w.unposted = []
  w.day += 30
  settleContract(w, dispatch(w, b, c, 10, false), true)
  traceOrigins(w)
  expect(w.unposted[0].tariff).toBe(0)
  expect(c.plant.origins!.mix[item]).toEqual({ [a.ownerId]: 1 })
})

it('buys on Earth for resale and waits a period before shipping to a lunar buyer', () => {
  const { w, a, b, c } = setup()
  b.merchants = c.merchants = 1e7
  c.bodyId = 'moon'
  invalidateBases(w)
  a.plant.stock[item] = a.plant.target[item] = 100
  commerce(w)
  expect(
    w.unposted!.find((d) => d.to === b.id && d.item === item)?.resale,
  ).toBe(true)
  expect(a.plant.stock[item]).toBeCloseTo(0)
  expect(b.plant.stock[item]).toBeCloseTo(100)
  expect(released(w, b, item, 100)).toBe(0)
  expect(
    Object.values(w.ships).filter((s) => s.contract?.item === item),
  ).toHaveLength(0)
  traceOrigins(w)
  w.unposted = []
  w.day += 30
  commerce(w)
  const ship = Object.values(w.ships).find((s) => s.contract?.item === item)!
  expect(ship?.originId).toBe(b.id)
  expect(ship.targetId).toBe(c.id)
  expect(c.plant.stock[item]).toBe(0)
  expect(b.plant.stock[item] + ship.contract!.quantity).toBeCloseTo(100)
  expect(ship.contract!.origins).toEqual({ [a.ownerId]: 1 })
  w.day = ship.route!.arrive
  arrivals(w)
  expect(c.plant.stock[item]).toBeGreaterThan(0)
  expect(c.plant.stock[item] + b.plant.stock[item]).toBeCloseTo(100)
})

it('chooses a cheaper direct voyage over ground supply only when a ship can actually deliver', () => {
  const { w, a, b, c } = setup()
  b.merchants = c.merchants = 1e7
  b.bodyId = c.bodyId = 'moon'
  invalidateBases(w)
  b.plant.stock[item] = b.plant.target[item] = 5000
  b.plant.price[item] = b.plant.unitCost![item] = 550
  const copy = structuredClone(w)
  copy.bases[a.id].parked = []
  commerce(copy)
  expect(copy.bases[c.id].plant!.stock[item]).toBeCloseTo(2200)
  commerce(w)
  const ship = Object.values(w.ships).find((s) => s.contract?.item === item)!
  expect(ship?.originId).toBe(a.id)
  expect(ship.targetId).toBe(c.id)
  expect(c.plant.stock[item] + ship.contract!.quantity).toBeCloseTo(2200)
  expect(ship.route!.arrive).toBeLessThanOrEqual(w.day + 30)
  // The ordinary local receipt cannot be exported again in the same auction.
  expect(released(w, c, item, c.plant.stock[item])).toBe(0)
})

it('orders a speculative cargo from another body only once and pays on receipt', () => {
  const { w, a, b, c } = setup()
  b.merchants = c.merchants = 1e7
  b.bodyId = c.bodyId = 'moon'
  invalidateBases(w)
  // Remove direct capacity for the downstream buyer, preserving its demand.
  c.handling = { day: w.day, count: berths(c) }
  commerce(w)
  const ship = Object.values(w.ships).find((s) => s.contract?.resale)!
  expect(ship?.originId).toBe(a.id)
  expect(ship.targetId).toBe(b.id)
  expect(b.plant.stock[item]).toBe(0)
  expect(b.merchants).toBeCloseTo(1e7 - ship.contract!.escrow!)
  expect(w.resale?.[b.id]).toBeUndefined()
  const quantity = ship.contract!.quantity
  const bill = ship.contract!.importCr!
  commerce(w)
  expect(Object.values(w.ships).filter((s) => s.contract?.resale)).toHaveLength(
    1,
  )
  w.day = ship.route!.arrive
  arrivals(w)
  expect(b.plant.stock[item]).toBeCloseTo(quantity)
  expect(b.merchants).toBeCloseTo(1e7 - bill)
})

it('retries a voyage over 30 days for demand left after ground allocation', () => {
  const { w, a, b, c } = setup()
  b.merchants = c.merchants = 1e7
  b.bodyId = c.bodyId = 'moon'
  invalidateBases(w)
  b.plant.stock[item] = b.plant.target[item] = 1000
  b.plant.price[item] = b.plant.unitCost![item] = 550
  const route = haul.cargoRoute
  const lookup = vi
    .spyOn(haul, 'cargoRoute')
    .mockImplementation((world, from, to) => {
      const leg = route(world, from, to)
      return leg ? { ...leg, arrive: world.day + 31 } : leg
    })
  try {
    commerce(w)
    const attempts = lookup.mock.calls.filter(
      ([, from, to]) => from === a && to === c,
    )
    expect(attempts.length).toBe(2)
    const ships = Object.values(w.ships).filter(
      (s) =>
        s.originId === a.id && s.targetId === c.id && s.contract?.item === item,
    )
    expect(ships).toHaveLength(1)
    expect(ships[0].route!.arrive).toBe(w.day + 31)
    expect(c.plant.stock[item]).toBeGreaterThan(0)
  } finally {
    lookup.mockRestore()
  }
})

it('carries stock, charges rent and allocates the remaining shared credit in Wasm', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, a, b, c } = setup()
  w.resale = {
    [b.id]: {
      12: { quantity: 10, unitCost: 4, received: -3, fresh: 0, charged: -2 },
      13: { quantity: 5, unitCost: 6, received: -2, fresh: 0, charged: -1 },
    },
  }
  b.plant.stock[12] = 3
  function run(world: World) {
    const ports = [c, b, a].map((p) => world.bases[p.id] as Port)
    const plan = planResale(world, ports, new Map(), new Map(), new Map([[b.id, 0.1]]))
    return {
      book: world.resale,
      cash: ports[1].merchants,
      fees: ports[1].dividends,
      orders: [...plan].map(([p, items]) => [p.id, [...items]]),
    }
  }
  const expected = run(structuredClone(w))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(run(w)).toEqual(expected)
  expect(expected.orders.length).toBeGreaterThan(0)
  expect(w.resale[b.id][12].quantity).toBe(3)
  expect(w.resale[b.id][13]).toBeUndefined()
  for (const rule of [193, 194, 195, 196]) expect(e.world!.counts[rule]).toBe(1)
})
