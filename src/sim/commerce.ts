import { cargoDaysBound } from '../orbit'
import { baseIndex } from './baseIndex'
import { reviewNow } from './rotation'
import { shortlist } from './shortlist'
import { shipIds } from './shipIds'
import { efficiencyGrade } from '../data/efficiency'
import { planFleets } from './fleetPlan'
import { consign } from './sales'
import { localTech, localFaction } from './localTech'
import { hold, fillDepot, onboard } from './depot'
import {
  agreement,
  agreedPrice,
  placeOrder,
  acceptOrder,
  dueAgreements,
  ordersByPort,
  type Agreement,
} from './agreements'
import {
  price,
  open,
  stock,
  surplus,
  shortage,
  askPrice,
  bidPrice,
  localFreight,
  type Port,
  depletion,
  displaced,
  processedInput,
  storeGoal,
} from './portQuotes'
import { renewResource, resourceBook } from './trade'
import {
  survey,
  lineDemand,
  credit,
  reviewLines,
  recordShipment,
  defer,
  lineKey,
  berths,
  handlingRoom,
  reserveHandling,
  postpone,
  type SupplyLine,
} from './lines'
import {
  board,
  clearQuays,
  routeKey,
  patience,
  sails,
  urgent,
  type Loading,
} from './carrier'
import { requestFreighter, trackHull, type IncomingHulls } from './shipyard'
import { cargoRoute, assignFreighter, roundTrip, marginalCost } from './haul'
import { hulls, loadRatio, maxQuantity, productSize } from './freighter'
import { tariff } from './tariff'
import { bookSale } from './accounts'
import { empty, resources, YEAR, START_DAY } from './core'
import { launch } from './logistics'
import { products, retention } from './products'
import { canLoad, combine, costForLeg, load } from './shipCosts'
import { canExport } from './stability'
import { separation } from './strategy'
import type { Base, Goods, Ship, World } from './types'
import { voyageRisk } from './voyage'

export type Contract = {
  // Goods and voyage supplies at the port's prices on the day of departure.
  goodsCr?: number
  materialsCr?: number
  sharedCr?: number
  item: number
  quantity: number
  unitPrice: number
  buyer: string
  cost: number
  quality?: number
  procurement?: number
  seller?: string
  unitCost?: number
  embeddedFreight?: number
  upstreamFreightCr?: number
}

// A consignment that joined a voyage already booked for other cargo.
export type Parcel = { contract: Contract; agreement?: Ship['agreement'] }

type Waiting = {
  offer: Offer
  line?: SupplyLine
  // Share of the smallest hull
  filled: number
  days: number
}
type Offer = {
  from: Port
  to: Port
  item: number
  quantity: number
  score: number
}

function add(b: Port, i: number, delta: number) {
  const next = stock(b, i) + delta
  b.plant.stock[i] = next
  if (i < 5) b.stock[resources[i]] = next
}

// Do not pay the price of a higher grade for lower performance.
// Unadjusted bids remain an upper bound for early exits in the auction.
function matchGrade(from: Port, to: Port, i: number, bid: number) {
  const target = to.plant.quality?.[i] ?? 1
  return target > 1
    ? bid * Math.min(1, (from.plant.quality?.[i] ?? 1) / target)
    : bid
}

// Rank spot alternatives by the buyer's invoice for equal performance.
// The auction still checks every lot against the remaining order and stock.
function deliveredOrder<T extends { from: Port; ask: number }>(
  w: World,
  to: Port,
  i: number,
  nearby: T[],
) {
  const ranked = []
  for (const quote of nearby) {
    const { from, ask } = quote
    if (from === to) continue
    const landed =
      (ask + localFreight(from, to, i, ask)) *
      (1 + tariff(w, from.ownerId, to.ownerId, i))
    const grade = matchGrade(from, to, i, 1)
    if (grade > 0 && Number.isFinite(landed))
      ranked.push({ quote, cost: landed / grade })
  }
  return ranked.sort((a, b) => a.cost - b.cost).map((entry) => entry.quote)
}

function localSale(
  w: World,
  from: Port,
  to: Port,
  i: number,
  amount: number,
  bid: number,
  terms?: Agreement,
) {
  const ask = askPrice(from, i)
  const transport = localFreight(from, to, i, ask)
  const floor = ask + transport
  const unitPrice = agreedPrice(terms, floor, bid)
  if (!unitPrice) return false
  add(from, i, -amount)
  add(to, i, amount)
  bookSale(
    w,
    from,
    to,
    i,
    amount,
    unitPrice,
    ((from.plant.unitCost?.[i] ?? from.plant.price[i]) + transport) * amount,
    from.ownerId,
    transport * amount,
    (from.plant.embeddedFreight?.[i] ?? 0) * amount,
  )
  // Purchases on top of a running contract are one-off spot sales. They neither
  // fulfil its deliveries nor excuse a missed one.
  if (terms || !agreement(w, from, to, i))
    placeOrder(w, from, to, i, amount, unitPrice)
  return true
}

