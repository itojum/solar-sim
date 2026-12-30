import { empty } from './core'
import { tradeQuote } from './market'
import { berths } from './lines'
import { dockShortage } from './dockParts'
import { checkVoyages } from './voyage'
import { paymentPlan } from './paymentPlan'
import { board } from './carrier'
import { quoteStop } from './secondPort'
import { arrivals } from './logistics'
import { expect, it } from 'vitest'
import { createWorld, relationKey, step } from './index'
import { sails, urgent } from './carrier'
import { commerce, settleContract, settleParcels } from './commerce'
import { found } from './economy'
import { cargoSize, loadRatio, productSize } from './freighter'
import type { Port } from './portQuotes'
import { products, retention } from './products'
import { layOutWorld } from './shapes'

// Two goods for one colony on the Moon, both far too small for a ship.
function market(items: number[], target = 200) {
  const w = createWorld(2026),
    a = w.bases.b0 as Port,
    b = found(w, w.factions.f1, 'colony', 'moon', '月面都市', 50000) as Port
  b.merchants = 1e7
  for (const x of Object.values(w.bases))
    if (x !== a && x !== b) x.blockade = 'f0'
  w.relations[relationKey(a.ownerId, b.ownerId)] = 90
  for (const i of items) {
    a.plant.target[i] = 10000
    a.plant.stock[i] = 11000
    a.plant.price[i] = products[i].price * 0.7
    a.plant.unitCost![i] = products[i].price * 0.6
    b.plant.target[i] = target
    b.plant.stock[i] = 0
    b.plant.used[i] = 20
    b.plant.made[i] = 0
    b.plant.price[i] = products[i].price * 3
  }
  return { w, a, b }
}

it('puts the small orders for one base on a single ship and settles each', () => {
  const items = [21, 28]
  const { w, a, b } = market(items)
  const before = items.map((i) => a.plant.stock[i])
  commerce(w)
  const ships = Object.values(w.ships)
  expect(ships).toHaveLength(1)
  const [ship] = ships
  const cargo = [ship.contract!, ...ship.parcels!.map((p) => p.contract)]
  expect(cargo.map((c) => c.item).sort()).toEqual(items)
  expect(loadRatio(ship.freighter!, ship.freighter!)).toBeLessThanOrEqual(1)
  expect(ship.freighter!.mass).toBeCloseTo(
    cargo.reduce((n, c) => n + c.quantity * products[c.item].mass, 0),
  )
  for (const c of cargo) {
    // Nothing is created or lost on the quay, and every order pays its way.
    expect(a.plant.stock[c.item] + c.quantity).toBeCloseTo(
      before[items.indexOf(c.item)],
    )
    expect(c.cost).toBeLessThan(c.unitPrice * c.quantity)
    expect(w.agreements![`${a.id}|${b.id}|${c.item}`].inTransit).toBe(
      c.quantity,
    )
  }
  w.day = ship.route!.arrive
  const days = ship.route!.arrive - ship.route!.depart
  settleParcels(w, ship, true)
  settleContract(w, ship, true)
  expect(ship.parcels).toBeUndefined()
  for (const c of cargo) {
    // No more than the store takes
    const got = Math.min(200, c.quantity * retention(c.item, days))
    expect(b.plant.stock[c.item]).toBeCloseTo(got)
    expect(w.unposted!.filter((d) => d.item === c.item)).toHaveLength(1)
    expect(w.agreements![`${a.id}|${b.id}|${c.item}`].inTransit).toBe(0)
  }
})

it('charges the seller for parcels lost with the ship', () => {
  const { w, b } = market([21, 28])
  commerce(w)
  const [ship] = Object.values(w.ships)
  const cost = ship.parcels!.reduce((n, p) => n + p.contract.cost, 0)
  settleParcels(w, ship, false)
  expect(b.plant.stock[ship.contract!.item === 21 ? 28 : 21]).toBe(0)
  expect(w.unposted!.reduce((n, d) => n + d.profit, 0)).toBeCloseTo(-cost)
})

it('keeps small cargo until the hold fills, the wait ends or the base is in need', () => {
  const { w } = market([])
  const key = 'b0|b9'
  expect(sails(w, key, 0.2, 400, false)).toBe(false)
  w.day += 100
  expect(sails(w, key, 0.2, 400, false)).toBe(false)
  expect(sails(structuredClone(w), key, 1, 400, false)).toBe(true)
  expect(sails(structuredClone(w), key, 0.01, 400, true)).toBe(true)
  w.day += 80
  expect(sails(w, key, 0.2, 400, false)).toBe(true)
  // The next cargo waits anew. A crossing to the Moon never waits.
  expect(sails(w, key, 0.2, 400, false)).toBe(false)
  expect(sails(w, 'b0|b8', 0.2, 3, false)).toBe(true)
})

