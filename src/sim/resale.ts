import { engine } from '../wasm/engine'
import { OrderBook, type PortOrders } from './orderBook'
import { START_DAY } from './core'
import { roughFreight } from './exports'
import { hulls, maxQuantity } from './freighter'
import { berths, credit } from './lines'
import { relativeGrade, localFreight, stock, type Port } from './portQuotes'
import { products, retention } from './products'
import { canExport } from './stability'
import { tariff } from './tariff'
import type { Base, World } from './types'

// A subset of the port's stock, never an additional physical store. Goods
// clear customs on acceptance. The customs-inclusive invoice is their basis.
type Holding = {
  quantity: number
  unitCost: number
  received: number
  fresh: number
  charged: number
}
export type ResaleBook = Record<string, Record<number, Holding>>
export type ResaleBid = { quantity: number; bid: number; outlet: string }

function month(w: World) {
  return Math.floor((w.day - START_DAY) / 30)
}
function storage(i: number) {
  return 0.006 * products[i].volume
}

export function receiveResale(
  w: World,
  to: Base,
  i: number,
  quantity: number,
  total: number,
) {
  // Holdings appear and disappear by port, in a different order per seed.
  const ledger: ResaleBook = (w.resale ??= Object.create(null))
  const stocks = (ledger[to.id] ??= {})
  const now = month(w)
  const lot = (stocks[i] ??= {
    quantity: 0,
    unitCost: 0,
    received: now,
    fresh: 0,
    charged: now,
  })
  if (lot.received !== now) lot.fresh = 0
  lot.received = now
  lot.fresh += quantity
  lot.unitCost =
    (lot.quantity * lot.unitCost + total) / (lot.quantity + quantity)
  lot.quantity += quantity
}

// Only released, physically present units qualify. Domestic consumption may
// have drawn this store down since the last close.
export function merchantOffer(w: World, b: Base, i: number, held?: number) {
  const lot = w.resale?.[b.id]?.[i]
  if (!lot || !b.plant) return 0
  const fresh = lot.received === month(w) ? lot.fresh : 0
  return Math.max(0, Math.min(held ?? stock(b as Port, i), lot.quantity) - fresh)
}

// The unposted journal lives until the next closing. Index its receipts
// incrementally, including ordinary imports: a later shipping auction must
// not route today's purchases straight back to the original market.
type Journal = NonNullable<World['unposted']>
export type Receipts = {
  month: number
  read: number
  orders: Map<string, Float64Array>
}
const byJournal = new WeakMap<Journal, Receipts>()
export function arrivalIndex(w: World) {
  const journal = w.unposted
  const now = month(w)
  let index = journal && byJournal.get(journal)
  if (!index || index.month !== now || index.read > (journal?.length ?? 0)) {
    index = { month: now, read: 0, orders: new Map() }
    if (journal) byJournal.set(journal, index)
  }
  if (!journal) return index
  while (index.read < journal.length) {
    const d = journal[index.read++]
    if (!(d.quantity > 0) || d.day < START_DAY + 30 * now) continue
    let list = index.orders.get(d.to)
    if (!list)
      index.orders.set(d.to, (list = new Float64Array(products.length)))
    list[d.item] += d.quantity
  }
  return index
}

export function newArrivals(w: World, id: string, i: number) {
  return w.unposted?.length ? arrivalIndex(w).orders.get(id)?.[i] ?? 0 : 0
}

// Surface clearing appends one receipt per immediate delivery. The buyer
// already has its row in the journal index, including earlier arrivals.
export function postArrival(w: World, index: Receipts, buyer: PortOrders) {
  const journal = w.unposted!
  if (index.read === 0) byJournal.set(journal, index)
  const d = journal[index.read++]
  if (!(d.quantity > 0)) return
  if (!buyer.arrivals)
    index.orders.set(d.to, (buyer.arrivals = new Float64Array(products.length)))
  buyer.arrivals[d.item] += d.quantity
}

export function released(
  w: World, b: Base, i: number, free: number,
  arrivals?: number, held?: number,
) {
  if (!(free > 0) || !b.plant) return free
  const lot = w.resale?.[b.id]?.[i]
  const fresh = Math.max(
    arrivals ?? newArrivals(w, b.id, i),
    lot && lot.received === month(w) ? lot.fresh : 0,
  )
  return fresh > 0
    ? Math.max(0, Math.min(free, (held ?? stock(b as Port, i)) - fresh))
    : free
}

export function resaleSpace(i: number, quantity: number) {
  return (
    Math.max(
      products[i].mass / hulls[0].maxMass,
      products[i].volume / hulls[0].maxVolume,
    ) * quantity
  )
}

