import { loadSlot, offerSlots } from './freightSlots'
import { engineLimit } from './depot'
import { baseIndex } from './baseIndex'
import { exportLimit } from './exportFunds'
import { fundImport, hold, importRoom } from './importFunds'
import { released, shipResale, merchantOffer } from './resale'
import { exportable } from './regionalPolicy'
import { consign } from './sales'
import { departureMix } from './origins'
import { payer, shipGroups, shipIds } from './shipIds'
import { agreement, agreedPrice, placeOrder } from './agreements'
import { requestFreighter } from './shipyard'
import {
  survey,
  handlingRoom,
  reserveHandling,
  recordShipment,
  credit,
  lineKey,
  type SupplyLine,
} from './lines'
import {
  available as idle,
  cargoRoute,
  assignFreighter,
  roundTrip,
  type FreightPlan,
} from './haul'
import { loadRatio, maxQuantity, productSize } from './freighter'
import { retention } from './products'
import { tariff } from './tariff'
import { marketPrices, tradeQuote, type TradeQuote } from './market'
import { canExport } from './stability'
import type { Base, Resource, World, Goods } from './types'
import { resources, empty, resourceNames, YEAR } from './core'
import { canTrade } from './national'
import { launch } from './logistics'
import { canLoad, load } from './shipCosts'
import { surplusRate, shortage, separation } from './strategy'
import type { Route } from '../orbit'

type Offer = { resource: Resource; score: number; quantity: number }

function openPort(w: World, b: Base) {
  return (
    canExport(w, b) &&
    b.kind !== 'station' &&
    b.stock.fuel > b.reserves.fuel * 0.08 &&
    handlingRoom(w, b) > 0
  )
}

// No dispatch or request for a hull occurs during destination ranking.
// Reuse only the origin's available goods, never the bilateral export cap.
function supply(w: World, source: Base, i: number) {
  const r = resources[i]
  if (r === 'energy') return
  const surplus = released(
    w,
    source,
    i,
    source.stock[r] -
      (0.7 + 0.22 * (source.institutions?.risk ?? 0)) * source.reserves[r],
  )
  if (surplus <= 0) return
  const merchant = merchantOffer(w, source, i)
  const producing = surplusRate(source, r)
  if (merchant <= 0 && producing <= 0) return
  return {
    surplus,
    limit: merchant > 0 && producing <= 0 ? merchant : Infinity,
  }
}

type MarketOffer = {
  local: Goods
  remote: Goods
  available: ReturnType<typeof supply>[]
  items: number[]
}

function offer(
  w: World,
  source: Base,
  dest: Base,
  item?: number,
  prepared?: MarketOffer,
  reverse = false,
): Offer | undefined {
  let best = 0, amount = 0
  let resource: Resource | undefined
  // A reciprocal bid shares the two price boards. Available cargo,
  // export limits and tariffs still belong to the actual sending port.
  const local = prepared
    ? reverse ? prepared.remote : prepared.local
    : marketPrices(w, source.bodyId)
  const remote = prepared
    ? reverse ? prepared.local : prepared.remote
    : marketPrices(w, dest.bodyId)
  if (reverse) prepared = undefined
  if (item !== undefined && !resources[item]) return
  const end = prepared ? prepared.items.length : item === undefined ? resources.length : item + 1
  for (let j = item ?? 0; j < end; j++) {
    const i = prepared ? prepared.items[j] : j
    const r = resources[i]
    if (
      r === 'energy' ||
      (r === 'food' && dest.unmanned) ||
      local[r] >= remote[r]
    )
      continue
    const lot = prepared ? prepared.available[i] : supply(w, source, i)
    if (!lot) continue
    const { surplus, limit } = lot
    const deficit = shortage(dest, r)
    if (deficit < 0.04) continue
    // Only a viable spot offer needs to look up the route's contract key.
    if (item === undefined && w.lines?.[lineKey(source, dest, i)]) continue
    const bid = remote[r] / (1 + tariff(w, source.ownerId, dest.ownerId, i))
    if (local[r] >= bid) continue
    const quantity = Math.min(
      limit,
      item === undefined ? exportable(w, source, dest, i, surplus) : surplus,
      0.12 * source.reserves[r],
      Math.min(deficit, 0.16) * dest.reserves[r],
    )
    const score = quantity * (0.25 + deficit * 2) * (bid - local[r])
    if (score > best) {
      best = score
      amount = quantity
      resource = r
    }
  }
  // Only the two shortlisted destinations need physical manifests.
  if (resource) return { resource, score: best, quantity: amount }
}