// Bound trajectory searches by port capacity. A port may supply more than one item without ordering it twice.
export function commerce(w: World, cycle = 1): void {
  for (const b of baseIndex(w).all) fillDepot(w, b)
  const ground = dueAgreements(w)
  clearMarket(w, ground, cycle)
  ordersByPort(w)
  planFleets(w)
}
function clearMarket(w: World, ground: Agreement[], cycle: number) {
  const ports: Port[] = []
  const sellers: Port[] = []
  const incoming = new Map<string, Float64Array>()
  const locked = new Map<string, number>()
  const loading = new Map() as Loading
  const hullsDue: IncomingHulls = new Map()
  const due = reviewLines(w)
  clearQuays(w)
  const book = resourceBook()
  for (const l of due) if (l.item < 5 && !renewResource(w, l, book)) defer(w, l)
  const lock = (owner: string, cost: number) =>
    locked.set(owner, (locked.get(owner) ?? 0) + cost)
  const expect = (port: string, item: number, quantity: number) => {
    let manifest = incoming.get(port)
    if (!manifest) {
      manifest = new Float64Array(products.length)
      incoming.set(port, manifest)
    }
    manifest[item] += quantity
  }
  for (const id of shipIds(w)) {
    const s = w.ships[id]
    if (!s) continue
    trackHull(hullsDue, s, w.day)
    if (s.quote) lock(s.ownerId, s.quote.cost)
    if (!s.targetId) continue
    if (s.route && s.route.depart >= w.day) board(loading, s)
    if (s.contract) {
      expect(s.targetId, s.contract.item, s.contract.quantity)
      lock(s.ownerId, s.contract.cost)
    }
    if (s.parcels)
      for (const { contract: c } of s.parcels) {
        expect(s.targetId, c.item, c.quantity)
        lock(s.ownerId, c.cost)
      }
  }
  for (const b of baseIndex(w).all) {
    if (!open(b)) continue
    ports.push(b)
    if (canExport(w, b)) sellers.push(b)
  }
  // Contracted local deliveries clear before open-market bids. Recheck
  // inventory and destination room after every delivery.
  // What is left of this month's order after the contract deliveries. Topping
  // up current use does not shrink as stock arrives, so without this the spot
  // market would order the delivered lot a second time. A store that is still
  // depleted may buy more than that.
  const unmet = new Map<string, number>()
  for (const terms of ground) {
    const from = w.bases[terms.from],
      to = w.bases[terms.to],
      i = terms.item
    if (!open(from) || !open(to) || !canExport(w, from) || !lineDemand(to, i))
      continue
    const slot = to.id + ':' + i
    const wanted = Math.min(
      unmet.get(slot) ?? Infinity,
      shortage(to, i, incoming.get(to.id)?.[i] ?? 0),
    )
    const qty = Math.min(terms.quantity, wanted, surplus(from, i))
    if (
      qty > 0 &&
      localSale(
        w,
        from,
        to,
        i,
        qty,
        matchGrade(from, to, i, bidPrice(to, i)) /
          (1 + tariff(w, terms.seller, terms.buyer, i)),
        terms,
      )
    )
      unmet.set(slot, wanted - qty)
  }
  const attempted = new Set<string>()
  // Ports without a hull at the quay ask the yards for a few cargoes a month.
  // Every further quote would only search trajectories no ship can fly.
  const asked = new Map<string, number>()
  const stranded = (b: Port) =>
    !b.parked?.length &&
    (asked.get(b.id) ?? 0) >= Math.max(1, Math.floor(berths(b) / 4))
  const quays = new Map<string, Waiting[]>()
  const send = (offer: Offer, line?: SupplyLine, sailing = false) => {
    const { from, to, item } = offer
    const route = routeKey(from, to)
    if (stranded(from) && !loading.has(route)) return false
    const key = lineKey(from, to, item)
    if (
      (attempted.has(key) && !sailing) ||
      handlingRoom(w, from) <= 0 ||
      handlingRoom(w, to) <= 0
    )
      return false
    attempted.add(key)
    const pending = incoming.get(to.id)?.[item] ?? 0
    const budget = credit(w, from) - (locked.get(from.ownerId) ?? 0)
    if (!(budget > 0)) return false
    const result =
      joinVoyage(w, offer, pending, budget, loading) ||
      shipOrder(w, offer, pending, budget, loading, sailing, hullsDue)
    if (result && 'filled' in result) {
      const waiting = quays.get(route)
      const cargo = { offer, line, ...result }
      if (waiting) waiting.push(cargo)
      else quays.set(route, [cargo])
      return true
    }
    if (!result) {
      if (!from.parked?.length)
        asked.set(from.id, (asked.get(from.id) ?? 0) + 1)
      return false
    }
    lock(from.ownerId, result.cost)
    expect(to.id, item, result.quantity)
    reserveHandling(w, from)
    reserveHandling(w, to)
    return true
  }
  // Schedule established routes before offering spare capacity on the spot market.
  for (const l of due) {
    if (l.item < 5) continue
    const from = w.bases[l.from],
      to = w.bases[l.to],
      item = l.item
    if (
      open(from) &&
      open(to) &&
      lineDemand(to, item) > 0 &&
      canExport(w, from) &&
      surplus(from, item) > 0 &&
      bidPrice(to, item) >
        askPrice(from, item) *
          (1 + tariff(w, from.ownerId, to.ownerId, item)) &&
      send(
        {
          from,
          to,
          item,
          score: 0,
          quantity: maxQuantity(w.factions[from.ownerId], item),
        },
        l,
      )
    )
      continue
    defer(w, l)
  }
  const options: Offer[] = []
  // No handling slots are booked between the regular sailings above and
  // the dispatch loop below. Ground sales still change prices and stock.
  const room = new Set<Port>()
  for (const port of ports) if (handlingRoom(w, port) > 0) room.add(port)
  // Reuse one quote per seller and the same regional books across all 40
  // products. Sort on the quoted number, avoiding map reads per comparison.
  // Existing lines and local sales remain monthly. Advance the distant
  // survey clock once per review to avoid aliasing with a 2/3-month cycle.
  const period = Math.floor(w.day / (30 * cycle))
  const reviewDay =
    START_DAY + 30 * Math.floor((w.day - START_DAY) / (30 * cycle))
  const quotes = sellers.map((from) => ({
    from,
    ask: 0,
    canShip: room.has(from),
    // A survey depends on the ordered port pair and month, not the product.
    surveyed: new Map<Port, boolean>(),
  }))
  // The book lives only between scheduled deliveries and dispatch. Products
  // clear independently. Keep seller and buyer order for ties and local sales.
  const offersByItem = products.map((): typeof quotes => [])
  for (const quote of quotes) {
    const from = quote.from
    for (let i = 0; i < products.length; i++)
      if (stock(from, i) > 0 && surplus(from, i) > 0)
        offersByItem[i].push(quote)
  }
  const shipping: typeof quotes = []
  const local = new Map<string, typeof quotes>()
  for (const seller of sellers)
    if (!seller.ring && !local.has(seller.bodyId)) local.set(seller.bodyId, [])
  const buyers = ports.map((to) => ({
    to,
    nearby: to.ring ? undefined : local.get(to.bodyId),
    canShip: room.has(to) && reviewNow(to, w.day, cycle),
    manifest: incoming.get(to.id),
  }))
  for (let i = 0; i < products.length; i++) {
    const asks = offersByItem[i]
    if (!asks.length) continue
    for (const list of local.values()) list.length = 0
    for (const quote of asks) quote.ask = askPrice(quote.from, i)
    asks.sort((a, b) => a.ask - b.ask)
    shipping.length = 0
    for (const quote of asks) {
      if (!quote.from.ring) local.get(quote.from.bodyId)!.push(quote)
      if (i >= 5 && quote.canShip) shipping.push(quote)
    }
    for (const { to, nearby, canShip, manifest } of buyers) {
      // A bid cannot exceed 22% of the local target, even before
      // subtracting export buffers and incoming shipments.
      if (to.plant.target[i] <= 0) continue
      const remote = canShip && shipping.length > 0
      if (
        !remote &&
        (!nearby?.length || (nearby.length === 1 && nearby[0].from === to))
      )
        continue
      const pending = manifest?.[i] ?? 0
      let need = shortage(to, i, pending)
      const rest = unmet.size ? unmet.get(to.id + ':' + i) : undefined
      if (rest != null)
        need = Math.min(need, Math.max(rest, depletion(to, i) - pending))
      if (!(need > 0)) continue
      const bid = bidPrice(to, i)
      if (asks[0].ask >= bid) continue
      // Short-haul ground deliveries settle immediately. Avoid a second
      // order at the shortage premium once the reserve has been restored.
      if (nearby) {
        const compare = processedInput(i) && displaced(to, i) > 0
        const candidates = shortlist(nearby, w.day, to.id)
        const sellers = compare
          ? deliveredOrder(w, to, i, candidates)
          : candidates
        for (const { from, ask } of sellers) {
          if (ask >= bid) {
            if (compare) continue
            break
          }
          if (from === to) continue
          const qty = Math.min(need, surplus(from, i))
          if (!(qty > 0)) continue
          const netBid =
            matchGrade(from, to, i, bidPrice(to, i)) /
            (1 + tariff(w, from.ownerId, to.ownerId, i))
          if (localSale(w, from, to, i, qty, netBid)) {
            need = Math.min(need - qty, shortage(to, i, pending))
            if (!(need > 0)) break
          }
        }
      }
      // Dedicated basic-resource routes are quoted separately by trade.ts.
      if (!remote || !(need > 0)) continue
      let best: Offer | undefined
      let checked = 0
      const offerBid = bidPrice(to, i)
      for (const { from, ask, surveyed } of shortlist(
        shipping,
        reviewDay,
        to.id,
      )) {
        if (ask >= offerBid || checked >= 3) break
        if (
          from === to ||
          (from.bodyId === to.bodyId && !from.ring && !to.ring)
        )
          continue
        let due = surveyed.get(to)
        if (due === undefined) {
          due = survey(w, from, to, period)
          surveyed.set(to, due)
        }
        if (!due || w.lines?.[lineKey(from, to, i)]) continue
        const netBid =
          matchGrade(from, to, i, offerBid) /
          (1 + tariff(w, from.ownerId, to.ownerId, i))
        if (!(netBid > ask)) continue
        // A giant warehouse cannot ship its entire inventory in one launch.
        const quantity = Math.min(
          need,
          surplus(from, i),
          maxQuantity(w.factions[from.ownerId], i),
        )
        if (!(quantity > 0)) continue
        checked++
        // On interplanetary bids prioritize reliable specialist supply when
        // the receiving port cannot cover orders with installed capacity.
        const localGap = Math.max(
          0,
          (to.plant.forecast?.[i] ?? 0) - (to.plant.available?.[i] ?? 0),
        )
        const underused = Math.max(
          0,
          (from.plant.available?.[i] ?? 0) - (from.plant.plan?.[i] ?? 0),
        )
        const complement = Math.min(quantity, localGap, underused) / quantity
        // A cargo that has to wait for a hull is worth less than one that sails.
        const ready = from.parked?.length ? 1 : 0.5
        const value =
          (ready * quantity * (netBid - ask) * (1 + 0.4 * complement)) /
          (1 +
            separation(from.bodyId, to.bodyId) * (0.2 + products[i].mass / bid))
        if (value > (best?.score ?? 0))
          best = { from, to, item: i, quantity, score: value }
      }
      if (best) options.push(best)
    }
  }
  options.sort((a, b) => b.score - a.score)
  // Limit expensive trajectory searches by dock throughput, not empire size.
  const searches = new Map<string, number>()
  for (const offer of options) {
    const id = offer.to.id
    const tries = searches.get(id) ?? 0
    if (
      tries >= 2 * handlingRoom(w, offer.to) ||
      handlingRoom(w, offer.from) <= 0 ||
      (stranded(offer.from) && !loading.has(routeKey(offer.from, offer.to)))
    )
      continue
    searches.set(id, tries + 1)
    send(offer)
  }
  for (const [route, cargoes] of quays) {
    const filled = cargoes.reduce((n, c) => n + c.filled, 0)
    // Urgent or bulky cargo may have opened a ship for the route meanwhile.
    if (sails(w, route, filled, cargoes[0].days, loading.has(route))) {
      // The largest consignment decides which hull is taken.
      cargoes.sort((a, b) => b.filled - a.filled)
      for (const { offer, line } of cargoes)
        if (!send(offer, line, true) && line) defer(w, line)
    } else for (const { line } of cargoes) if (line) postpone(w, line)
  }
}