export function shipResale(w: World, b: Base, i: number, quantity: number) {
  const lot = w.resale?.[b.id]?.[i]
  if (!lot) return
  lot.quantity = Math.max(
    lot.received === month(w) ? lot.fresh : 0,
    lot.quantity - quantity,
  )
  if (!(lot.quantity > 0)) delete w.resale![b.id][i]
}

// Keep even a blocked port's unsold inventory and charge its owners rent.
// Sales, losses, and local use cannot leave claims on missing merchandise.
function carry(w: World) {
  const now = month(w)
  for (const id in w.resale) {
    const b = w.bases[id]
    if (!b?.plant || b.status === 'abandoned') {
      delete w.resale[id]
      continue
    }
    const lots = w.resale[id]
    for (const key in lots) {
      const i = Number(key)
      const lot = lots[i]
      lot.quantity = Math.min(lot.quantity, stock(b as Port, i))
      if (!(lot.quantity > 0)) {
        delete lots[i]
        continue
      }
      if (now <= lot.charged) continue
      const rent = (now - lot.charged) * lot.quantity * storage(i)
      b.merchants = (b.merchants ?? 0) - rent
      b.dividends = (b.dividends ?? 0) + rent
      lot.charged = now
    }
    if (!Object.keys(lots).length) delete w.resale[id]
  }
}

// This is a ranking hint, never a reason to reject a voyage. Exact freight,
// fuel, risk and arrival time are still checked on an actual ship.
export function shippingEstimate(
  w: World,
  from: Port,
  to: Port,
  i: number,
  ask: number,
  gross = 1 + tariff(w, from.ownerId, to.ownerId, i),
) {
  const grade = relativeGrade(from, to, i)
  return ((ask + roughFreight(from.bodyId, to.bodyId, i)) * gross) / grade
}

// Forecast the resale of stock, not a through-route. A buyer's present bid
// can disappear entirely before the goods arrive. The second sale must
// clear on its own terms in a later market.
function resaleValue(
  w: World,
  b: Port,
  outlet: Port,
  i: number,
  price: number,
  kept: number,
  rent: number,
) {
  const afterDuty = price / (1 + tariff(w, b.ownerId, outlet.ownerId, i))
  const freight =
    b.bodyId === outlet.bodyId && !b.ring && !outlet.ring
      ? localFreight(b, outlet, i, afterDuty)
      : roughFreight(b.bodyId, outlet.bodyId, i)
  // As for mine inquiries, leave a 25% margin against loss and repricing.
  return (afterDuty * kept) / 1.25 - freight - rent
}

type Desk = {
  port: Port
  row: PortOrders
  capacity: number
  manifest?: Float64Array
}
type Orders = Map<Port, Map<number, ResaleBid>>