// Only valid during a run of resource renewals: ships may be appended,
// but there are no arrivals, changes of owner or additional parcels yet.
export function resourceBook() {
  return {
    read: 0,
    leads: [] as Leg[],
    cargo: new Map<string, Goods>(),
    locked: new Map<string, number>(),
    roadRead: 0,
    road: new Map<string, number>(),
  }
}

type Groups = ReturnType<typeof shipGroups>

function inbound(
  w: World, target: Base, r: Resource, groups: Groups, ids: readonly string[],
) {
  let pending = 0
  for (const id of groups ? (groups.bound.get(target.id) ?? []) : ids) {
    const s = w.ships[id]
    if (s && s.targetId === target.id && !s.travel) pending += s.cargo[r]
  }
  return pending
}

function outstanding(w: World, owner: string, groups: Groups, ids: readonly string[]) {
  let locked = 0
  if (w.lastMile)
    for (const load of w.lastMile)
      if (payer(load) === owner) locked += load.contract!.cost
  for (const id of groups ? (groups.owner.get(owner) ?? []) : ids) {
    const s = w.ships[id]
    if (!s || payer(s) !== owner) continue
    locked += s.contract?.cost ?? s.quote?.cost ?? 0
    if (s.parcels) for (const p of s.parcels) locked += p.contract.cost
  }
  // A return leg can reuse the ID, so check the current invoice again.
  if (groups)
    for (const id of groups.sponsored.get(owner) ?? []) {
      const s = w.ships[id]
      if (s?.contract?.relay && payer(s) === owner) locked += s.contract.cost
    }
  return locked
}

export function exposure(
  w: World,
  origin: Base,
  target: Base,
  r: Resource,
  book?: ReturnType<typeof resourceBook>,
  ids = shipIds(w),
) {
  if (!book) {
    const groups = shipGroups(w)
    return {
      pending: inbound(w, target, r, groups, ids),
      locked: outstanding(w, origin.ownerId, groups, ids),
    }
  }
  while (book.read < ids.length) {
    const s = w.ships[ids[book.read++]]
    if (!s) continue
    if (s.targetId && !s.travel) {
      let goods = book.cargo.get(s.targetId)
      if (!goods) book.cargo.set(s.targetId, (goods = empty()))
      for (const item of resources) goods[item] += s.cargo[item]
    }
    const exporter = payer(s)
    let cost = book.locked.get(exporter) ?? 0
    cost += s.contract?.cost ?? s.quote?.cost ?? 0
    if (s.parcels) for (const p of s.parcels) cost += p.contract.cost
    book.locked.set(exporter, cost)
  }
  // Keep last-mile sums separate: this book adds them only after
  // accumulating all ship costs, in the original floating-point order.
  if (w.lastMile)
    while (book.roadRead < w.lastMile.length) {
      const load = w.lastMile[book.roadRead++]
      const exporter = payer(load)
      book.road.set(exporter, (book.road.get(exporter) ?? 0) + load.contract!.cost)
    }
  const pending = book.cargo.get(target.id)?.[r] ?? 0
  const locked = (book.locked.get(origin.ownerId) ?? 0) + (book.road.get(origin.ownerId) ?? 0)
  return { pending, locked }
}