it('takes a base for urgent by what it uses, not by what it would like to have', () => {
  const { b } = market([21, 28])
  const p = b.plant
  p.forecast = Array(products.length).fill(0)
  p.used[21] = p.used[28] = 0
  p.forecast[21] = p.forecast[28] = 10
  expect(urgent(b, 21, 0)).toBe(false)
  expect(urgent(b, 28, 0)).toBe(false)
  b.criticalMonths = 1
  expect(urgent(b, 28, 0)).toBe(true)
  expect(urgent(b, 28, 10)).toBe(false)
  expect(urgent(b, 21, 0)).toBe(true)
  b.criticalMonths = 0
  p.used[21] = 4
  p.stock[21] = 3
  expect(urgent(b, 21, 0)).toBe(true)
  p.stock[21] = 5
  expect(urgent(b, 21, 0)).toBe(false)
})

it('continues identically from a save with parcels and waiting cargo', () => {
  const { w } = market([21, 28, 29])
  commerce(w)
  w.quays = { 'b0|b1': w.day }
  expect(Object.values(w.ships)[0].parcels?.length).toBeGreaterThan(0)
  const copy = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(copy)
  for (let i = 0; i < 90; i++) {
    step(w)
    step(copy)
  }
  expect(JSON.stringify(copy)).toBe(JSON.stringify(w))
})

function twoPorts() {
  const { w, a, b } = market([21], 100)
  // A separate shipment of food would obscure the two stops for item 21.
  b.plant.stock[31] = b.plant.target[31]
  const c = found(
    w,
    w.factions.f2,
    'colony',
    'moon',
    '月面第2都市',
    50000,
  ) as Port
  w.relations[relationKey(a.ownerId, c.ownerId)] = 90
  c.merchants = 1e7
  c.plant = structuredClone(b.plant)
  const stock = a.plant.stock[21]
  commerce(w)
  const ships = Object.values(w.ships)
  expect(ships).toHaveLength(1)
  const ship = ships[0]
  const next = ship.parcels?.find((p) => p.stop)
  expect(next?.stop).toBeDefined()
  expect(ship.contract!.quantity + next!.contract.quantity).toBeCloseTo(
    stock - a.plant.stock[21],
  )
  return {
    w,
    ship,
    first: w.bases[ship.targetId!] as Port,
    second: w.bases[next!.stop!.targetId] as Port,
  }
}
it('delivers one order at each port and retains the original seller across a save', () => {
  const { w, ship, first, second } = twoPorts()
  w.day = ship.route!.arrive
  arrivals(w)
  expect(first.plant.stock[21]).toBeGreaterThan(0)
  expect(second.plant.stock[21]).toBe(0)
  const saved: typeof w = JSON.parse(JSON.stringify(w))
  layOutWorld(saved)
  const onward = saved.ships[ship.id]
  expect(onward.targetId).toBe(second.id)
  expect(onward.originId).toBe('b0')
  saved.day = onward.route!.arrive
  arrivals(saved)
  expect(saved.bases[second.id].plant!.stock[21]).toBeGreaterThan(0)
  expect(saved.bases[first.id].plant!.stock[21]).toBe(first.plant.stock[21])
  expect(saved.ships[ship.id].targetId).toBe('b0')
})

it('keeps each receivable open until its port, and loses only undelivered cargo', () => {
  const { w, ship, first, second } = twoPorts()
  const stop = ship.parcels![0].stop!
  const origin = w.bases.b0
  const row = () => paymentPlan(w).get(origin)?.get(21)
  const key = (port: Port) => w.agreements!['b0|' + port.id + '|21'].inTransit
  const pending = ship.parcels![0].contract
  const outstanding = Math.max(0, pending.goodsCr! - (pending.prepaid ?? 0))
  expect(row()!.days).toBe(ship.route!.arrive - w.day)
  expect(key(second)).toBeGreaterThan(0)
  w.day = ship.route!.arrive
  arrivals(w)
  expect(key(first)).toBe(0)
  expect(key(second)).toBeGreaterThan(0)
  expect(row()!.days).toBe(stop.route.arrive - w.day)
  expect(row()!.afloat).toBeCloseTo(outstanding)
  const delivered = first.plant.stock[21]
  const r = ship.route!
  ship.checkedLeg = r.from + '/' + r.to + '/' + r.depart
  ship.failureDay = w.day = r.depart + 1
  checkVoyages(w)
  expect(w.ships[ship.id]).toBeUndefined()
  expect(key(second)).toBe(0)
  expect(first.plant.stock[21]).toBe(delivered)
  expect(second.plant.stock[21]).toBe(0)
})