// Simultaneous constraints: unfilled orders and space at the receiving port.
function outlook({ to, item }: Offer, pending: number) {
  // Goods that replace the port's own output make it produce less. Until then
  // the ship is under way, so count on what it would replace meanwhile.
  const own = displaced(to, item)
  const goal = processedInput(item)
    ? storeGoal(to, item)
    : to.plant.target[item]
  const net =
    own > 0
      ? processedInput(item)
        ? Math.max(0, to.plant.used[item] - to.plant.made[item] + own)
        : Math.max(to.plant.used[item], to.plant.made[item])
      : to.plant.used[item] - to.plant.made[item]
  return {
    net,
    gap: shortage(to, item, pending),
    space: goal + own - stock(to, item),
  }
}

// How much of an order to put on a voyage that arrives in this many days.
function lot(
  w: World,
  order: Offer,
  days: number,
  pending: number,
  budget: number,
  { net, gap, space } = outlook(order, pending),
) {
  const { from, to, item } = order
  const f = w.factions[from.ownerId]
  const forecast = gap + (net * days) / 30
  // What the store can take, the seller spare and the shipper finance.
  const most = Math.min(
    space + (net * days) / 30 - pending,
    maxQuantity(f, item),
    surplus(from, item),
    budget / Math.max(0.001, askPrice(from, item)),
  )
  const want = Math.min(
    agreement(w, from, to, item)?.quantity ?? Infinity,
    Math.max(order.quantity, (net * days) / 30),
    Math.max(0, forecast),
    most,
  )
  if (!(want > 0)) return 0
  // A voyage costs the same however little it carries. Orders too small to
  // fill the smallest hull are brought forward until the store is full,
  // instead of sending a nearly empty ship every month.
  return Math.max(want, Math.min(most, maxQuantity(f, item, hulls[0])))
}

