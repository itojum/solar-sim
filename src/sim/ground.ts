import { exportable } from './regionalPolicy'
import { released, merchantOffer, shipResale, type ResaleBid } from './resale'
import { departureMix } from './origins'
import type { Ship } from './types'

import { baseIndex, onSurface } from './baseIndex'
import { resources } from './core'
import { bookSale } from './accounts'
import {
  acceptOrder,
  agreedPrice,
  agreement,
  fillLocalOrder,
  placeOrder,
  type Agreement,
} from './agreements'
import { credit, lineDemand, lineKey } from './lines'
import {
  askPrice,
  bidPrice,
  depletion,
  localFreight,
  open,
  shortage,
  stock,
  storeGoal,
  surplus,
  type Port,
} from './portQuotes'
import { canExport } from './stability'
import { processRecipe, products, retention } from './products'
import { consign } from './sales'
import { tariff } from './tariff'
import type { World } from './types'

export type GroundFlow = {
  ordered: number[]
  unmet: number[]
  alternate: number[]
  exports: number[]
  curtailed: number[]
}
type Parcel = {
  item: number
  quantity: number
  invoice: number
  price: number
  shipping: number
  cost: number
  quality: number
  upstream: number
  goods: number
  agreement?: Ship['agreement']
  origins?: Record<string, number>
  resale?: boolean
}
export type GroundLoad = {
  from: string
  to: string
  seller: string
  buyer: string
  depart: number
  arrive: number
  items: Parcel[]
}
export type GroundState = {
  day: number
  flows: Record<string, GroundFlow>
  transit: GroundLoad[]
}

const row = () => Array<number>(products.length).fill(0)
function flow(): GroundFlow {
  return {
    ordered: row(),
    unmet: row(),
    alternate: row(),
    exports: row(),
    curtailed: row(),
  }
}

function move(b: Port, i: number, delta: number) {
  const next = stock(b, i) + delta
  b.plant.stock[i] = next
  if (i < 5) b.stock[resources[i]] = next
}

// The day of arrival, not the order date, determines whether the factory can
// use the cargo. A blocked or captured destination cannot charge a new owner.
export function groundArrivals(w: World) {
  const state = w.ground
  if (!state?.transit.length) return
  const pending: GroundLoad[] = []
  for (const load of state.transit) {
    if (load.arrive > w.day) {
      pending.push(load)
      continue
    }
    const from = w.bases[load.from],
      to = w.bases[load.to]
    for (const parcel of load.items) {
      const {
        item: i,
        quantity,
        price,
        shipping,
        cost,
        goods,
        upstream,
        quality,
      } = parcel
      let received = 0
      if (
        from?.plant &&
        to &&
        open(to) &&
        onSurface(to) &&
        to.ownerId === load.buyer &&
        from.ownerId === load.seller &&
        Number.isFinite(tariff(w, load.seller, load.buyer, i))
      ) {
        const rate = tariff(w, load.seller, load.buyer, i)
        received = Math.min(
          quantity * retention(i, load.arrive - load.depart),
          parcel.invoice / (price * (1 + rate)),
        )
        if (i < 5)
          received = Math.min(
            received,
            Math.max(0, to.reserves[resources[i]] - stock(to, i)),
          )
        move(to, i, received)
      }
      if (from && to)
        bookSale(
          w,
          from,
          to,
          i,
          received,
          price,
          cost,
          load.seller,
          shipping,
          upstream,
          undefined,
          quality,
          goods,
          0,
          quantity,
          parcel.origins,
          parcel.resale,
        )
      acceptOrder(w, parcel, received)
    }
  }
  state.transit = pending
}