function quote(
  w: World,
  origin: Base,
  target: Base,
  order: Offer,
  book?: ReturnType<typeof resourceBook>,
  convoy?: Route,
) {
  const f = w.factions[origin.ownerId]
  const r = order.resource
  const growth = surplusRate(target, r, false)
  // A strategic reserve can make a full store bid for a spot cargo.
  // It still has no receiving room when it is also a net producer.
  if (growth >= 0 && target.stock[r] >= target.reserves[r]) return
  const route = convoy ? structuredClone(convoy) : cargoRoute(w, origin, target)
  if (!route) return
  const item = resources.indexOf(r)
  const ids = shipIds(w)
  const groups = book ? undefined : shipGroups(w)
  const renewal = book ? exposure(w, origin, target, r, book, ids) : undefined
  const pending = renewal?.pending ?? inbound(w, target, r, groups, ids)
  const room =
    target.reserves[r] -
    target.stock[r] -
    pending -
    growth * (route.arrive - w.day)
  const terms = convoy ? undefined : agreement(w, origin, target, item)
  // A tug carries gangue as well as the recoverable metal. Only the metal
  // crosses the market ledger; the full rock mass occupies the hold.
  const towing = r === 'metal' && origin.deposit?.method === '鉱石曳航'
  const fraction = towing ? origin.deposit!.grade : 1
  let quantity = Math.min(
    terms?.quantity ?? Infinity,
    order.quantity,
    room,
    fraction * maxQuantity(f, item),
  )
  if (quantity <= 0) return
  const manifest = () => productSize(item, towing ? quantity / fraction : quantity)
  let plan = roundTrip(w, origin, target, route, manifest())
  if (!plan) {
    let available = 0
    for (const hull of origin.parked ?? [])
      available = Math.max(available, fraction * maxQuantity(f, item, hull))
    if (available > 0 && available < quantity) {
      quantity = available
      plan = roundTrip(w, origin, target, route, manifest())
    }
    if (!plan) {
      if (!convoy) requestFreighter(w, origin, manifest(), route)
      return
    }
  }
  const { cost } = plan
  const cargo = empty()
  cargo[r] = quantity
  if (!canLoad(origin, cargo, cost)) return
  const projection = tradeQuote(w, origin, route, r, quantity, cost, false)
  projection.cost += plan.crewCr + plan.depotCr
  projection.fuel += plan.depotCr
  projection.wages += plan.crewCr
  const gross = 1 + tariff(w, origin.ownerId, target.ownerId, item)
  const bid = projection.sellPrice / gross
  const accepted = quantity * retention(item, route.arrive - route.depart)
  const floor =
    (projection.cost -
      projection.procurement +
      (projection.localPrice ?? marketPrices(w, origin.bodyId)[r]) * quantity) /
    accepted
  if (!(floor < bid)) return
  projection.sellPrice = agreedPrice(terms, floor, bid)
  const invoice = quantity * projection.sellPrice * gross
  if (
    accepted > exportLimit(origin, item, projection.sellPrice) ||
    invoice > importRoom(w, target)
  )
    return
  projection.revenue = projection.sellPrice * accepted
  projection.net = projection.revenue - projection.cost
  // Avoid turning two negative expected margins into a positive geometric mean.
  if (!(projection.net > 0)) return
  // A spot bid needs the target's inbound cargo to size the shipment.
  // Only a profitable lot needs every invoice financed by its exporter.
  const locked = renewal?.locked ?? outstanding(w, origin.ownerId, groups, ids)
  if (locked + projection.cost > credit(w, origin)) return
  // A later hull request can alter stocks. Snapshot provenance before
  // trying the next leg, but never for a rejected quotation.
  projection.origins = departureMix(origin, item)
  const value =
    projection.net /
    (1 + (route.arrive - w.day) / YEAR + 1.8 * (target.institutions?.risk ?? 0))
  return {
    origin,
    target,
    route,
    cost,
    remaining: order.quantity - quantity,
    order: { resource: r, cargo },
    plan,
    value,
    invoice,
    projection,
  }
}
type Leg = {
  origin: Base
  target: Base
  route: Route
  cost: Goods
  order: { resource: Resource; cargo: Goods }
  remaining: number
  plan: FreightPlan
  value: number
  invoice: number
  projection: TradeQuote
}

function dispatch(w: World, leg: Leg, companion = false) {
  const { origin, target, route, cost, order } = leg
  hold(target, leg.projection, leg.invoice)
  leg.projection.buyer = target.ownerId
  load(origin, order.cargo, cost)
  shipResale(
    w,
    origin,
    resources.indexOf(order.resource),
    order.cargo[order.resource],
  )
  consign(
    origin,
    resources.indexOf(order.resource),
    order.cargo[order.resource],
  )
  const ship = launch(
    w,
    'cargo',
    w.factions[origin.ownerId],
    origin,
    route,
    target.id,
    cost,
  )
  assignFreighter(ship, leg.plan, w)
  ship.trade = true
  ship.quote = leg.projection
  ship.purpose =
    order.resource === 'metal' && origin.deposit?.method === '鉱石曳航'
      ? '鉱石曳航・金属の輸出'
      : resourceNames[order.resource] + 'の輸出'
  ship.cargo = order.cargo
  // The supplemental spot sale has its own quote and escrow. It must
  // neither overwrite the recurring lot nor defer its next sailing.
  if (companion) {
    ship.purpose += '（船団随伴）'
    return ship
  }
  reserveHandling(w, origin)
  reserveHandling(w, target)
  recordShipment(
    w,
    origin,
    target,
    resources.indexOf(order.resource),
    order.cargo[order.resource],
    leg.projection.net,
    leg.plan.returnRoute.arrive - route.depart,
  )
  if (target.kind === 'colony') {
    const item = resources.indexOf(order.resource)
    const key = lineKey(origin, target, item)
    const line = w.lines?.[key]
    if (line && line.last === w.day && line.trips > 1 && leg.projection.net > 0)
      offerSlots(
        w,
        key,
        line,
        origin,
        target,
        ship,
        handlingRoom(w, origin) + 1,
        handlingRoom(w, target) + 1,
      )
    if (w.slots) loadSlot(w, key, leg.projection, origin, target, item)
  }
  placeOrder(
    w,
    origin,
    target,
    resources.indexOf(order.resource),
    order.cargo[order.resource],
    leg.projection.sellPrice,
    ship,
  )
  return ship
}