// Put a consignment into the free hold of a ship that is still loading for
// the same port. The voyage is already paid for by its main cargo, so the
// parcel bears only the propellant for its own mass.
function joinVoyage(
  w: World,
  order: Offer,
  pending: number,
  budget: number,
  loading: Loading,
) {
  const { from, to, item } = order
  const f = w.factions[from.ownerId]
  for (const ship of loading.get(routeKey(from, to)) ?? []) {
    const h = ship.freighter!,
      r = ship.route!
    if (ship.ownerId !== from.ownerId) continue
    const quantity = lot(w, order, r.arrive - w.day, pending, budget)
    if (!(quantity > 0)) return false
    const size = productSize(item, quantity)
    const mass = h.mass + size.mass,
      volume = h.volume + size.volume
    if (loadRatio({ mass, volume }, h) > 1) continue
    const carrier = onboard(localFaction(from, f), h.engine)
    const burn = (payloadMass: number) =>
      costForLeg(carrier, r, 'cargo', {
        port: from,
        orbit: !!from.ring,
        hullMass: h.hullMass,
        payloadMass,
        reused: true,
        upkeep: h.service?.factor,
      })
    const cost = burn(mass),
      base = burn(h.mass)
    let expenses = 0,
      materials = 0,
      short = false
    for (let i = 0; i < 5; i++) {
      const res = resources[i]
      cost[res] = Math.max(0, cost[res] - base[res])
      if (
        cost[res] > 0 &&
        from.stock[res] - cost[res] < 0.22 * from.reserves[res]
      )
        short = true
      expenses += cost[res] * (from.plant.unitCost?.[i] ?? from.plant.price[i])
      materials += cost[res] * from.plant.price[i]
    }
    if (short) return false
    expenses +=
      (from.plant.price[item] * quantity * 0.06 * (r.arrive - w.day)) / YEAR
    const days = r.arrive - r.depart
    const risk = voyageRisk(w, ship)
    const contract = makeContract(
      w,
      from,
      to,
      item,
      quantity,
      expenses,
      days,
      risk,
      agreement(w, from, to, item),
    )
    if (!contract || contract.cost > budget) return false
    contract.materialsCr = materials
    load(from, empty(), cost)
    for (let i = 0; i < 5; i++) from.plant.stock[i] = from.stock[resources[i]]
    add(from, item, -quantity)
    consign(from, item, quantity)
    h.mass = mass
    h.volume = volume
    if (ship.cost) ship.cost = combine(ship.cost, cost)
    const parcel: Parcel = { contract }
    ;(ship.parcels ??= []).push(parcel)
    recordShipment(
      w,
      from,
      to,
      item,
      quantity,
      quantity * contract.unitPrice * retention(item, days) * (1 - risk) -
        contract.cost,
      ship.returnRoute && ship.returnRoute.arrive - r.depart,
    )
    placeOrder(w, from, to, item, quantity, contract.unitPrice, parcel)
    return contract
  }
  return false
}