export function planResale(
  w: World,
  ports: Port[],
  incoming: Map<string, Float64Array>,
  locked = new Map<string, number>(),
  reserved = new Map<string, number>(),
  book = new OrderBook(),
): Orders {
  if (engine?.world) chargeStorage(w)
  else carry(w)
  const orders: Orders = new Map()
  if (ports.length < 3) return orders
  // Merchants in one country share the existing working-capital limit.
  // Reserve one small hold of storage per operational berth. Both capacity
  // and credit are encumbered while purchases are in transit.
  const desks: Desk[] = []
  let anyRoom = false
  const funds = new Map<string, number>()
  for (const b of ports) {
    // A closed exporter can still bid for imports or set a price floor.
    const desk: Desk = {
      port: b,
      row: book.at(b),
      capacity: 0,
      manifest: incoming.get(b.id),
    }
    desks.push(desk)
    if (engine?.world) continue
    if (!canExport(w, b)) continue
    if (!funds.has(b.ownerId))
      funds.set(b.ownerId, credit(w, b) - (locked.get(b.ownerId) ?? 0))
    let capacity = berths(b) - (reserved.get(b.id) ?? 0)
    const holdings = w.resale?.[b.id]
    for (const key in holdings) {
      const i = Number(key)
      capacity -= resaleSpace(i, holdings[i].quantity)
    }
    funds.set(b.ownerId, funds.get(b.ownerId)! + Math.min(0, b.merchants ?? 0))
    if (capacity > 0) {
      desk.capacity = capacity
      anyRoom = true
    }
  }
  if (engine?.world) return planOffices(w, desks, locked, reserved)
  if (!anyRoom) return orders
  // A single best unmet order per commodity, never all triples of source,
  // trader and outlet. Allocate the prospective volume only once, to the
  // merchant with the highest viable bid. No inventory or money moves yet.
  // Resolve ties in a fixed order. Capacity and credit remain live, but
  // no stock moves here, so each port's shortage/surplus is read once.
  desks.sort((a, b) => (a.port.id < b.port.id ? -1 : 1))
  const candidates: Desk[] = []
  for (let i = 0; i < products.length; i++) {
    if (i === 2) continue // Grid power is not storable cargo.
    let outlet: Port | undefined,
      demand = 0,
      price = 0,
      floor = Infinity
    candidates.length = 0
    for (const desk of desks) {
      const b = desk.port
      const pending = desk.manifest?.[i] ?? 0
      // A zero target cannot generate a replenishment order. A warehouse
      // carrying no stock cannot supply the market.
      const wanted = b.plant.target[i] > 0 ? desk.row.wanted(i, pending) : 0
      // Industrial replacement bids never exceed the posted price.
      // Desks are in ID order already, so a tie keeps the previous outlet.
      if (wanted > 0 && (i < 5 || b.plant.price[i] > price)) {
        const bid = desk.row.bid(i)
        if (bid > price || (bid === price && outlet && b.id < outlet.id)) {
          outlet = b
          demand = wanted
          price = bid
        }
      }
      const candidate = desk.capacity > 0 && !pending && !(wanted > 0)
      // Asking prices include acquisition costs. If the posted price
      // alone cannot improve the floor, only a prospective buyer needs
      // its own surplus evaluated here.
      if (!candidate && i >= 5 && b.plant.price[i] >= floor) continue
      if (stock(b, i) > 0 && desk.row.spare(i) > 0)
        floor = Math.min(floor, desk.row.ask(i))
      else if (candidate) candidates.push(desk)
    }
    if (!outlet || floor >= price) continue
    // Even free delivery and zero duty cannot beat this price. Keep
    // the same order of operations as the final comparison.
    const kept = retention(i, 30)
    const rent = storage(i)
    const maximum = (price * kept) / 1.25 - rent
    if (maximum <= floor) continue
    let best: Desk | undefined,
      ceiling = floor,
      volume = 0
    for (const desk of candidates) {
      const { port: b, capacity } = desk
      if (i < 5 && b.plant.target[i] <= stock(b, i)) continue
      if (merchantOffer(w, b, i) > 0) continue
      const available = funds.get(b.ownerId)!
      if (!(available > 0)) continue
      const ask = desk.row.ask(i)
      if (maximum <= ask) continue
      const bid = resaleValue(w, b, outlet, i, price, kept, rent)
      if (!(bid > ceiling && bid > ask)) continue
      const quantity = Math.min(
        demand,
        available / bid,
        capacity * maxQuantity(w.factions[b.ownerId], i, hulls[0]),
        i < 5 ? Math.max(0, b.plant.target[i] - stock(b, i)) : Infinity,
      )
      if (!(quantity > 0)) continue
      best = desk
      volume = quantity
      ceiling = bid
    }
    if (!best) continue
    const b = best.port
    let entries = orders.get(b)
    if (!entries) orders.set(b, (entries = new Map()))
    entries.set(i, { quantity: volume, bid: ceiling, outlet: outlet.id })
    best.capacity -= resaleSpace(i, volume)
    funds.set(b.ownerId, funds.get(b.ownerId)! - ceiling * volume)
  }
  return orders
}