// Fill only the unsent part of the original bid. A supplementary sale
// competes at spot prices, including export controls, even on a fixed line.
function accompany(
  w: World,
  lead: Leg,
  book?: ReturnType<typeof resourceBook>,
) {
  const { origin, target, route, order, plan } = lead
  let left = lead.remaining
  if (
    !(left > 1e-9) ||
    (origin.parked?.length ?? 0) < 2 ||
    loadRatio(plan.freighter, plan.freighter) < 1 - 1e-9
  )
    return
  const r = order.resource
  const item = resources.indexOf(r)
  const f = w.factions[origin.ownerId]
  const reserve = maxQuantity(f, 4, plan.freighter)
  // Each quote sees earlier loads and expenses. Bound work even at large hubs.
  for (let i = 0; i < 2 && left > 1e-9; i++) {
    if (!origin.parked || origin.parked.length < 2) return
    const bid = offer(w, origin, target, item)
    if (!bid) return
    bid.quantity = Math.min(
      left,
      exportable(w, origin, target, item, bid.quantity),
    )
    if (!(bid.quantity > 1e-9)) return
    const leg = quote(w, origin, target, bid, book, route)
    if (
      !leg ||
      leg.plan.freighter.refuel ||
      !canLoad(origin, leg.order.cargo, leg.cost, 0.1) ||
      origin.stock.fuel - leg.cost.fuel - leg.order.cargo.fuel <
        origin.reserves.fuel * 0.9 + reserve ||
      !origin.parked.some(
        (h) =>
          h.hullId !== leg.plan.freighter.hullId &&
          idle(origin, h) &&
          maxQuantity(f, 4, h) >= reserve &&
          engineLimit(h.engine ?? f.tech.propulsion) >= route.dv,
      )
    )
      return
    if (!fundImport(w, target, leg.invoice, route.arrive)) return
    dispatch(w, leg, true)
    left -= leg.order.cargo[r]
  }
}

// Run after all scheduled resource shipments. Give spare capacity to
// fuel first, while keeping the original ordering within each group.
export function completeResourceConvoys(
  w: World,
  book: ReturnType<typeof resourceBook>,
) {
  for (const leg of book.leads)
    if (leg.order.resource === 'fuel') accompany(w, leg, book)
  for (const leg of book.leads)
    if (leg.order.resource !== 'fuel') accompany(w, leg, book)
  book.leads.length = 0
}