function shipOrder(
  w: World,
  order: Offer,
  pending: number,
  budget: number,
  loading: Loading,
  sailing: boolean,
  hullsDue: IncomingHulls,
): Contract | Pick<Waiting, 'filled' | 'days'> | false {
  const { from, to, item } = order
  const f = w.factions[from.ownerId]
  const demand = outlook(order, pending)
  // Both constraints are monotone in elapsed days. Preserve the arithmetic
  // order in lot(), including the separate deduction of pending cargo.
  const { net, gap, space } = demand
  if (net < 0 || gap <= 0 || space <= pending) {
    const days = cargoDaysBound(from.bodyId, to.bodyId, w.day, net > 0)
    const draw = (net * days) / 30
    if (gap + draw <= 0 || space + draw - pending <= 0) return false
  }
  const r = cargoRoute(w, from, to)
  if (!r) return false
  const days = r.arrive - w.day
  const terms = agreement(w, from, to, item)
  const want = lot(w, order, days, pending, budget, demand)
  if (!(want > 0)) return false
  const filled = loadRatio(productSize(item, want), hulls[0])
  if (!sailing && filled < 1 && patience(days) && !urgent(to, item, pending))
    return { filled, days }
  let quantity = want
  let plan = roundTrip(w, from, to, r, productSize(item, quantity))
  if (!plan) {
    const available = Math.max(
      0,
      ...(from.parked ?? []).map((h) => maxQuantity(f, item, h)),
    )
    if (available > 0 && available < want) {
      quantity = available
      plan = roundTrip(w, from, to, r, productSize(item, quantity))
    }
    if (!plan) {
      const bid =
        matchGrade(from, to, item, bidPrice(to, item)) /
        (1 + tariff(w, from.ownerId, to.ownerId, item))
      const gain =
        want *
        (bid * retention(item, r.arrive - r.depart) - askPrice(from, item))
      requestFreighter(w, from, productSize(item, want), r, gain, hullsDue)
      return false
    }
  }
  const { cost } = plan
  const none = empty()
  if (!canLoad(from, none, cost, 0.2))
    return hold(
      from,
      w.day,
      from.stock.fuel - cost.fuel < from.reserves.fuel * 0.2
        ? '燃料不足'
        : '運航資材不足',
    )
  let expenses = plan.crewCr + plan.depotCr
  let materials = plan.depotCr
  for (let i = 0; i < 5; i++) {
    const res = resources[i]
    if (
      cost[res] > 0 &&
      from.stock[res] - cost[res] < 0.22 * from.reserves[res]
    )
      return false
    expenses += cost[res] * (from.plant.unitCost?.[i] ?? from.plant.price[i])
    materials += cost[res] * from.plant.price[i]
  }
  const preview: Ship = {
    kind: 'cargo',
    ownerId: f.id,
    originId: from.id,
    route: r,
    engine: plan.freighter.engine,
    id: '',
    bodyId: from.bodyId,
    name: '',
    cargo: none,
    passengers: 0,
    strength: 0,
    dvLeft: 0,
  }
  const risk = voyageRisk(w, preview)
  expenses +=
    ((r.arrive - r.depart) * (0.03 + 0.0002 * quantity)) /
      efficiencyGrade(localTech(from, f).automation ?? 1) +
    (from.plant.price[item] * quantity * 0.06 * days) / YEAR
  const contract = makeContract(
    w,
    from,
    to,
    item,
    quantity,
    expenses,
    r.arrive - r.depart,
    risk,
    terms,
  )
  if (!contract || contract.cost > budget)
    return hold(from, w.day, !contract ? '運賃込みで採算割れ' : '信用枠不足')
  contract.materialsCr = materials
  load(from, none, cost)
  for (let i = 0; i < 5; i++) from.plant.stock[i] = from.stock[resources[i]]
  add(from, item, -quantity)
  consign(from, item, quantity)
  const ship = launch(w, 'cargo', f, from, r, to.id, cost)
  ship.trade = true
  assignFreighter(ship, plan, w)
  trackHull(hullsDue, ship, w.day)
  ship.contract = contract
  const expected =
    quantity *
      contract.unitPrice *
      retention(item, r.arrive - r.depart) *
      (1 - risk) -
    contract.cost
  recordShipment(
    w,
    from,
    to,
    item,
    quantity,
    expected,
    plan.returnRoute.arrive - r.depart,
  )
  placeOrder(w, from, to, item, quantity, contract.unitPrice, ship)
  ship.purpose =
    products[item].name +
    ((w.lines?.[lineKey(from, to, item)]?.trips ?? 0) > 1
      ? 'の定期輸送'
      : 'の輸出')
  board(loading, ship)
  return contract
}