function chargeStorage(w: World) {
  const rows = [month(w)]
  const desks: { id: string; keys: number[]; k: number }[] = []
  for (const id in w.resale) {
    const b = w.bases[id]
    if (!b?.plant || b.status === 'abandoned') {
      delete w.resale[id]
      continue
    }
    const holdings = w.resale[id],
      keys = Object.keys(holdings).map(Number)
    desks.push({ id, keys, k: rows.length })
    rows.push(keys.length, b.merchants ?? 0, b.dividends ?? 0, 0)
    for (const i of keys) {
      const lot = holdings[i]
      rows.push(
        lot.quantity,
        stock(b as Port, i),
        lot.charged,
        products[i].volume,
      )
    }
  }
  if (!desks.length) return
  const out = engine!.world!.ledger(194, rows.length, (d) => d.set(rows))
  for (const { id, keys, k } of desks) {
    const b = w.bases[id],
      holdings = w.resale![id]
    if (out[k + 3]) {
      b.merchants = out[k + 1]
      b.dividends = out[k + 2]
    }
    let j = k + 4
    for (const i of keys) {
      if (out[j] > 0) {
        holdings[i].quantity = out[j]
        holdings[i].charged = out[j + 2]
      } else delete holdings[i]
      j += 4
    }
    if (!Object.keys(holdings).length) delete w.resale![id]
  }
}
function planOffices(
  w: World,
  desks: Desk[],
  locked: Map<string, number>,
  reserved: Map<string, number>,
) {
  const owners = new Map<string, number>()
  const funds: number[] = [],
    rows: number[] = []
  const offsets = new Map<Desk, number>()
  for (const desk of desks) {
    const b = desk.port
    if (!canExport(w, b)) continue
    if (!owners.has(b.ownerId)) {
      owners.set(b.ownerId, owners.size)
      funds.push(credit(w, b) - (locked.get(b.ownerId) ?? 0))
    }
    offsets.set(desk, rows.length + 5)
    rows.push(
      owners.get(b.ownerId)!,
      b.merchants ?? 0,
      berths(b),
      reserved.get(b.id) ?? 0,
      0,
      0,
    )
    const at = rows.length - 2,
      holdings = w.resale?.[b.id]
    for (const key in holdings) {
      const i = Number(key)
      rows[at]++
      rows.push(resaleSpace(i, 1), holdings[i].quantity)
    }
  }
  const orders: Orders = new Map()
  if (!rows.length) return orders
  const out = engine!.world!.ledger(
    193,
    1 + funds.length + rows.length,
    (d) => {
      d[0] = funds.length
      d.set(funds, 1)
      d.set(rows, 1 + funds.length)
    },
  )
  for (const [desk, k] of offsets) desk.capacity = out[1 + funds.length + k]
  if (!desks.some((d) => d.capacity > 0)) return orders
  for (let j = 0; j < funds.length; j++) funds[j] = out[1 + j]
  desks.sort((a, b) => (a.port.id < b.port.id ? -1 : 1))
  const survey = [desks.length]
  const inspections: { i: number; k: number; candidates: number[] }[] = []
  for (let i = 0; i < products.length; i++) {
    if (i === 2) continue
    const candidates: number[] = []
    inspections.push({ i, k: survey.length, candidates })
    survey.push(retention(i, 30), storage(i), -1, 0, 0, 0)
    for (let j = 0; j < desks.length; j++) {
      const { port: b, row, manifest, capacity } = desks[j]
      const pending = manifest?.[i] ?? 0
      const wanted = b.plant.target[i] > 0 ? row.wanted(i, pending) : 0
      const selling = stock(b, i) > 0 && row.spare(i) > 0
      if (!selling && capacity > 0 && !pending && !(wanted > 0))
        candidates.push(j)
      survey.push(
        wanted,
        wanted > 0 ? row.bid(i) : 0,
        selling ? row.ask(i) : Infinity,
      )
    }
  }
  // Subsequent asks and tariff lookups may use shared working memory.
  const high = engine!
    .world!.ledger(195, survey.length, (d) => d.set(survey))
    .slice()
  const allocation = [funds.length, desks.length, ...funds]
  for (const d of desks)
    allocation.push(owners.get(d.port.ownerId) ?? -1, d.capacity)
  const offers: { i: number; at: number; outlet: string }[] = []
  for (const { i, k, candidates } of inspections) {
    if (high[k + 2] < 0 || !candidates.length) continue
    const outlet = desks[high[k + 2]].port
    const price = high[k + 4],
      at = allocation.length
    offers.push({ i, at, outlet: outlet.id })
    allocation.push(
      0,
      high[k + 3],
      high[k + 5],
      price,
      high[k],
      high[k + 1],
      -1,
      0,
      0,
      resaleSpace(i, 1),
    )
    for (const j of candidates) {
      const { port: b, row } = desks[j]
      if (i < 5 && b.plant.target[i] <= stock(b, i)) continue
      if (merchantOffer(w, b, i) > 0) continue
      const gross = 1 + tariff(w, b.ownerId, outlet.ownerId, i)
      const freight =
        b.bodyId === outlet.bodyId && !b.ring && !outlet.ring
          ? localFreight(b, outlet, i, price / gross)
          : roughFreight(b.bodyId, outlet.bodyId, i)
      allocation[at]++
      allocation.push(
        j,
        row.ask(i),
        gross,
        freight,
        maxQuantity(w.factions[b.ownerId], i, hulls[0]),
        i < 5 ? Math.max(0, b.plant.target[i] - stock(b, i)) : Infinity,
      )
    }
  }
  if (!offers.length) return orders
  const result = engine!.world!.ledger(196, allocation.length, (d) =>
    d.set(allocation),
  )
  for (const { i, at, outlet } of offers) {
    if (result[at + 6] < 0) continue
    const b = desks[result[at + 6]].port
    let entries = orders.get(b)
    if (!entries) orders.set(b, (entries = new Map()))
    entries.set(i, { quantity: result[at + 8], bid: result[at + 7], outlet })
  }
  return orders
}