// Filter by comparative advantage, then compare the viable two-way orders on
// actual Lambert schedules. Both manifests and launch expenses must be paid.
function selectExchange(w: World, a: Base, allowSingle: boolean) {
  if (!openPort(w, a)) return
  type Candidate = { b: Base; give: Offer; receive?: Offer; score: number }
  const candidates: Candidate[] = []
  const available: MarketOffer['available'] = []
  let hasSupply = false
  for (let i = 0; i < resources.length; i++) {
    const lot = supply(w, a, i)
    if (lot) hasSupply = true
    available.push(lot)
  }
  if (!hasSupply) return
  const local = marketPrices(w, a.bodyId)
  const markets = new Map<string, MarketOffer>()
  const room = handlingRoom(w, a)
  const period = Math.floor(w.day / (a.kind === 'city' ? 60 : 90))
  const sites = baseIndex(w).all
  for (let k = 0; k < sites.length; k++) {
    const b = sites[k]
    if (a.bodyId === b.bodyId || b.kind === 'station') continue
    // A port outside this period's rotation cannot submit an offer.
    // In particular, avoid pricing a newly founded world just for it.
    if (allowSingle && !survey(w, a, b, period)) continue
    // Prices are common to the entire body. Keep resource order for
    // ties, but never revisit an unprofitable market for every town.
    let prepared = markets.get(b.bodyId)
    if (!prepared) {
      const remote = marketPrices(w, b.bodyId)
      const items: number[] = []
      for (let i = 0; i < resources.length; i++) {
        const r = resources[i]
        if (available[i] && local[r] < remote[r]) items.push(i)
      }
      prepared = { local, remote, available, items }
      markets.set(b.bodyId, prepared)
    }
    if (!prepared.items.length) continue
    const destinationRoom = handlingRoom(w, b)
    if (destinationRoom <= 0) continue
    const give = offer(w, a, b, undefined, prepared)
    if (!give || !canTrade(w, a.ownerId, b.ownerId)) continue
    const receive =
      room >= 2 && destinationRoom >= 2 && openPort(w, b)
        ? offer(w, b, a, undefined, prepared, true)
        : undefined
    if (!receive && !allowSingle) continue
    const score =
      (receive ? Math.sqrt(give.score * receive.score) : give.score * 0.35) /
      (1 +
        0.3 * separation(a.bodyId, b.bodyId) +
        2 * (b.institutions?.risk ?? 0))
    // Only the two leading destinations will request a route. Keep
    // earlier ports first for equal scores, as in a stable descending sort.
    if (candidates.length === 2 && score <= candidates[1].score) continue
    const row = { b, give, receive, score }
    if (candidates.length && score > candidates[0].score) {
      candidates[1] = candidates[0]
      candidates[0] = row
    } else candidates[candidates.length ? 1 : 0] = row
  }
  let best: { first: Leg; second: Leg; value: number } | undefined
  let single: Leg | undefined
  for (const { b, give, receive } of candidates) {
    const first = quote(w, a, b, give)
    if (!first) continue
    if (
      allowSingle &&
      first.value > (single?.value ?? 0) &&
      canLoad(a, first.order.cargo, first.cost, 0.1)
    )
      single = first
    if (!receive) continue
    const second = quote(w, b, a, receive)
    if (!second) continue
    const value = Math.sqrt(first.value * second.value)
    if (value > (best?.value ?? 0)) best = { first, second, value }
  }
  // A later request for a ferry may have purchased a hull quoted above.
  const valid = (leg: Leg) =>
    leg.origin.parked?.some((h) => h.hullId === leg.plan.freighter.hullId) &&
    canLoad(leg.origin, leg.order.cargo, leg.cost)
  if (best && (!valid(best.first) || !valid(best.second))) best = undefined
  if (
    !best &&
    single &&
    valid(single) &&
    canLoad(a, single.order.cargo, single.cost, 0.1)
  ) {
    // A buyer can pay in credits even if it has no competitive return load.
    if (!fundImport(w, single.target, single.invoice, single.route.arrive))
      return
    const outbound = dispatch(w, single)
    accompany(w, single)
    return [outbound] as const
  }
  if (!best) return
  const { first, second } = best
  if (
    !fundImport(w, first.target, first.invoice, first.route.arrive, () =>
      fundImport(w, second.target, second.invoice, second.route.arrive),
    )
  )
    return
  const outbound = dispatch(w, first),
    inbound = dispatch(w, second)
  const fuelFirst = second.order.resource === 'fuel'
  accompany(w, fuelFirst ? second : first)
  accompany(w, fuelFirst ? first : second)
  return [outbound, inbound] as const
}

export function matchExchange(w: World, a: Base) {
  const match = selectExchange(w, a, false)
  return match?.length === 2 ? match : undefined
}

export function exchange(w: World, b: Base) {
  // Stagger spot searches. Scheduled sailings receive a review every period.
  const period = Math.floor(w.day / 30)
  if ((period + Number(b.id.slice(1))) % (b.kind === 'city' ? 2 : 3) === 0)
    selectExchange(w, b, true)
}

export function renewResource(
  w: World,
  line: SupplyLine,
  book?: ReturnType<typeof resourceBook>,
) {
  const a = w.bases[line.from],
    b = w.bases[line.to]
  if (
    !openPort(w, a) ||
    handlingRoom(w, b) <= 0 ||
    !canTrade(w, a.ownerId, b.ownerId)
  )
    return false
  const order = offer(w, a, b, line.item)
  if (!order) return false
  const leg = quote(w, a, b, order, book)
  if (!leg || !canLoad(a, leg.order.cargo, leg.cost, 0.1)) return false
  if (!fundImport(w, leg.target, leg.invoice, leg.route.arrive)) return false
  dispatch(w, leg)
  if (!book) accompany(w, leg)
  else if (leg.remaining > 1e-9) book.leads.push(leg)
  return true
}