// The seller compares its best current alternative to the all-in delivered
// bid. Historical unit costs, including prior legs, stay fixed until delivery.
function makeContract(
  w: World,
  from: Port,
  to: Port,
  item: number,
  quantity: number,
  expenses: number,
  days: number,
  risk: number,
  terms?: Agreement,
): Contract | undefined {
  const ask = askPrice(from, item)
  const bid =
    matchGrade(from, to, item, bidPrice(to, item)) /
    (1 + tariff(w, from.ownerId, to.ownerId, item))
  const arrival = quantity * retention(item, days) * (1 - risk)
  if (!(arrival > 0)) return
  const floor = (ask * quantity + expenses) / arrival
  const unitPrice = agreedPrice(terms, floor, bid)
  if (!unitPrice) return
  const unitCost = from.plant.unitCost?.[item] ?? from.plant.price[item]
  const embeddedFreight =
    from.plant.embeddedFreight?.[item] ?? from.plant.stockFreight?.[item] ?? 0
  const procurement = unitCost * quantity
  return {
    item,
    quantity,
    unitPrice,
    buyer: to.ownerId,
    seller: from.ownerId,
    cost: procurement + expenses,
    quality: from.plant.quality?.[item] ?? 1,
    procurement,
    goodsCr: from.plant.price[item] * quantity,
    unitCost,
    embeddedFreight,
    upstreamFreightCr: embeddedFreight * quantity,
  }
}