it('does not add a third port or search beyond the last three bookings', () => {
  const { w, ship, second } = twoPorts()
  const route = ship.route!
  const home = w.bases.b0
  expect(quoteStop(w, ship, home, second, route, 21, 1)).toBeUndefined()
  const loading = new Map()
  for (let i = 0; i < 5; i++)
    board(loading, { ...ship, id: String(i), parcels: undefined })
  expect(loading.get(home.id).map((s: typeof ship) => s.id)).toEqual([
    '2',
    '3',
    '4',
  ])
  const single = { ...ship, parcels: undefined }
  expect(
    quoteStop(w, single, home, { ...second, bodyId: 'mars' }, route, 21, 1),
  ).toBeUndefined()
  expect(quoteStop(w, single, home, second, route, 21, 1e9)).toBeUndefined()
  expect(
    quoteStop(
      w,
      single,
      home,
      second,
      { ...route, arrive: route.arrive - 31 },
      21,
      1,
    ),
  ).toBeUndefined()
})

it('refunds both buyers if the ship is lost before the first port', () => {
  const { w, ship, first, second } = twoPorts()
  const r = ship.route!
  ship.checkedLeg = r.from + '/' + r.to + '/' + r.depart
  ship.failureDay = w.day = r.depart + 1
  const before = [first, second].map((b) => b.merchants ?? 0)
  const prepaid = [ship.contract!, ship.parcels![0].contract].map(
    (c) => (c.prepaid ?? 0) + (c.escrow ?? 0),
  )
  expect(prepaid[1]).toBeGreaterThan(0)
  checkVoyages(w)
  expect(w.ships[ship.id]).toBeUndefined()
  for (const [i, b] of [first, second].entries()) {
    expect(b.plant.stock[21]).toBe(0)
    expect(w.agreements!['b0|' + b.id + '|21'].inTransit).toBe(0)
    expect(b.merchants).toBeCloseTo(before[i] + prepaid[i])
  }
})

it('adds scarce dock parts to a loading ship once both ports are full', () => {
  const { w, a, b } = market([21], 30)
  commerce(w)
  expect(Object.keys(w.ships)).toHaveLength(1)
  const ship = Object.values(w.ships)[0]
  const h = ship.freighter!
  const initialMass = h.mass
  b.facilities[5] = { type: '造船所', level: 1 }
  for (const port of [a, b]) port.handling = { day: w.day, count: berths(port) }
  for (const i of [34, 36, 28]) {
    a.plant.stock[i] = 11000
    a.plant.target[i] = 10000
    a.plant.price[i] = a.plant.unitCost![i] = 10
    b.plant.target[i] = 200
    b.plant.stock[i] = 0
    b.plant.price[i] = 200
  }
  const damaged = structuredClone(w)
  damaged.bases[b.id].damage = 0.7
  commerce(damaged)
  expect(damaged.ships[ship.id].parcels?.length ?? 0).toBe(0)
  const full = structuredClone(w)
  const packed = full.ships[ship.id].freighter!
  packed.mass = packed.maxMass
  commerce(full)
  expect(Object.keys(full.ships)).toHaveLength(1)
  expect(full.ships[ship.id].parcels?.length ?? 0).toBe(0)
  commerce(w)
  expect(Object.keys(w.ships)).toHaveLength(1)
  expect(ship.parcels?.map((p) => p.contract.item)).toEqual([34, 36, 28])
  expect(h.mass).toBeGreaterThan(initialMass)
  expect(loadRatio(h, h)).toBeLessThanOrEqual(1)
  for (const { contract: c } of ship.parcels!) {
    if (c.item === 28) expect(c.quantity).toBeCloseTo(44)
    else expect(c.quantity).toBeLessThanOrEqual(dockShortage(b, c.item))
    expect(loadRatio(productSize(c.item, c.quantity), h)).toBeLessThanOrEqual(
      0.1000001,
    )
    expect(c.cost).toBeLessThan(c.unitPrice * c.quantity)
    expect(a.plant.stock[c.item] + c.quantity).toBeCloseTo(11000)
  }
  for (const port of [a, b]) expect(port.handling?.count).toBe(berths(port))
  commerce(w)
  expect(ship.parcels).toHaveLength(3)
})