type Depot = {
  b: Port
  flow: GroundFlow
  pending?: Float64Array
  sent: number
  received: number
  service: number
  processing?: Float64Array
  order?: Request
  offer?: Supply
  share: number
  bids: Float64Array
  available: boolean
}
type Supply = {
  depot: Depot
  left: number
  ask: number
  use: number
  keep: number
}
type Request = {
  resale?: ResaleBid
  budget: number
  depot: Depot
  left: number
  bid: number
  choices: Quote[]
  next: number
}
type Quote = {
  supply: Supply
  order: Request
  days: number
  freight: number
  price: number
  landed: number
  net: number
}
const stable = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// Marginal value of the ingredient in a working line. Production cost already
// includes the ingredient, other inputs, energy, labour and conversion.
function processingValue(b: Port) {
  const value = new Float64Array(products.length)
  const p = b.plant
  if (p.productionCost)
    for (let j = 5; j < products.length; j++) {
      if (!(p.made[j] > 0 && p.productionCost[j] > 0)) continue
      for (const [i, units] of processRecipe(b, j)) {
        if (units > 0 && p.inputs[i] > 0)
          value[i] = Math.max(
            value[i],
            p.price[i] + (p.price[j] - p.productionCost[j]) / units,
          )
      }
    }
  return value
}

// Basic life support, the medical store and strategic goods retain their
// existing safety rules. Other industrial inputs compete with exports.
export function freeStock(b: Port, i: number) {
  if ((i >= 6 && i <= 25 && i !== 13) || (i >= 33 && i <= 36) || i === 1)
    return Math.max(0, stock(b, i))
  return Math.max(0, surplus(b, i))
}

function quote(
  w: World,
  supply: Supply,
  order: Request,
  i: number,
  terms?: Agreement,
): Quote | undefined {
  const { ask, depot } = supply,
    from = depot.b,
    to = order.depot.b
  if (
    from === to ||
    from.id === order.resale?.outlet ||
    ask >= order.bid ||
    !(supply.left > 0)
  )
    return
  const freight = localFreight(from, to, i, ask)
  // Grade, duties and spoilage can only narrow this gap.
  if (ask + freight >= order.bid) return
  const target = to.plant.quality?.[i] ?? 1
  const grade =
    target > 1 ? Math.min(1, (from.plant.quality?.[i] ?? 1) / target) : 1
  const service = Math.min(depot.service, order.depot.service)
  if (!(service > 0 && grade > 0)) return
  const days = Math.ceil((from.ownerId === to.ownerId ? 3 : 8) / service)
  const yieldRatio = days <= 30 ? 1 : retention(i, days - 30)
  const gross = 1 + tariff(w, from.ownerId, to.ownerId, i)
  const price = agreedPrice(
    terms,
    (ask + freight) / yieldRatio,
    (order.bid * grade) / gross,
  )
  if (!(price > 0 && yieldRatio > 0)) return
  return {
    supply,
    order,
    days,
    freight,
    price,
    landed: (price * gross) / grade,
    net: price * yieldRatio - freight,
  }
}

// Match each distinct bid against a regional price book. A rejected remainder
// advances once through the book, without repricing or rebuilding the market.
function allocate(orders: Request[], trade: (q: Quote) => void) {
  const bids: Quote[] = []
  for (const o of orders)
    if (o.choices.length > 1)
      o.choices.sort(
        (a, b) =>
          a.landed - b.landed ||
          a.days - b.days ||
          stable(a.supply.depot.b.id, b.supply.depot.b.id),
      )
  for (;;) {
    bids.length = 0
    for (const o of orders) {
      if (!(o.left > 0)) continue
      while (o.next < o.choices.length) {
        const q = o.choices[o.next++]
        if (q.supply.left > 0) {
          bids.push(q)
          break
        }
      }
    }
    if (!bids.length) break
    bids.sort(
      (a, b) =>
        b.net - a.net ||
        a.days - b.days ||
        stable(a.order.depot.b.id, b.order.depot.b.id),
    )
    for (const q of bids) if (q.supply.left > 0) trade(q)
  }
}