// Only arrivals in the same pass may share this index. A freighter that
// unloads today can take a new contract for home under its original ID.
// Reserve its place in both lists now to preserve fleet summation order.
function cargoDestinations(w: World) {
  const ports: Record<string, string[]> = Object.create(null)
  for (const id of shipIds(w)) {
    const ship = w.ships[id]
    if (!ship) continue
    const target = ship.targetId
    if (target) (ports[target] ??= []).push(id)
    const home = ship.freighter?.home
    if (home && home !== target && ship.route && ship.route.arrive <= w.day)
      (ports[home] ??= []).push(id)
  }
  return ports
}

export type BackhaulBatch = { ports?: ReturnType<typeof cargoDestinations> }

function inbound(w: World, to: Base, batch: BackhaulBatch) {
  const ports = (batch.ports ??= cargoDestinations(w))
  const pending = new Float64Array(products.length)
  for (const id of ports[to.id] ?? []) {
    // Earlier arrivals may have delivered, cancelled or replaced a manifest.
    const other = w.ships[id]
    if (other?.targetId !== to.id) continue
    if (other.contract) pending[other.contract.item] += other.contract.quantity
    if (other.parcels)
      for (const { contract: c } of other.parcels) pending[c.item] += c.quantity
  }
  return pending
}

// On arrival the returning hull and its empty burn are already paid. Tender
// only spare capacity, at the marginal freight cost of a loaded return.
export function loadBackhaul(w: World, ship: Ship, batch: BackhaulBatch = {}) {
  const h = ship.freighter,
    r = ship.route
  if (h?.leg !== 'empty' || !r) return
  const from = w.bases[ship.originId!],
    to = w.bases[ship.targetId!]
  if (
    !open(from) ||
    !open(to) ||
    !canExport(w, from) ||
    to.ownerId !== ship.ownerId
  )
    return
  const owner = w.factions[ship.ownerId]
  const days = r.arrive - r.depart
  const risk = voyageRisk(w, ship)
  // Build the shared index only if there is actually a good to quote.
  let expected: Float64Array | undefined
  let best: { contract: Contract; cost: Goods; net: number } | undefined
  for (let i = 0; i < products.length; i++) {
    if (i === 2 || (i === 3 && to.unmanned)) continue
    if (to.plant.target[i] <= 0 || stock(from, i) <= 0) continue
    const excess = surplus(from, i)
    if (!(excess > 0)) continue
    const made = Math.max(0, to.plant.made[i] - to.plant.used[i])
    if (!(shortage(to, i) > 0) || price(from, i) >= price(to, i)) continue
    const pending = (expected ??= inbound(w, to, batch))
    const need = shortage(to, i, pending[i]) - (made * (r.arrive - w.day)) / 30
    const quantity = Math.min(excess, need, maxQuantity(owner, i, h))
    if (!(quantity > 0)) continue
    const cost = marginalCost(w, ship, from, productSize(i, quantity))
    const manifest = empty()
    if (i < 5) manifest[resources[i]] = quantity
    if (!canLoad(from, manifest, cost, 0.1)) continue
    let expenses = quantity * (0.006 * products[i].volume + 0.0002 * days)
    for (let j = 0; j < 5; j++)
      expenses +=
        cost[resources[j]] * (from.plant.unitCost?.[j] ?? from.plant.price[j])
    const contract = makeContract(
      w,
      from,
      to,
      i,
      quantity,
      expenses,
      days,
      risk,
    )
    if (!contract) continue
    const accepted = quantity * retention(i, days) * (1 - risk)
    const margin = contract.unitPrice * accepted - contract.cost
    if (!(margin > 0)) continue
    // Allocate a share of the prepaid return cost based on hold usage.
    // Cap it at half of the expected surplus and the buyer's bid headroom.
    // Half of the fee is passed on in the negotiated price.
    const bid =
      matchGrade(from, to, i, bidPrice(to, i)) /
      (1 + tariff(w, from.ownerId, to.ownerId, i))
    const fee = Math.max(
      0,
      Math.min(
        h.returnCr * loadRatio(productSize(i, quantity), h),
        margin / 2,
        (bid - contract.unitPrice) * accepted,
      ),
    )
    contract.sharedCr = fee
    contract.cost += fee
    contract.unitPrice += (fee * 0.5) / accepted
    const net = margin - fee * 0.5
    if (net > (best?.net ?? 0)) best = { contract, cost, net }
  }
  if (!best) return
  const { contract, cost } = best,
    { item, quantity } = contract
  contract.materialsCr = resources.reduce(
    (sum, r, i) => sum + cost[r] * from.plant.price[i],
    0,
  )
  load(from, empty(), cost)
  for (let i = 0; i < 5; i++) from.plant.stock[i] = from.stock[resources[i]]
  add(from, item, -quantity)
  consign(from, item, quantity)
  if (item < 5) ship.cargo[resources[item]] = quantity
  ship.freighter = { ...h, leg: 'backhaul', ...productSize(item, quantity) }
  ship.contract = contract
  ship.cost = cost
  ship.freightCr = contract.cost - contract.procurement!
  ship.purpose = products[item].name + 'の復路輸送'
}