function dockConvoy() {
  const { w, a, b } = market([21], 30)
  commerce(w)
  const first = Object.values(w.ships)[0]
  const second = structuredClone(first)
  second.id = 'fuel-ship'
  delete second.contract
  delete second.agreement
  second.cargo = empty()
  second.cargo.fuel = 4
  second.quote = tradeQuote(w, a, second.route!, 'fuel', 4, empty())
  Object.assign(second.freighter!, cargoSize(second.cargo))
  w.ships[second.id] = second
  b.facilities[5] = { type: '造船所', level: 1 }
  for (const port of [a, b]) port.handling = { day: w.day, count: berths(port) }
  a.plant.stock[34] = 11000
  a.plant.target[34] = 10000
  a.plant.price[34] = a.plant.unitCost![34] = 10
  b.plant.target[34] = 9
  b.plant.stock[34] = 0
  b.plant.used[34] = 2
  b.plant.made[34] = 0
  b.plant.price[34] = 200
  return { w, a, b, first, second }
}

it('splits a dock order across loading ships and settles each loss independently', () => {
  const { w, a, b, first, second } = dockConvoy()
  const h = first.freighter!
  h.maxMass = h.mass + products[34].mass * 0.25
  const main = structuredClone(second.quote)
  commerce(w)
  expect(Object.keys(w.ships)).toHaveLength(2)
  expect(second.quote).toEqual(main)
  expect(second.cargo.fuel).toBe(4)
  const left = first.parcels![0].contract
  const right = second.parcels![0].contract
  expect(left.quantity).toBeCloseTo(0.25)
  expect(right.quantity).toBeGreaterThan(left.quantity)
  const total = left.quantity + right.quantity
  expect(total).toBeCloseTo(9 * 0.22)
  expect(a.plant.stock[34] + total).toBeCloseTo(11000)
  const agreement = w.agreements![a.id + '|' + b.id + '|34']
  expect(agreement.inTransit).toBeCloseTo(total)
  for (const s of [first, second]) {
    expect(loadRatio(s.freighter!, s.freighter!)).toBeLessThanOrEqual(1)
    const c = s.parcels![0].contract
    expect(c.cost).toBeLessThan(c.quantity * c.unitPrice)
  }
  w.day = second.route!.arrive
  settleParcels(w, first, false)
  expect(agreement.inTransit).toBeCloseTo(right.quantity)
  expect(b.plant.stock[34]).toBe(0)
  settleParcels(w, second, true)
  expect(agreement.inTransit).toBeCloseTo(0)
  expect(b.plant.stock[34]).toBeCloseTo(right.quantity)
  expect(second.cargo.fuel).toBe(4)
})

it('tries the next loading vessel if the first cannot profitably carry a dock parcel', () => {
  const { w, first, second } = dockConvoy()
  // Long waiting time alone would cost more than the buyer is offering.
  first.route!.arrive += 365 * 1000
  commerce(w)
  expect(first.parcels).toBeUndefined()
  expect(second.parcels?.[0].contract.item).toBe(34)
  expect(Object.keys(w.ships)).toHaveLength(2)
})

function fullTanker() {
  const { w, a, b, first, second } = dockConvoy()
  delete w.ships[first.id]
  const lead = second.freighter!
  second.cargo.fuel = 600
  second.quote = tradeQuote(w, a, second.route!, 'fuel', 600, empty())
  Object.assign(lead, cargoSize(second.cargo))
  const spare = a.parked![0]
  a.parked!.push({
    ...spare,
    hullId: 'companion',
    className: '小型輸送船',
    maxMass: 64,
    maxVolume: 92,
    hullMass: 4,
  })
  a.stock.fuel = a.reserves.fuel
  b.plant.dockWait = { 34: w.day - 60 }
  b.plant.price[34] = 2000
  return { w, a, b, tanker: second }
}

