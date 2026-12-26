import { rations } from './materialId'
import { it, expect, vi } from 'vitest'
import * as haul from './haul'
import { updateMarkets } from './market'
import { renewResource } from './trade'
import { empty } from './core'
import { createWorld, resources, relationKey } from './index'
import { commerce, settleContract } from './commerce'
import { found } from './economy'
import { arrivals, resupply } from './logistics'
import { products, retention } from './products'
import { tariff } from './tariff'
import { berths, handlingRoom, lineKey, recordShipment, survey } from './lines'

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
  w.day += 30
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
  expect(sale.tariff).toBeCloseTo(0.05 * sale.value)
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
  buyer.values.trade = 90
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

it('screens pending water only if even the latest arrival has no room', ({
  onTestFinished,
}) => {
  const { w, a, b, order } = setup(true)
  order(0)
  a.balance.water = 100
  b.balance.water = -1
  b.maintenance = empty()
  b.reserves.water = 100
  updateMarkets(w)
  w.markets!.earth.prices.water = 1
  w.markets!.moon.prices.water = 20
  recordShipment(w, a, b, 0, 20, 1)
  const line = w.lines![lineKey(a, b, 0)]
  w.ships.pending = {
    id: 'pending',
    name: '輸送中',
    ownerId: a.ownerId,
    bodyId: a.bodyId,
    targetId: b.id,
    kind: 'cargo',
    cargo: { ...empty(), water: 220 },
    dvLeft: 0,
    strength: 0,
    passengers: 0,
  }
  const route = vi.spyOn(haul, 'cargoRoute').mockReturnValue(null)
  onTestFinished(() => {
    route.mockRestore()
  })
  expect(renewResource(w, line)).toBe(false)
  expect(route).not.toHaveBeenCalled()
  // A full warehouse today can still take delivery after local consumption.
  w.ships.pending.cargo.water = 100
  renewResource(w, line)
  expect(route).toHaveBeenCalledOnce()
})

it('skips a new sailing if local production covers the gap before the first arrival', ({
  onTestFinished,
}) => {
  const { w, q, order } = setup(true)
  order(28)
  q.made[28] = 30000
  const route = vi.spyOn(haul, 'cargoRoute').mockReturnValue(null)
  onTestFinished(() => {
    route.mockRestore()
  })
  commerce(w)
  expect(route).not.toHaveBeenCalled()
  q.made[28] = 0
  commerce(w)
  expect(route).toHaveBeenCalledOnce()
})