// Parcels settle before the main cargo, whose invoice closes the voyage.
export function settleParcels(w: World, s: Ship, success: boolean) {
  const { parcels } = s
  if (!parcels) return
  delete s.parcels
  for (const p of parcels) settle(w, s, p.contract, p, success)
}
export function settleContract(w: World, s: Ship, success: boolean): void {
  const c = s.contract
  if (!c) return
  delete s.contract
  settle(w, s, c, s, success)
}
function settle(
  w: World,
  s: Ship,
  c: Contract,
  order: Pick<Ship, 'agreement'>,
  success: boolean,
) {
  const seller = c.seller ?? s.ownerId
  const from = w.bases[s.originId!],
    to = w.bases[s.targetId!]
  let received = 0
  if (
    success &&
    open(to) &&
    to.ownerId === c.buyer &&
    Number.isFinite(tariff(w, seller, c.buyer, c.item))
  ) {
    const days = s.route ? s.route.arrive - s.route.depart : 0
    // A new duty or a cheaper local process during the voyage can remove
    // the case for substitution. Normal replenishment remains possible.
    let extra = displaced(to, c.item)
    if (
      extra > 0 &&
      processedInput(c.item) &&
      c.unitPrice * (1 + tariff(w, seller, c.buyer, c.item)) >=
        to.plant.productionCost![c.item]
    )
      extra = 0
    const goal = processedInput(c.item)
      ? storeGoal(to, c.item)
      : to.plant.target[c.item]
    received = Math.min(
      c.quantity * retention(c.item, days),
      Math.max(0, goal + extra - stock(to, c.item)),
    )
    add(to, c.item, received)
    if (c.item < 5 && received > 0 && s.route) {
      const flows = (w.flows[s.route.from + '|' + s.route.to] ??= empty())
      flows[resources[c.item]] += received
    }
  }
  const fixed = !!order.agreement
  acceptOrder(w, order, received)
  const limit =
    (to.plant?.price[c.item] ?? 0) / (1 + tariff(w, seller, to.ownerId, c.item))
  bookSale(
    w,
    from,
    to,
    c.item,
    received,
    fixed ? c.unitPrice : Math.min(c.unitPrice, limit),
    c.cost,
    seller,
    c.procurement === undefined ? 0 : c.cost - c.procurement,
    c.upstreamFreightCr,
    c.sharedCr ? { owner: s.ownerId, amount: c.sharedCr } : undefined,
    c.quality ?? 1,
    c.goodsCr ?? c.procurement ?? c.cost,
    // Contracts signed before materials were recorded: charge every expense.
    c.materialsCr ??
      Math.max(0, c.cost - (c.procurement ?? c.cost) - (c.sharedCr ?? 0)),
    c.quantity,
  )
}