it('uses a separate hull on the same date without altering the fuel booking', () => {
  const { w, a, b, tanker } = fullTanker()
  const before = structuredClone(tanker)
  const stock = a.stock.fuel
  commerce(w)
  const extra = Object.values(w.ships).find((s) => s.contract?.item === 34)!
  expect(extra?.freighter?.hullId).toBe('companion')
  expect(extra.route).toEqual(tanker.route)
  expect(extra.route).not.toBe(tanker.route)
  expect(extra.contract!.cost).toBeLessThan(
    extra.contract!.unitPrice * extra.contract!.quantity,
  )
  expect(a.stock.fuel).toBeCloseTo(stock - extra.cost!.fuel)
  expect(a.parked).toHaveLength(1)
  expect(tanker).toEqual(before)
  for (const port of [a, b]) expect(port.handling?.count).toBe(berths(port))
  settleContract(w, extra, false)
  expect(tanker).toEqual(before)
  expect(b.plant.stock[34]).toBe(0)
})

it.each(['fuel', 'hull', 'margin', 'age', 'size', 'wear'])(
  'protects the tanker when the companion lacks %s',
  (reason) => {
    const { w, a, b, tanker } = fullTanker()
    if (reason === 'fuel')
      a.stock.fuel = 0.9 * a.reserves.fuel + tanker.cargo.fuel
    if (reason === 'hull') a.parked!.shift()
    const small = a.parked!.find(h => h.hullId === 'companion')!
    if (reason === 'size') small.maxMass = 480
    if (reason === 'wear') small.usage = {
      days: 1000, dv: 120, wear: 1, buildTech: 1, maintenanceCr: 0,
    }
    if (reason === 'margin') b.plant.price[34] = 10.01
    if (reason === 'age') b.plant.dockWait![34] = w.day - 59
    const before = structuredClone(tanker)
    commerce(w)
    expect(Object.values(w.ships)).toEqual([before])
  },
)

function offerCargo(a: Port, b: Port, i: number) {
  a.plant.stock[i] = 11000
  a.plant.target[i] = 10000
  a.plant.price[i] = a.plant.unitCost![i] = 10
  b.plant.target[i] = 100
  b.plant.stock[i] = 0
  b.plant.used[i] = 10
  b.plant.made[i] = 0
  b.plant.price[i] = 2000
}
it.each(
  products
    .map((_, i) => i)
    .filter((i) => i >= 5 && i !== 21 && (i < 34 || i > 36)),
)('shares product %i across two booked ships without moving fuel', (item) => {
  const { w, a, b, first, second } = dockConvoy()
  a.plant.stock[34] = 0
  offerCargo(a, b, item)
  const h = first.freighter!
  h.maxMass = h.mass + products[item].mass
  const before = structuredClone(second.quote)
  commerce(w)
  const shipments = [first, second].map(
    (s) =>
      s.parcels?.find((p) => p.contract.item === item)?.contract.quantity ?? 0,
  )
  expect(shipments[0]).toBeCloseTo(1)
  expect(shipments[1]).toBeGreaterThan(0)
  const total = shipments[0] + shipments[1]
  expect(total).toBeLessThanOrEqual(25.000001)
  expect(a.plant.stock[item] + total).toBeCloseTo(11000)
  expect(second.quote).toEqual(before)
  expect(second.cargo.fuel).toBe(4)
  expect(Object.keys(w.ships)).toHaveLength(2)
})
it('sends medicine on a separate hull with a full non-fuel lead', () => {
  const { w, a, b, tanker } = fullTanker()
  a.plant.stock[34] = 0
  delete tanker.quote
  tanker.cargo.fuel = 0
  tanker.cargo.water = 480
  tanker.quote = tradeQuote(w, a, tanker.route!, 'water', 480, empty())
  offerCargo(a, b, 28)
  const before = structuredClone(tanker)
  commerce(w)
  const extra = Object.values(w.ships).find((s) => s.contract?.item === 28)
  expect(extra?.freighter?.hullId).toBe('companion')
  expect(extra?.route).toEqual(tanker.route)
  expect(tanker).toEqual(before)
  expect(a.parked).toHaveLength(1)
})

it('keeps a partially loaded order open to the second ship even with free berths', () => {
  const { w, a, b, first, second } = dockConvoy()
  a.plant.stock[34] = 0
  offerCargo(a, b, 9)
  for (const port of [a, b]) port.handling = undefined
  const h = first.freighter!
  h.maxMass = h.mass + products[9].mass
  commerce(w)
  const parts = [first, second].map(
    (s) =>
      s.parcels?.find((p) => p.contract.item === 9)?.contract.quantity ?? 0,
  )
  expect(parts[0]).toBeCloseTo(1)
  expect(parts[1]).toBeCloseTo(21)
  expect(a.plant.stock[9]).toBeCloseTo(10978)
})