export function groundMarket(
  w: World,
  contracts: Agreement[],
  incoming: Map<string, Float64Array>,
  locked: Map<string, number>,
  resales: Map<Port, Map<number, ResaleBid>> = new Map(),
  trySpace?: (
    to: Port,
    i: number,
    quantity: number,
    maxLanded: number,
  ) => number,
) {
  const state: GroundState = {
    day: w.day,
    flows: {},
    transit: w.ground?.transit ?? [],
  }
  w.ground = state
  const trucks = new Map<string, GroundLoad>()
  const funds = new Map<string, number>()
  const demand = new Map<string, number>()
  const liquidity = new Map<string, number>()
  const bodies = new Map<string, Depot[]>()
  const nodes = new Map<string, Depot>()
  const remaining = new Map<Port, number[]>()
  for (const region of baseIndex(w).byRegion.values()) {
    for (const b of region) {
      if (!open(b) || !onSurface(b)) continue
      const service = Math.min(
        1,
        Math.max(0, (1 - b.damage) * (b.maintenancePaid ?? 1)),
      )
      // Monthly handling in product mass units. Installed depots carry at
      // least a normal inventory turn when fully maintained.
      let volume = 0
      for (let i = 0; i < products.length; i++)
        volume += products[i].mass * b.plant.target[i]
      const capacity = service * Math.max(1, volume, b.population)
      const depot: Depot = {
        b,
        flow: (state.flows[b.id] = flow()),
        pending: incoming.get(b.id),
        sent: capacity,
        received: capacity,
        service,
        bids: new Float64Array(products.length),
        order: undefined,
        offer: undefined,
        processing: undefined,
        share: 1,
        available: canExport(w, b),
      }
      nodes.set(b.id, depot)
      // Price the entire initial shopping list before allocating credit.
      // If all invoices would exceed cash, apportion it rather than spending
      // it all on the first commodity in the catalogue.
      let total = 0
      const speculative = resales.get(b)
      for (let i = 0; i < products.length; i++) {
        const trade = speculative?.get(i)
        if (!(b.plant.target[i] > 0 || trade)) continue
        const order =
          trade?.quantity ??
          Math.max(0, shortage(b, i, depot.pending?.[i] ?? 0))
        if (!(order > 0)) continue
        depot.flow.ordered[i] = order
        const bid = trade?.bid ?? bidPrice(b, i)
        depot.bids[i] = bid
        total += order * bid
      }
      demand.set(b.ownerId, (demand.get(b.ownerId) ?? 0) + total)
      const list = bodies.get(b.bodyId)
      if (list) list.push(depot)
      else bodies.set(b.bodyId, [depot])
      // Working cash available after wages, in addition to one national
      // credit line. A large first order must not borrow against it twice.
      let cash = 0
      for (const key in b.businesses) {
        const firm = b.businesses[key]
        cash += Math.max(0, firm.reserves - (firm.payroll ?? 0))
      }
      liquidity.set(
        b.ownerId,
        (liquidity.get(b.ownerId) ?? credit(w, b)) + cash,
      )
      funds.set(
        b.ownerId,
        Math.max(0, liquidity.get(b.ownerId)! - (locked.get(b.ownerId) ?? 0)),
      )
      remaining.set(b, [])
    }
  }
  // Only two or more surface ports can trade by land. Singletons still
  // contribute to national credit, demand, industrial losses and ship orders.
  const markets: Depot[][] = []
  for (const sites of bodies.values()) {
    if (sites.length === 1) {
      const site = sites[0]
      site.flow.unmet = site.flow.ordered.slice()
      const outstanding = remaining.get(site.b)!
      for (let i = 0; i < products.length; i++)
        if (site.flow.ordered[i] > 0) outstanding[i] = site.flow.ordered[i]
      continue
    }
    markets.push(sites)
    for (const depot of sites) {
      const id = depot.b.ownerId,
        total = demand.get(id)!,
        cash = funds.get(id)!
      depot.share = total > cash ? cash / total : 1
      if (depot.available) depot.processing = processingValue(depot.b)
    }
  }
  const due = products.map((): Agreement[] => [])
  for (const a of contracts) due[a.item].push(a)
  for (let i = 0; i < products.length; i++) {
    const mass = products[i].mass
    // Keep the price and remaining quantities with each depot while the
    // current product is on the market. No per-product map rebuild.
    for (const sites of markets)
      for (const depot of sites) {
        depot.order = depot.offer = undefined
        const { b, flow, share } = depot
        const left = flow.ordered[i]
        if (left > 0) {
          const bid = depot.bids[i]
          depot.order = {
            budget: share < 1 ? share * left * bid : Infinity,
            depot,
            left,
            resale: resales.get(b)?.get(i),
            bid,
            choices: [],
            next: 0,
          }
        }
        if (!depot.available || !(stock(b, i) > 0)) continue
        const owned = merchantOffer(w, b, i)
        if (!(b.plant.target[i] > 0 || owned > 0 || resales.get(b)?.has(i)))
          continue
        const free = released(w, b, i, Math.max(owned, freeStock(b, i)))
        if (!(free > 0)) continue
        const keep = Math.min(free, b.plant.inputs[i])
        depot.offer = {
          depot,
          left: free,
          ask: askPrice(b, i),
          keep,
          use: depot.processing![i],
        }
      }

    function trade(q: Quote, terms?: Agreement) {
      const { order, supply, price, days, freight } = q
      const seller = supply.depot,
        buyer = order.depot,
        from = seller.b,
        to = buyer.b
      const reserved = locked.get(to.ownerId) ?? 0
      const cash = Math.min(
        funds.get(to.ownerId)!,
        liquidity.get(to.ownerId)! - reserved,
      )
      supply.left = Math.min(supply.left, released(w, from, i, stock(from, i)))
      const unit = price * (1 + tariff(w, from.ownerId, to.ownerId, i))
      let free = supply.left
      if (!terms && supply.use >= q.net) free -= supply.keep
      if (!terms) free = exportable(w, from, to, i, free)
      const limit =
        mass > 0 ? Math.min(seller.sent, buyer.received) / mass : Infinity
      const room = i < 5 ? to.reserves[resources[i]] - stock(to, i) : Infinity
      const amount = Math.min(
        free,
        order.left,
        limit,
        Math.min(cash, terms ? Infinity : order.budget) / unit,
        terms?.quantity ?? Infinity,
        room,
      )
      if (!(amount > 0)) return
      supply.left -= amount
      order.left -= amount
      order.budget -= amount * unit
      seller.sent -= amount * mass
      buyer.received -= amount * mass
      funds.set(to.ownerId, cash - amount * unit)
      if (order.resale || days > 30)
        locked.set(to.ownerId, reserved + amount * unit)
      if (from.ownerId !== to.ownerId) seller.flow.exports[i] += amount
      if (order.next > 1) buyer.flow.alternate[i] += amount
      const p = from.plant
      const shipping = amount * freight
      const cost = (p.unitCost?.[i] ?? p.price[i]) * amount + shipping
      const upstream = (p.embeddedFreight?.[i] ?? 0) * amount
      const origins = days > 30 ? departureMix(from, i) : undefined
      move(from, i, -amount)
      shipResale(w, from, i, amount)
      if (order.resale) order.resale.quantity = order.left
      if (terms) fillLocalOrder(w, terms, amount, price)
      else if (!order.resale) {
        const old = agreement(w, from, to, i)
        placeOrder(w, from, to, i, amount, price, 'spot')
        if (!old) terms = agreement(w, from, to, i)
      }
      // Normal traffic completes within the 30-day accounting period.
      if (days <= 30) {
        move(to, i, amount)
        bookSale(
          w,
          from,
          to,
          i,
          amount,
          price,
          cost,
          from.ownerId,
          shipping,
          upstream,
          undefined,
          undefined,
          undefined,
          0,
          0,
          undefined,
          !!order.resale,
        )
      } else {
        const arrive = w.day + days - 30
        const key = from.id + '|' + to.id + '|' + arrive
        let load = trucks.get(key)
        if (!load) {
          load = {
            from: from.id,
            to: to.id,
            seller: from.ownerId,
            buyer: to.ownerId,
            depart: w.day,
            arrive,
            items: [],
          }
          trucks.set(key, load)
          state.transit.push(load)
        }
        consign(from, i, amount)
        let manifest = incoming.get(to.id)
        if (!manifest)
          incoming.set(to.id, (manifest = new Float64Array(products.length)))
        manifest[i] += amount
        const parcel: Parcel = {
          origins,
          resale: !!order.resale,
          item: i,
          quantity: amount,
          price,
          shipping,
          upstream,
          cost,
          quality: p.quality?.[i] ?? 1,
          goods: p.price[i] * amount,
          invoice: amount * unit,
        }
        if (terms) {
          terms.delivered -= amount
          terms.inTransit += amount
          terms.reason = '地上輸送中'
          parcel.agreement = {
            key: lineKey(from, to, i),
            start: terms.start,
            quantity: amount,
          }
        }
        load.items.push(parcel)
      }
    }

    // Sorting only within the commodity preserves contract precedence.
    if (due[i].length > 1)
      due[i].sort(
        (a, b) =>
          a.start - b.start || stable(a.from, b.from) || stable(a.to, b.to),
      )
    for (const a of due[i]) {
      const from = nodes.get(a.from),
        to = nodes.get(a.to)
      if (!from || !to || from.b.bodyId !== to.b.bodyId || !lineDemand(to.b, i))
        continue
      const source = from.offer,
        order = to.order
      if (!source || !order || order.resale || !(order.left > 0)) continue
      const q = quote(w, source, order, i, a)
      if (q) {
        const requested = order.left
        trade(q, a)
        if (order.left < requested) {
          const rest = Math.min(
            0.22 * storeGoal(to.b, i),
            depletion(to.b, i) - (incoming.get(to.b.id)?.[i] ?? 0),
          )
          if (rest > order.left) {
            to.flow.ordered[i] += rest - order.left
            order.left = rest
          }
        }
      }
    }

    for (const sites of markets) {
      const orders: Request[] = []
      const sellers: Supply[] = []
      for (const site of sites) {
        const req = site.order,
          offer = site.offer
        if (req && req.left > 0) orders.push(req)
        if (offer && offer.left > 0) sellers.push(offer)
      }
      if (!orders.length || !sellers.length) continue
      sellers.sort((a, b) => a.ask - b.ask)
      // Sites within a national market have the same border and freight
      // schedule. Price identical orders just once. Keep each destination's
      // quantity and capacity separate at dispatch. Self-supply and resale
      // have buyer-specific exclusions and cannot share a book.
      let prior: Request | undefined
      for (const order of orders) {
        const b = order.depot.b
        if (
          prior &&
          prior.depot.b.ownerId === b.ownerId &&
          prior.bid === order.bid &&
          prior.depot.service === order.depot.service &&
          prior.depot.b.plant.quality?.[i] === b.plant.quality?.[i] &&
          !order.depot.offer &&
          !order.resale
        ) {
          for (const prev of prior.choices)
            order.choices.push({ ...prev, order })
          continue
        }
        prior = order.resale || order.depot.offer ? undefined : order
        for (const seller of sellers) {
          if (seller.ask >= order.bid) break
          if (seller.keep >= seller.left && seller.use >= order.bid) continue
          const q = quote(w, seller, order, i)
          if (q) order.choices.push(q)
        }
      }
      if (trySpace && i >= 5)
        for (const order of orders) {
          if (!order.choices.length || order.resale) continue
          let ceiling = Infinity
          for (const q of order.choices) ceiling = Math.min(ceiling, q.landed)
          order.left -= trySpace(order.depot.b, i, order.left, ceiling)
        }
      allocate(orders, trade)
    }
    for (const depot of nodes.values()) {
      const order = depot.order
      if (order) {
        remaining.get(depot.b)![i] = order.left
        depot.flow.unmet[i] = order.left
      }
      const { b, flow } = depot
      if (!(b.plant.inputs[i] > 0)) continue
      const need = Math.max(0, Math.min(b.plant.inputs[i], storeGoal(b, i)))
      const gap = Math.max(
        0,
        need - stock(b, i) - (incoming.get(b.id)?.[i] ?? 0),
      )
      flow.curtailed[i] = gap
      // Own inputs displaced by a better-paying export may have had no
      // external purchase order. Count just the uncovered difference.
      if (gap > flow.unmet[i]) {
        flow.ordered[i] += gap - flow.unmet[i]
        flow.unmet[i] = gap
      }
    }
  }
  return remaining
}
