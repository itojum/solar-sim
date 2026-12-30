import type { AgreementPlan, Review } from './monthlyAgreements'
import { writeStore } from './orderBook'
import { collectSpace, dispatchRules, marketSurvey, type SpaceBuyer } from './shippingMarket'
import {
  OpeningManifest,
  departures,
  reviewDocks,
  SpaceBids,
  spaceQueue,
  pilotKits,
} from './commerceWasm'
import { engine as wasm } from '../wasm/engine'
import { sourceRisk } from './sourceRisk'
import { planPilot } from './pilotOrder'
import { rations } from './materialId'
import { roughFreight } from './exports'
import { dockShortage, dockTarget } from './dockParts'
import { rebuildSurplus } from './facilities'
import { withLoanIndex } from './credit'
import {
  connection,
  dispatchConnection,
  relayTotals,
  type Relay,
  type RoadDelivery,
} from './transshipment'
import { exportLimit } from './exportFunds'
import { canImport, importRoom, release } from './importFunds'
import { quoteStop, reserveStop } from './secondPort'
import { OrderBook, type PortOrders } from './orderBook'
import type { PortPlans } from './monthlyPorts'
import { departureMix } from './origins'
import {
  merchantOffer,
  arrivalIndex,
  shipResale,
  planResale,
  shippingEstimate,
  released,
  resaleSpace,
} from './resale'
import { exportable, reviewSupply } from './regionalPolicy'
import { groundMarket } from './ground'
import { baseIndex } from './baseIndex'
import { reviewNow } from './rotation'
import { RankWindow } from './shortlist'
import { payer, shipGroups, shipIds } from './shipIds'
import { planFleets } from './fleetPlan'
import {
  releasePurchase,
  closePurchase,
  fundShipment,
  clearPayment,
  type PaymentTerms,
} from './prepayments'
import { consign } from './sales'
import { localFaction, localTech } from './localTech'
import { efficiencyGrade } from '../data/efficiency'
import { engineLimit, hold, fillDepot, onboard } from './depot'
import {
  agreementForKey,
  agreedPrice,
  placeOrder,
  acceptOrder,
  auctionAgreements,
  type LocalQueue,
  ordersByPort,
  lockDeposits,
  type Agreement,
} from './agreements'
import {
  relativeGrade,
  price,
  open,
  stock,
  shippingSurplus,
  surplus,
  shortage,
  shortageAt,
  askPrice,
  bidPrice,
  type Port,
  displaced,
  processedInput,
  storeGoal,
} from './portQuotes'
import { loadSlot, offerSlots, settleSlot, type Ticket } from './freightSlots'
import { completeResourceConvoys, renewResource, resourceBook } from './trade'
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
import {
  available as hullAvailable,
  cargoRoute,
  assignFreighter,
  roundTrip,
  marginalCost,
  outboundLabor,
} from './haul'
import { hulls, loadRatio, maxQuantity, productSize } from './freighter'
import { tariff } from './tariff'
import { bookSale, openSalesPorts, withDealFeed } from './accounts'
import { empty, resources, YEAR, START_DAY } from './core'
import { launch } from './logistics'
import { products, retention } from './products'
import { canLoad, combine, costForLeg, load } from './shipCosts'
import { canExport } from './stability'
import { separation } from './strategy'
import type { Base, Goods, Ship, World } from './types'
import { voyageInputs, voyageRisk } from './voyage'

export type Contract = {
  ticket?: Ticket
  pilot?: { product: number; since: number }
  segregated?: boolean
  manifest?: import('./ownerStock').Manifest
  relay?: Relay
  purchase?: {
    stored?: import('./warehouse').OreLot
    value: number
    quantity: number
    borrowed: number
    day: number
    rate: number
  }
  loadedDay?: number
  payment?: PaymentTerms
  prepaid?: number
  resale?: boolean
  dockBid?: number
  importCr?: number
  escrow?: number
  origins?: Record<string, number>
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
export type Parcel = {
  stop?: { targetId: string; route: import('../orbit').Route }
  contract: Contract
  agreement?: Ship['agreement']
}

export type Waiting = {
  offer: Offer
  line?: SupplyLine
  // Share of the smallest hull
  filled: number
  days: number
}
type Offer = {
  pilot?: Contract['pilot']
  // Next direct departure to inspect for the remainder of this order.
  convoy?: {
    next: number
    dock: boolean
    remainder: boolean
    renewal?: Agreement
  }
  dockBid?: number
  // A competing ground quote, inclusive of delivery, quality and customs.
  maxLanded?: number
  resale?: { quantity: number; bid: number; outlet: string }
  from: Port
  to: Port
  item: number
  quantity: number
  score: number
}

export type Candidate = {
  offer: Offer
  ask: number
  gross: number
  estimate: number
}
export type Leg = {
  quantity: number
  landed: number
  bids: Candidate[]
}

function add(b: Port, i: number, delta: number) {
  const next = stock(b, i) + delta
  b.plant.stock[i] = next
  if (i < 5) b.stock[resources[i]] = next
}

// Do not pay the price of a higher grade for lower performance.
// Unadjusted bids remain an upper bound for early exits in the auction.
function matchGrade(from: Port, to: Port, i: number, bid: number) {
  return bid * Math.min(1, relativeGrade(from, to, i))
}

// Only a real shortage at the yard can justify a premium. The port and
// dock hold separate stores. Incoming lots already cover part of the gap.
function dockGap(to: Port, i: number, pending = 0) {
  return dockShortage(to, i) - stock(to, i) - pending
}
function reviewDock(to: Port, day: number, pending?: Float64Array) {
  const p = to.plant
  if (!p.dockWait && !to.facilities[5]) return
  for (let i = 34; i <= 36; i++) {
    const cargo = pending?.[i] ?? 0
    if (
      p.target[i] > 0 &&
      dockGap(to, i, cargo) > 0 &&
      shortage(to, i, cargo) > 0
    )
      (p.dockWait ??= {})[i] ??= day
    else if (p.dockWait?.[i] !== undefined) delete p.dockWait[i]
  }
}

// Never lift the port's own selling price or pay a quality premium.
// The third monthly review allows 10% more, growing to twice the local bid.
export function dockCeiling(
  w: World,
  to: Port,
  i: number,
  pending: number,
  bid: number,
) {
  const since = to.plant.dockWait?.[i]
  if (since === undefined || w.day - since < 60 || dockGap(to, i, pending) <= 0)
    return bid
  const normal =
    bid * Math.min(2, 1 + 0.1 * (Math.floor((w.day - since) / 30) - 1))
  const prospect = to.yardActivity?.prospect
  if (
    !prospect ||
    w.day - prospect.day > 90 ||
    i < 34 ||
    i > 36 ||
    to.businesses?.造船所?.state !== '閉鎖' ||
    to.facilities[5]?.level
  )
    return normal
  // Allocate one third of the opportunity to each specialist part. Even
  // partial deliveries price against the original bill, not the shrinking
  // gap; the unused share of an already available part is never recycled.
  const extra = rebuildSurplus(
    to,
    w.factions[to.ownerId],
    prospect.asset,
    prospect.months,
  )
  return normal + extra / (3 * dockTarget(to, i))
}
function deliveredBid(
  w: World,
  from: Port,
  to: Port,
  i: number,
  ask: number,
  bid: number,
  cap: number,
  gross = 1 + tariff(w, from.ownerId, to.ownerId, i),
) {
  if (relativeGrade(from, to, i) < 1) return bid
  if (!Number.isFinite(gross)) return bid
  const landed = (ask + roughFreight(from.bodyId, to.bodyId, i)) * gross
  return landed > bid ? Math.min(cap, landed * 1.1) : bid
}

// Bound trajectory searches by port capacity. A port may supply more than one item without ordering it twice.
export function commerce(w: World, cycle = 1, plans?: PortPlans, agreements?: AgreementPlan) {
  for (const b of baseIndex(w).all) fillDepot(w, b)
  reviewSupply(w)
  const review = agreements?.consume(w)
  const ground = auctionAgreements(w, review)
  const orders = OrderBook.begin(w)
  const locked = withDealFeed(w, () =>
    withLoanIndex(() => {
      try {
        return clearMarket(w, ground, cycle, orders, plans, review)
      } finally {
        orders.finishOpening()
      }
    }),
  )
  ordersByPort(w, locked, review)
  planFleets(w)
  return orders
}
const convoyItems = [34, 35, 36]
for (let i = 5; i < products.length; i++)
  if (i < 34 || i > 36) convoyItems.push(i)
const convoyRank = new Uint8Array(products.length)
for (let i = 0; i < convoyItems.length; i++) convoyRank[convoyItems[i]] = i

function clearMarket(
  w: World,
  ground: Agreement[] | LocalQueue,
  cycle: number,
  orders: OrderBook,
  plans?: PortPlans,
  review?: Review,
) {
  const ports: Port[] = []
  const sellers: Port[] = []
  const incoming = new Map<string, Float64Array>()
  const locked = new Map<string, number>()
  const reserved = new Map<string, number>()
  let opening = wasm?.world ? new OpeningManifest() : undefined
  function pendingResale(
    id: string,
    owner: string,
    item: number,
    quantity: number,
    amount: number,
  ) {
    lock(owner, amount)
    if (opening) return opening.reserve(id, item, quantity)
    reserved.set(id, (reserved.get(id) ?? 0) + resaleSpace(item, quantity))
  }
  const loading = new Map() as Loading
  const hullsDue: IncomingHulls = new Map()
  const due = reviewLines(w)
  clearQuays(w)
  let book: ReturnType<typeof resourceBook> | undefined
  for (const l of due)
    if (l.item < 5 && !renewResource(w, l, (book ??= resourceBook())))
      defer(w, l)
  if (book) completeResourceConvoys(w, book)
  function lock(owner: string, cost: number) {
    if (opening) return opening.lock(owner, cost)
    locked.set(owner, (locked.get(owner) ?? 0) + cost)
  }
  lockDeposits(w, lock)
  const expect = (port: string, item: number, quantity: number) => {
    if (opening) return opening.expect(port, item, quantity)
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
    if (s.quote) {
      lock(s.ownerId, s.quote.cost)
      if (s.targetId)
        expect(
          s.targetId,
          resources.indexOf(s.quote.resource),
          s.quote.quantity,
        )
    }
    if (!s.targetId) continue
    if (s.route && s.route.depart >= w.day) board(loading, s)
    if (s.contract) {
      expect(s.targetId, s.contract.item, s.contract.quantity)
      lock(payer(s), s.contract.cost)
      const c = s.contract
      if (c.prepaid) lock(c.buyer, c.prepaid)
      if (c.resale)
        pendingResale(s.targetId, c.buyer, c.item, c.quantity, c.importCr ?? 0)
    }
    if (s.parcels)
      for (const { contract: c, stop } of s.parcels) {
        const target = stop?.targetId ?? s.targetId
        expect(target, c.item, c.quantity)
        lock(s.ownerId, c.cost)
        if (c.prepaid) lock(c.buyer, c.prepaid)
        if (c.resale)
          pendingResale(target, c.buyer, c.item, c.quantity, c.importCr ?? 0)
      }
  }
  for (const s of w.lastMile ?? []) {
    const c = s.contract!
    expect(s.targetId!, c.item, c.quantity)
    lock(payer(s), c.cost)
    if (c.prepaid) lock(c.buyer, c.prepaid)
  }
  for (const load of w.ground?.transit ?? [])
    for (const parcel of load.items) {
      expect(load.to, parcel.item, parcel.quantity)
      if (parcel.resale)
        pendingResale(
          load.to,
          load.buyer,
          parcel.item,
          parcel.quantity,
          parcel.invoice,
        )
      else lock(load.buyer, parcel.invoice)
    }
  opening?.close(locked, reserved, incoming)
  opening = undefined
  for (const b of baseIndex(w).all) {
    if (!open(b)) {
      if (b.plant?.dockWait) b.plant.dockWait = undefined
      continue
    }
    if (!wasm?.world && b.kind === 'colony')
      reviewDock(b, w.day, incoming.get(b.id))
    ports.push(b)
    if (canExport(w, b)) sellers.push(b)
  }
  openSalesPorts(w, ports, orders)
  orders.prepare(ports)
  if (wasm?.world) reviewDocks(w.day, ports, orders, incoming)
  const attempted = new Set<string>()
  // Ports without a hull at the quay ask the yards for a few cargoes a month.
  // Every further quote would only search trajectories no ship can fly.
  const asked = new Map<string, number>()
  // Installed capacity is fixed during this clearing. A booking changes
  // the used slots immediately, so read the handling counter on every bid.
  const capacities = new Map<Port, number>()
  function capacity(b: Port) {
    let n = capacities.get(b)
    if (n === undefined) capacities.set(b, (n = berths(b)))
    return n
  }
  const available = (b: Port) => handlingRoom(w, b, capacity(b))
  const requests = wasm?.world ? new Map<Port, number>() : undefined
  const stranded = (b: Port) =>
    !b.parked?.length &&
    (asked.get(b.id) ?? 0) >=
      (requests?.get(b) ?? Math.max(1, Math.floor(capacity(b) / 4)))
  const quays = new Map<string, Waiting[]>()
  // Revisit only the unfilled part of successful direct orders, after
  // ordinary bookings. A renewal must never spend a deposit twice.
  type Remainder = { quantity: number; renewal?: Agreement }
  const remainders = new Map<string, Map<number, Remainder>>()
  const send = (offer: Offer, line?: SupplyLine, sailing = false) => {
    const { from, to, item } = offer
    const route = routeKey(from, to)
    if (stranded(from) && !loading.has(route)) return false
    const key = lineKey(from, to, item)
    if (
      (attempted.has(key) &&
        !sailing &&
        !offer.convoy?.next &&
        !offer.convoy?.remainder) ||
      (!offer.convoy && (available(from) <= 0 || available(to) <= 0))
    )
      return false
    const terms = agreementForKey(w, key)
    // This gate only asks whether the desk has any room. Its own cash
    // is a lower bound, so skip pricing bank credit on a funded account.
    // Actual commitments still check the live balance and required amount.
    if (!terms?.deposit) {
      const funded = !wasm?.world && (to.merchants ?? 0) > 0
      if (!(funded ? canImport(w, to) : importRoom(w, to, orders.at(to).funding))) return false
    }
    // The short-haul comparison has stricter price and arrival conditions.
    // Only a booking there rules out a later ordinary export.
    if (offer.maxLanded === undefined) attempted.add(key)
    const pending = incoming.get(to.id)?.[item] ?? 0
    let budget = credit(w, from) - (locked.get(from.ownerId) ?? 0)
    if (!(budget > 0)) return false
    if (offer.resale || offer.maxLanded !== undefined) {
      const cash = credit(w, to) - (locked.get(to.ownerId) ?? 0)
      const ceiling =
        offer.resale?.bid ?? offer.maxLanded! * relativeGrade(from, to, item)
      // A domestic leg draws on the same credit line on both sides.
      const allowance = from.ownerId === to.ownerId ? cash / 2 : cash
      offer.quantity = Math.min(offer.quantity, allowance / ceiling)
      if (from.ownerId === to.ownerId) budget -= offer.quantity * ceiling
      if (!(offer.quantity > 0)) return false
    }
    const prior = terms?.deposit ?? 0
    const firstPass = !offer.convoy?.next
    // No stock changes between inspecting a shared hold and trying a
    // new departure. A successful loading ends this search immediately.
    // A convoy can renew an old agreement, never one opened by its lead.
    const renewal = offer.convoy ? offer.convoy.renewal : terms
    const free = shippingStock(w, from, item)
    const limit = renewal ? free : exportable(w, from, to, item, free)
    // Convoys still advance their cursor over unusable departures.
    // A failed search also counts toward the port's shipyard request cap.
    const result =
      (limit > 0 || !!wasm?.world || !!offer.convoy) &&
      (joinVoyage(w, offer, pending, budget, loading.get(route), renewal, limit) ||
        (firstPass &&
          shipOrder(w, offer, pending, budget, loading, sailing, hullsDue, renewal, limit)))
    if (result && 'filled' in result) {
      const waiting = quays.get(route)
      const cargo = { offer, line, ...result }
      if (waiting) waiting.push(cargo)
      else quays.set(route, [cargo])
      return true
    }
    if (!result) {
      if (!offer.convoy && !from.parked?.length)
        asked.set(from.id, (asked.get(from.id) ?? 0) + 1)
      return false
    }
    if (w.slots) loadSlot(w, key, result, from, to, item)
    if (offer.maxLanded !== undefined) attempted.add(key)
    if (result.prepaid && offer.maxLanded === undefined)
      lock(to.ownerId, result.prepaid - prior)
    lock(from.ownerId, result.cost)
    if (result.resale)
      pendingResale(
        to.id,
        to.ownerId,
        item,
        result.quantity,
        result.importCr ?? 0,
      )
    else if (offer.maxLanded !== undefined)
      lock(
        to.ownerId,
        result.quantity *
          result.unitPrice *
          (1 + tariff(w, from.ownerId, to.ownerId, item)),
      )
    expect(to.id, item, result.quantity)
    if (offer.convoy) offer.quantity -= result.quantity
    else {
      reserveHandling(w, from)
      reserveHandling(w, to)
      if (
        !offer.resale &&
        offer.maxLanded === undefined &&
        !result.relay &&
        !offer.dockBid &&
        loading.has(route)
      ) {
        const left =
          Math.min(terms?.quantity ?? Infinity, offer.quantity) -
          result.quantity
        if (left > 1e-9) {
          let rest = remainders.get(route)
          if (!rest) remainders.set(route, (rest = new Map()))
          rest.set(item, { quantity: left, renewal: terms })
        }
      }
    }
    return true
  }
  // Earlier voyages may still consume the seller's stock, fuel or a berth.
  // All other eligibility and retry terms are fixed for this closing.
  const renewals = wasm?.world ? routeTerms(w, due) : undefined
  let position = 1
  for (const l of due) {
    if (l.item < 5) continue
    const from = w.bases[l.from],
      to = w.bases[l.to],
      item = l.item
    const k = position
    position += 14
    if (
      open(from) &&
      open(to) &&
      (renewals
        ? renewals[k + 10] && stock(to, item) < renewals[k + 11]
        : lineDemand(to, item) > 0 &&
          bidPrice(to, item) >
            askPrice(from, item) *
              (1 + tariff(w, from.ownerId, to.ownerId, item))) &&
      canExport(w, from) &&
      shippingStock(w, from, item) > 0 &&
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
    if (!renewals) defer(w, l)
    else if (w.lines?.[lineKey(from, to, item)] === l) {
      l.misses = renewals[k + 12]
      l.next = renewals[k + 13]
    }
  }
  if (wasm?.world) orders.refresh(ports)
  else orders.startOpening(ports, plans)
  const resaleOrders = planResale(w, ports, incoming, locked, reserved, orders)
  if (
    !quays.size &&
    ports.every((b) => !b.ring && b.bodyId === ports[0].bodyId)
  ) {
    groundMarket(w, ground, incoming, locked, resaleOrders, undefined, orders, undefined, undefined, review)
    return locked
  }
  const options: Candidate[][] = []
  let kits: Map<Port, Map<number, Leg>> | undefined
  let delayed: Set<Candidate[]> | undefined
  // Freight estimates only order competing suppliers. Even a sole supplier
  // still needs a real voyage, the same search slot and an accepted invoice.
  const premium = sourceRisk(w)
  function rank(candidates: Candidate[]) {
    if (candidates.length < 2) return
    for (const c of candidates) {
      const { from, to, item } = c.offer
      c.estimate = shippingEstimate(w, from, to, item, c.ask, c.gross)
    }
    candidates.sort(
      (a, b) =>
        a.estimate - b.estimate ||
        b.offer.score - a.offer.score ||
        (a.offer.from.id < b.offer.from.id ? -1 : 1),
    )
    const first = candidates[0]
    if (candidates[1].estimate > first.estimate * 1.08) return
    const { from, to, item } = first.offer
    const risk = premium(to, from.ownerId, item)
    if (!risk) return
    for (let k = 1; k < candidates.length; k++) {
      const next = candidates[k]
      if (next.estimate > first.estimate * (1 + risk)) break
      if (
        next.offer.from.ownerId === from.ownerId ||
        next.offer.from.bodyId !== from.bodyId
      )
        continue
      for (let j = k; j > 0; j--) candidates[j] = candidates[j - 1]
      candidates[0] = next
      break
    }
  }
  // Dispatch always rechecks docking room. A cheaper direct flight may
  // already have claimed space while competing with a ground bid.
  const room = new Set<Port>()
  if (!requests)
    for (const port of ports) if (available(port) > 0) room.add(port)
  // Reuse the same seller list for competing bids and residual orders.
  // Existing lines and local sales remain monthly. Advance the distant
  // survey clock once per review to avoid aliasing with a 2/3-month cycle.
  const period = Math.floor(w.day / (30 * cycle))
  const reviewDay =
    START_DAY + 30 * Math.floor((w.day - START_DAY) / (30 * cycle))
  type Seller = {
    row: PortOrders
    from: Port
    ask: number
    free?: number
    domestic?: number
    foreign?: number
    // A survey depends on the ordered port pair and month, not the product.
    surveyed: Map<Port, boolean>
  }
  // Snapshot eligible sellers before ground matching. A port with no
  // handling room cannot enter either list until the following clearing.
  // Keep insertion order for equal prices and track single-surface books
  // during the same pass to skip unnecessary trajectory comparisons.
  const offersByItem = products.map((): Seller[] => [])
  const direct = products.map((): Seller[] => [])
  const singleSurface: (string | undefined)[] = []
  const surveyBook = requests
    ? marketSurvey(
        w,
        cycle,
        ports,
        sellers,
        orders,
        available,
        capacity,
        shippingStock,
        offersByItem,
        direct,
        singleSurface,
        requests,
      )
    : undefined
  if (!surveyBook) {
    // No receipts are posted until ground matching starts. Use the
    // same journal index for all sellers, including those without cargo.
    const receipts = arrivalIndex(w).orders
    for (const from of sellers) {
      if (!room.has(from)) continue
      const quote: Seller = {
        row: orders.at(from),
        from,
        ask: 0,
        free: undefined,
        surveyed: new Map(),
      }
      const arrived = receipts.get(from.id)
      for (let i = 5; i < products.length; i++) {
        const held = quote.row.onHand(i)
        if (!(held > 0 &&
          shippingStock(w, from, i, quote.row, held, arrived?.[i] ?? 0) > 0)) continue
        offersByItem[i].push(quote)
        if (!from.parked?.length) continue
        if (!direct[i].length && !from.ring) singleSurface[i] = from.bodyId
        else if (from.ring || singleSurface[i] !== from.bodyId)
          singleSurface[i] = undefined
        direct[i].push(quote)
      }
    }
  }
  const searches = new Map<string, number>()
  const candidatesForGround: Candidate[] = []
  const exhausted = (b: Port) => (searches.get(b.id) ?? 0) >= 2 * available(b)
  const reviewing =
    surveyBook ??
    new Set(ports.filter((to) => room.has(to) && reviewNow(to, w.day, cycle)))
  // A surface auction shares the same possible off-world origins.
  const hasFlight = (body: string, i: number) =>
    direct[i].length > 0 && singleSurface[i] !== body
  const trySpace = (
    to: Port,
    i: number,
    quantity: number,
    maxLanded: number,
  ) => {
    if (!reviewing.has(to) || exhausted(to)) return 0
    const bid = orders.at(to).bid(i)
    const candidates = candidatesForGround
    candidates.length = 0
    const suppliers = direct[i]
    for (let j = 0; j < suppliers.length; j++) {
      const quote = suppliers[j]
      const from = quote.from
      if (from.bodyId === to.bodyId && !from.ring && !to.ring) continue
      if (!from.parked?.length) continue
      // The route's review date does not depend on the product, quality
      // or tariff. Reject an off-cycle pair before quoting any of them.
      let due = quote.surveyed.get(to)
      if (due === undefined) {
        due = survey(w, from, to, period)
        quote.surveyed.set(to, due)
      }
      if (!due) continue
      const ask = quote.row.ask(i)
      const grade = relativeGrade(from, to, i)
      if (ask >= Math.min(maxLanded * grade, bid) || available(from) <= 0)
        continue
      // Only a guaranteed lower bound may rule out a route. The negotiated
      // spot price is midway between the delivered floor and the buyer's bid.
      const gross = 1 + tariff(w, from.ownerId, to.ownerId, i)
      if (
        !grade ||
        (ask * gross + bid * Math.min(1, grade)) / (2 * grade) >= maxLanded
      )
        continue
      const key = lineKey(from, to, i)
      if (w.lines?.[key] || attempted.has(key) || agreementForKey(w, key))
        continue
      if (!(exportable(w, from, to, i, shippingStock(w, from, i, quote.row)) > 0))
        continue
      candidates.push({
        offer: { from, to, item: i, quantity, score: 0, maxLanded },
        ask,
        gross,
        estimate: 0,
      })
    }
    if (!candidates.length) return 0
    rank(candidates)
    const pending = incoming.get(to.id)?.[i] ?? 0
    for (const { offer } of candidates) {
      const tries = searches.get(to.id) ?? 0
      if (tries >= 2 * available(to)) break
      searches.set(to.id, tries + 1)
      if (send(offer, undefined, true))
        return Math.max(0, (incoming.get(to.id)?.[i] ?? 0) - pending)
    }
    return 0
  }
  const unmet = groundMarket(
    w,
    ground,
    incoming,
    locked,
    resaleOrders,
    trySpace,
    orders,
    hasFlight,
    premium,
    review,
  )
  // Give the spot market its own bounded search. Successful bookings
  // still consume handling slots and are included in incoming quantities.
  searches.clear()
  const range = new RankWindow()
  const buyers: SpaceBuyer[] = []
  for (const to of reviewing) {
    if (exhausted(to)) continue
    buyers.push({
      to,
      row: orders.at(to),
      manifest: incoming.get(to.id),
      remaining: unmet.get(to),
      resale: resaleOrders.get(to),
    })
  }
  const spot = wasm?.world ? new SpaceBids(w, ports, premium) : undefined
  function publish(candidates: Candidate[], dock: boolean) {
    options.push(candidates)
    const best = candidates[0]
    const { to, item: i, resale } = best.offer
    const pilot = to.plant.pilotOrder
    if (pilot && !resale && pilot.inputs.some(([j]) => i === j)) {
      kits ??= new Map()
      let quotes = kits.get(to)
      if (!quotes) kits.set(to, (quotes = new Map()))
      quotes.set(i, {
        quantity: best.offer.quantity,
        landed:
          spot || candidates.length > 1
            ? best.estimate
            : shippingEstimate(w, best.offer.from, to, i, best.ask, best.gross),
        bids: candidates,
      })
    }
    if (dock) (delayed ??= new Set()).add(candidates)
  }
  function collectBids(i: number, asks: Seller[]) {
    // No flight between two surface ports on the same body. If any
    // other supplier exists, keep the complete ranking for shortlist.
    const body = asks[0].from.bodyId
    const local = asks.every(({ from }) => from.bodyId === body && !from.ring)
    let ranked = false
    for (const { to, row, manifest, remaining, resale } of buyers) {
      if (local && !to.ring && to.bodyId === body) continue
      const merchant = resale?.get(i)
      if (!merchant && (to.plant.target[i] <= 0 || remaining?.[i] === 0))
        continue
      const pending = manifest?.[i] ?? 0
      const need = merchant
        ? merchant.quantity
        : Math.min(remaining?.[i] ?? Infinity, row.wanted(i, pending))
      if (!(need > 0)) continue
      // Stock stays fixed while collecting candidates. Rank only once,
      // on the first residual order that could require a flight.
      if (!ranked) {
        for (const quote of asks) {
          quote.ask = quote.row.ask(i)
          quote.free = quote.domestic = quote.foreign = undefined
        }
        asks.sort((a, b) => a.ask - b.ask)
        ranked = true
      }
      const localBid = merchant?.bid ?? row.bid(i)
      const cap =
        merchant || i < 34 || i > 36 || !to.plant.dockWait
          ? localBid
          : dockCeiling(w, to, i, pending, localBid)
      if (asks[0].ask >= cap) continue
      const localGap = Math.max(
        0,
        (to.plant.forecast?.[i] ?? 0) - (to.plant.available?.[i] ?? 0),
      )
      let candidates: Candidate[] | undefined
      range.select(asks.length, reviewDay, to.id)
      for (let pos = 0; pos < range.count; pos++) {
        const quote = asks[range.index(pos)]
        const { from, ask, surveyed } = quote
        if (ask >= cap) break
        if (
          from === to ||
          from.id === merchant?.outlet ||
          (from.bodyId === to.bodyId && !from.ring && !to.ring)
        )
          continue
        let due = surveyed.get(to)
        if (due === undefined) {
          due = survey(w, from, to, period)
          surveyed.set(to, due)
        }
        if (!due) continue
        const gross = 1 + tariff(w, from.ownerId, to.ownerId, i)
        const bid =
          cap > localBid
            ? deliveredBid(w, from, to, i, ask, localBid, cap, gross)
            : localBid
        const netBid = matchGrade(from, to, i, bid) / gross
        if (!(netBid > ask)) continue
        // During collection exportable() distinguishes buyers only by
        // nationality. Reuse the two limits until the next item. Actual
        // dispatch always rechecks stock after earlier orders have shipped.
        const market = from.ownerId === to.ownerId ? 'domestic' : 'foreign'
        const limit = (quote[market] ??= Math.min(
          exportable(
            w,
            from,
            to,
            i,
            (quote.free ??= shippingStock(w, from, i, quote.row)),
          ),
          maxQuantity(w.factions[from.ownerId], i),
        ))
        const quantity = Math.min(need, limit)
        if (!(quantity > 0)) continue
        // Form a directional route key only after price, stock and
        // capacity allow a bid. This pass does not dispatch cargo.
        const key = lineKey(from, to, i)
        if (w.lines?.[key] || attempted.has(key)) continue
        // On interplanetary bids prioritize reliable specialist supply when
        // the receiving port cannot cover orders with installed capacity.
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
        const offer = {
          from,
          to,
          item: i,
          quantity,
          score: value,
          resale: merchant,
          dockBid: bid > localBid ? bid : undefined,
        }
        ;(candidates ??= []).push({ offer, ask, gross, estimate: 0 })
      }
      if (candidates) {
        rank(candidates)
        publish(candidates, cap > localBid)
      }
    }
  }
  if (spot) {
    orders.refresh(ports, 5)
    collectSpace(
      w,
      ports,
      buyers,
      offersByItem,
      period,
      reviewDay,
      attempted,
      shippingStock,
      dockCeiling,
      spot,
    )
    spot.finish(publish)
  } else {
    for (let i = 5; i < products.length; i++)
      if (offersByItem[i].length) collectBids(i, offersByItem[i])
  }
  // Keep the normal invoices, manifests and capacity checks. Pull the
  // complementary lots together in the spot queue only when all have quotes.
  let priority: Map<Candidate[], number> | undefined
  if (spot) {
    pilotKits(w, buyers, incoming, kits)
    priority = spaceQueue(options, delayed)
  } else {
    let bundled = false
    for (const { to, row } of buyers) {
      const pilot = to.plant.pilotOrder
      if (!pilot) continue
      const quotes = kits?.get(to)
      const legs = planPilot(
        to,
        pilot,
        w.day,
        incoming.get(to.id),
        quotes,
        importRoom(w, to, row.funding),
      )
      if (!legs || !quotes) continue
      if (legs.length > 1) bundled = true
      const tag = { product: pilot.product, since: pilot.since! }
      for (const i of legs)
        for (const { offer } of quotes.get(i)!.bids) offer.pilot = tag
    }
    options.sort((a, b) => b[0].offer.score - a[0].offer.score)
    if (bundled) {
      // Preserve every earlier life-support slot. Only bundle ordinary orders
      // within the same stretch of the queue, at the first leg's position.
      const groups = new Map<Contract['pilot'], Candidate[][]>()
      const queue: (Candidate[] | Candidate[][])[] = []
      for (const bids of options) {
        const { pilot, item } = bids[0].offer
        if (item === 5 || item === 27 || item === 28 || item === rations)
          groups.clear()
        if (!pilot) {
          queue.push(bids)
          continue
        }
        const group = groups.get(pilot)
        if (group) group.push(bids)
        else {
          const entry = [bids]
          queue.push(entry)
          groups.set(pilot, entry)
        }
      }
      let pos = 0
      for (const entry of queue) {
        if (Array.isArray(entry[0])) {
          for (const bids of entry as Candidate[][]) options[pos++] = bids
        } else options[pos++] = entry as Candidate[]
      }
    }
  }
  const rules =
    priority && options.length
      ? dispatchRules(options, priority, available)
      : undefined
  if (delayed) {
    // One ready supplier per competing dock. Keep earlier life-support
    // offers in place, including their claims on the sending port.
    const ahead = new Map<Port, number>()
    const protectedPorts = new Set<Port>()
    for (const bids of options) {
      const { offer } = bids[0]
      const { from, to, item } = offer
      if (
        !priority &&
        (item === 5 || item === 27 || item === 28 || item === rations)
      ) {
        protectedPorts.add(to)
        for (const b of bids) protectedPorts.add(b.offer.from)
      }
      const count = priority ? (priority.get(bids) ?? -1) : (ahead.get(to) ?? 0)
      if (delayed.has(bids)) {
        const slots = handlingRoom(w, to)
        if (
          slots > 0 &&
          (rules
            ? (rules.ceiling.get(bids) ?? -1) >= slots &&
              !!from.parked?.length &&
              available(from) > 0
            : count >= slots &&
              !protectedPorts.has(to) &&
              !protectedPorts.has(from) &&
              !to.criticalMonths &&
              from.parked?.length &&
              handlingRoom(w, from) > 0)
        ) {
          // Only a booking consumes room. A failed or queued attempt may
          // still join a later departure without a second route search.
          const before = incoming.get(to.id)?.[item] ?? 0
          if (send(offer)) bids.length = 0
          else bids.shift()
          if ((incoming.get(to.id)?.[item] ?? 0) === before)
            attempted.delete(lineKey(from, to, item))
        }
        if (!priority) protectedPorts.add(to)
      }
      if (!priority) ahead.set(to, count + 1)
    }
  }
  // All quotes are direct. If the first ship is too dear or already
  // taken, try the next candidate within the same handling/search budget.
  for (const bids of options)
    for (const { offer } of bids) {
      const id = offer.to.id
      const tries = searches.get(id) ?? 0
      if (
        rules
          ? available(offer.to) < rules.required[tries]
          : tries >= 2 * available(offer.to)
      )
        break
      if (
        available(offer.from) <= 0 ||
        (stranded(offer.from) && !loading.has(routeKey(offer.from, offer.to)))
      )
        continue
      searches.set(id, tries + 1)
      if (send(offer)) break
    }
  const sailings = wasm?.world ? departures(w, quays) : undefined
  for (const [route, cargoes] of quays) {
    const plan = sailings?.get(route)
    // Urgent or bulky cargo may have opened a ship for the route meanwhile.
    const company = loading.has(route)
    const ready = plan
      ? plan.ready || company
      : sails(
          w,
          route,
          cargoes.reduce((n, c) => n + c.filled, 0),
          cargoes[0].days,
          company,
        )
    if (plan) {
      if (ready) {
        if (w.quays) delete w.quays[route]
      } else (w.quays ??= {})[route] ??= w.day
    }
    if (ready) {
      // The largest consignment decides which hull is taken.
      const queue = plan?.sorted ?? cargoes.sort((a, b) => b.filled - a.filled)
      for (const { offer, line } of queue)
        if (!send(offer, line, true) && line) defer(w, line)
    } else for (const { line } of cargoes) if (line) postpone(w, line)
  }
  fillConvoys()
  return locked

  function fillConvoys() {
    // Full ports disappeared from the seller and buyer lists before ranking.
    // Reuse only actual departures, including those opened by waiting cargo.
    // Loading also indexes recent ships by origin alone, so skip those entries.
    // Snapshot independent departures together. Once either endpoint
    // reappears, settle the earlier orders first so the next batch sees
    // current incoming amounts, fuel cover and inventories.
    const endpoints = new Set<Base>()
    const rows: number[] = []
    const pendingOrders: { order: Offer; ships: Ship[] }[] = []
    function settleConvoys() {
      if (!rows.length) return
      const plan = wasm!
        .world!.ledger(213, rows.length, (d) => d.set(rows))
        .slice()
      for (let k = 0; k < pendingOrders.length; k++) {
        const quantity = plan[16 * k + 14]
        if (!(quantity > 0)) continue
        const { order, ships } = pendingOrders[k]
        order.quantity = quantity
        order.dockBid = plan[16 * k + 15] || undefined
        while (order.quantity > 1e-9 && order.convoy!.next < ships.length)
          if (!send(order)) break
      }
      endpoints.clear()
      rows.length = pendingOrders.length = 0
    }
    for (const [key, ships] of loading) {
      const first = ships[0]
      if (key === first.originId || !first.targetId || !first.originId) continue
      const to = w.bases[first.targetId]
      const wait = to?.plant?.dockWait
      if (!to || !open(to)) continue
      const from = w.bases[first.originId]
      if (wasm?.world && (endpoints.has(from) || endpoints.has(to)))
        settleConvoys()
      if (
        !from ||
        !open(from) ||
        !capacity(from) ||
        !capacity(to) ||
        !canExport(w, from)
      )
        continue
      const full = exhausted(to) || available(from) <= 0
      const rest = remainders.get(key)
      if (!full && !rest) continue
      if (wasm?.world) orders.refresh([from, to], 5)
      const supply = orders.at(from)
      const demand = orders.at(to)
      // While both ports have room, only a previous partial booking
      // can qualify. Restore dock-first catalogue order for those lots.
      const items = full
        ? convoyItems
        : Array.from(rest!.keys()).sort((a, b) => convoyRank[a] - convoyRank[b])
      // If every hold is closed and none can lead a second vessel,
      // no remaining item can sail. Only a booking changes this test.
      let inspect = !wasm?.world
      for (const item of items) {
        if (inspect) {
          if (!canPack(from, ships) &&
              (!convoyLead(w, from, to, ships, false) || !hasCompanion(from))) break
          inspect = false
        }
        if (!(to.plant.target[item] > 0 && stock(from, item) > 0)) continue
        const dock = item >= 34 && item <= 36 && wait?.[item] !== undefined
        const left = rest?.get(item)
        let blocked = false
        if (!left) {
          const line = lineKey(from, to, item)
          blocked = !!(w.lines?.[line] || attempted.has(line) || agreementForKey(w, line))
        }
        if (wasm?.world) {
          const pending = incoming.get(to.id)?.[item] ?? 0
          const local = demand.bid(item)
          const cap = dock ? dockCeiling(w, to, item, pending, local) : local
          const free = shippingStock(w, from, item, supply)
          if (!(free > 0)) continue
          rows.push(
            +full,
            +blocked,
            left?.quantity ?? -1,
            +dock,
            dock ? dockGap(to, item) : 0,
            demand.wanted(item),
            pending,
            free,
            local,
            cap,
            supply.ask(item),
            1 + tariff(w, from.ownerId, to.ownerId, item),
            relativeGrade(from, to, item),
            roughFreight(from.bodyId, to.bodyId, item),
            0,
            0,
          )
          endpoints.add(from)
          endpoints.add(to)
          pendingOrders.push({
            ships,
            order: {
              from,
              to,
              item,
              quantity: 0,
              score: 0,
              convoy: {
                next: 0,
                dock,
                remainder: !!left,
                renewal: left?.renewal,
              },
            },
          })
          continue
        }
        if (blocked) continue
        const pending = incoming.get(to.id)?.[item] ?? 0
        const quantity = Math.min(
          left?.quantity ?? Infinity,
          dock ? dockGap(to, item, pending) : Infinity,
          demand.wanted(item, pending),
        )
        if (!(quantity > 1e-9) || !(shippingStock(w, from, item, supply) > 0))
          continue
        const local = demand.bid(item)
        const cap = dock ? dockCeiling(w, to, item, pending, local) : local
        const ask = supply.ask(item)
        if (!(ask < cap)) continue
        const gross = 1 + tariff(w, from.ownerId, to.ownerId, item)
        const bid =
          cap > local
            ? deliveredBid(w, from, to, item, ask, local, cap, gross)
            : local
        if (!(matchGrade(from, to, item, bid) > ask * gross)) continue
        const convoy = {
          next: 0,
          dock,
          remainder: left !== undefined,
          renewal: left?.renewal,
        }
        const order = {
          from,
          to,
          item,
          quantity,
          score: 0,
          convoy,
          dockBid: bid > local ? bid : undefined,
        }
        // Each booking updates credit and inbound volumes before the next
        // vessel is quoted. No search for a new departure or another port.
        while (order.quantity > 1e-9 && convoy.next < ships.length) {
          if (!send(order)) break
          inspect = true
        }
      }
    }
    settleConvoys()
  }
}

function routeTerms(w: World, lines: SupplyLine[]) {
  const rows = [w.day]
  for (const l of lines) {
    const i = l.item
    if (i < 5) continue
    const a = w.bases[l.from], b = w.bases[l.to]
    const active = open(a) && open(b)
    rows.push(
      +active, b.plant?.used[i] ?? 0, b.plant?.made[i] ?? 0,
      active ? askPrice(a, i) : 0,
      active ? tariff(w, a.ownerId, b.ownerId, i) : 0,
      Math.min(b.plant?.price[i] ?? 0, i === 26 ? b.plant?.robotBid ?? Infinity : Infinity),
      b.plant?.productionCost?.[i] ?? Infinity, l.misses, i,
      b.plant?.target[i] ?? 0, 0, 0, 0, 0,
    )
  }
  if (rows.length > 1)
    return wasm!.world!.ledger(197, rows.length, d => d.set(rows)).slice()
}

function shippingStock(
  w: World, from: Port, item: number, row?: PortOrders,
  held?: number, arrivals = row?.arrivals?.[item],
) {
  return released(
    w,
    from,
    item,
    Math.max(
      shippingSurplus(from, item, row ? row.spare(item) : surplus(from, item)),
      merchantOffer(w, from, item, held),
    ),
    arrivals,
    held,
  )
}

// Evaluate all matching departures with the same unsold inventory. A
// successful loading terminates this search. Never carry its predictions
// over to the next request, even when both requests share a destination.
function planLoads(
  w: World, order: Offer, days: number, pending: number, budget: number,
  terms: Agreement | undefined, stockLimit: number,
  sailing = false, lead = false, ships?: Ship[],
) {
  const { from, to, item } = order
  const f = w.factions[from.ownerId]
  const level = f.tech.shipbuilding ?? 1
  const largest = hulls[level >= 4 ? 3 : level >= 2 ? 2 : 1]
  const product = products[item]
  const room = order.dockBid ? importRoom(w, to) : 0
  const data = wasm!.world!.ledger(230, 44 + 7 * (ships?.length ?? 0), (d) => {
    writeStore(d, 0, to, item)
    d.set([
      product.mass, product.volume, order.quantity, pending, budget,
      askPrice(from, item), stockLimit, largest.maxMass, largest.maxVolume,
      hulls[0].maxMass, hulls[0].maxVolume, order.resale?.quantity ?? -1,
      +(order.resale?.outlet === from.id), terms?.quantity ?? Infinity,
      +!!order.convoy, +!!order.convoy?.dock, order.dockBid ?? 0,
      order.dockBid ? dockShortage(to, item) : 0, room, +(order.maxLanded !== undefined),
      +sailing, to.criticalMonths ?? 0, to.plant.forecast?.[item] ?? 0,
      to.plant.stock[item], +lead, days, 0, 0, 0, 0,
    ], 14)
    ships?.forEach((ship,j) => {
      const h = ship.freighter!
      const skip = ship.ownerId !== from.ownerId || !!ship.parcels?.some(p => p.stop) ||
        (!!order.convoy && (ship.parcels?.length ?? 0) >= 3)
      d.set([+skip, ship.route!.arrive - w.day, h.mass, h.volume, h.maxMass, h.maxVolume, 0],44 + 7*j)
    })
  })
  return ships ? data.slice() : data
}

// How much of an order to put on a voyage that arrives in this many days.
function lot(
  w: World,
  order: Offer,
  days: number,
  pending: number,
  budget: number,
  terms: Agreement | undefined,
  available: number,
) {
  if (wasm?.world) return planLoads(w, order, days, pending, budget, terms, available)[40]
  const { from, to, item } = order
  const f = w.factions[from.ownerId]
  if (order.resale) {
    if (from.id === order.resale.outlet) return 0
    return Math.max(
      0,
      Math.min(
        order.quantity,
        order.resale.quantity,
        available,
        maxQuantity(f, item),
        budget / Math.max(0.001, askPrice(from, item)),
      ),
    )
  }
  // Goods that replace the port's own output make it produce less. Until then
  // the ship is under way, so count on what it would replace meanwhile.
  const held = stock(to, item)
  const own = displaced(to, item, held)
  const target = storeGoal(to, item)
  const processed = processedInput(item)
  const goal = processed ? target : to.plant.target[item]
  const net =
    own > 0
      ? processed
        ? Math.max(0, to.plant.used[item] - to.plant.made[item] + own)
        : Math.max(to.plant.used[item], to.plant.made[item])
      : to.plant.used[item] - to.plant.made[item]
  // Net withdrawals continue during the outbound trip. Never count the
  // same shipment twice or ship surplus that the destination will produce.
  const withdrawals = (net * days) / 30
  const forecast = shortageAt(to, item, pending, target, held, own) + withdrawals
  // What the store can take, the seller spare and the shipper finance.
  const most = Math.min(
    goal + own - held + withdrawals - pending,
    maxQuantity(f, item),
    available,
    budget / Math.max(0.001, askPrice(from, item)),
  )
  const want = Math.min(
    terms?.quantity ?? Infinity,
    Math.max(order.quantity, withdrawals),
    Math.max(0, forecast),
    most,
  )
  if (!(want > 0)) return 0
  if (order.convoy && !order.dockBid) return Math.min(want, order.quantity)
  if (order.dockBid)
    return Math.min(
      want,
      order.quantity,
      dockGap(to, item, pending),
      importRoom(w, to) / order.dockBid,
    )
  if (order.maxLanded !== undefined)
    return days > 30 ? 0 : Math.min(want, order.quantity)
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
  ships: Ship[] | undefined,
  terms: Agreement | undefined,
  limit: number,
) {
  if (!ships) return false
  const { from, to, item } = order
  const f = w.factions[from.ownerId]
  const plans = wasm?.world && ships.length
    ? planLoads(w, order, 0, pending, budget, terms, limit, false, false, ships)
    : undefined
  const split = order.convoy
  // No stock or financing changes while checking whether the lot fits.
  // Reuse the ETA-dependent quantity only until pricing the next load.
  let quotedArrival = NaN, wanted = 0
  for (let index = split?.next ?? 0; index < ships.length; index++) {
    const ship = ships[index]
    if (split) split.next = index + 1
    const h = ship.freighter!, r = ship.route!
    let quantity: number, mass: number, volume: number
    if (plans) {
      const k = 44 + 7 * index
      quantity = plans[k + 6]
      if (quantity < 0) return false
      if (!quantity) continue
      mass = plans[k + 2]
      volume = plans[k + 3]
    } else {
      if (order.convoy && (ship.parcels?.length ?? 0) >= 3) continue
      if (ship.parcels?.some((p) => p.stop)) continue
      if (ship.ownerId !== from.ownerId) continue
      if (r.arrive !== quotedArrival) {
        quotedArrival = r.arrive
        wanted = lot(w, order, r.arrive - w.day, pending, budget, terms, limit)
      }
      quantity = wanted
      if (!(quantity > 0)) {
        if (split) continue
        return false
      }
      // Split industrial supplies across departures instead of rejecting a
      // whole lot when only part fits. The unfilled balance remains demand.
      // Outside a convoy, consumer staples still ship whole.
      const divisible = (item >= 5 && item <= 26) || (item >= 33 && item <= 36)
      if (order.convoy?.dock)
        quantity = Math.min(quantity, 0.1 * maxQuantity(f, item, h))
      if (!order.resale && (split || divisible)) {
        const free = maxQuantity(f, item, {
          maxMass: h.maxMass - h.mass,
          maxVolume: h.maxVolume - h.volume,
        })
        if (!(free > 1e-9)) continue
        if (quantity > free) quantity = free * (1 - 1e-12)
      }
      const size = productSize(item, quantity)
      mass = h.mass + size.mass
      volume = h.volume + size.volume
      if (loadRatio({ mass, volume }, h) > 1) continue
    }
    quotedArrival = NaN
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
    const { contract, materials, margin } = priceDispatch(
      w, order, ship, quantity, cost, budget, terms, { base },
    )
    if (
      !contract ||
      contract.cost > budget ||
      (contract.pilot && r.arrive > contract.pilot.since + 360) ||
      !fundShipment(w, from, to, contract, terms, false, r.arrive)
    ) {
      if (split) continue
      return false
    }
    contract.materialsCr = materials
    load(from, empty(), cost)
    for (let i = 0; i < 5; i++) from.plant.stock[i] = from.stock[resources[i]]
    add(from, item, -quantity)
    shipResale(w, from, item, quantity)
    if (!contract.purchase) contract.manifest = consign(from, item, quantity)
    h.mass = mass
    h.volume = volume
    if (ship.cost) ship.cost = combine(ship.cost, cost)
    const parcel: Parcel = { contract }
    ;(ship.parcels ??= []).push(parcel)
    if (!order.resale)
      recordShipment(
        w,
        from,
        to,
        item,
        quantity,
        margin,
        ship.returnRoute && ship.returnRoute.arrive - r.depart,
        contract.manifest,
      )
    if (!order.resale)
      placeOrder(
        w,
        from,
        to,
        item,
        quantity,
        contract.unitPrice,
        parcel,
        contract.payment,
        contract.manifest,
      )
    return contract
  }
  return false
}

// Same-destination loads take precedence. Only inspect three recent
// departures at the seller, never the fleet or pairs of open orders.
function joinSecondPort(
  w: World,
  order: Offer,
  budget: number,
  loading: Loading,
  direct: import('../orbit').Route,
  quantity: number,
  terms: Agreement | undefined,
) {
  const { from, to, item } = order
  const recent = loading.get(from.id)
  if (!recent || order.maxLanded != null) return
  if (!(quantity > 0)) return
  let best: ReturnType<typeof quoteStop>
  for (const ship of recent) {
    const plan = quoteStop(w, ship, from, to, direct, item, quantity)
    if (plan && (!best || plan.saving > best.saving)) best = plan
  }
  if (!best) return
  const { ship, hop, back, cost, mass, volume, crew } = best
  const r = ship.route!
  const { contract, materials, margin } = priceDispatch(
    w, order, ship, quantity, cost, budget, terms,
    { crew, second: { ...ship, route: hop, targetId: to.id } },
  )
  if (
    !contract ||
    contract.cost > budget ||
    (contract.pilot && hop.arrive > contract.pilot.since + 360) ||
    !fundShipment(w, from, to, contract, terms, false, hop.arrive)
  )
    return
  contract.materialsCr = materials
  load(from, empty(), cost)
  for (let i = 0; i < 5; i++) from.plant.stock[i] = from.stock[resources[i]]
  add(from, item, -quantity)
  shipResale(w, from, item, quantity)
  if (!contract.purchase) contract.manifest = consign(from, item, quantity)
  ship.freighter!.mass = mass
  ship.freighter!.volume = volume
  ship.cost = combine(ship.cost!, cost)
  const parcel: Parcel = { contract }
  reserveStop(w, best, parcel, to)
  ;(ship.parcels ??= []).push(parcel)
  if (!order.resale) {
    recordShipment(
      w,
      from,
      to,
      item,
      quantity,
      margin,
      back.arrive - r.depart,
      contract.manifest,
    )
    placeOrder(
      w,
      from,
      to,
      item,
      quantity,
      contract.unitPrice,
      parcel,
      contract.payment,
      contract.manifest,
    )
  }
  return contract
}

// A positive remainder in both dimensions is necessary even for a
// weightless product (a zero-sized hold divided by zero cannot load).
function canPack(from: Port, ships: Ship[]) {
  for (const ship of ships) {
    const h = ship.freighter!
    if (h.mass < h.maxMass && h.volume < h.maxVolume &&
        ship.ownerId === from.ownerId && (ship.parcels?.length ?? 0) < 3 &&
        !ship.parcels?.some(p => p.stop)) return true
  }
  return false
}

// A companion must be a serviceable small hull from this very port.
// Reject an empty class once per full route, before the catalogue sweep.
// The actual plan still competes with the whole fleet, in berth order.
function hasCompanion(from: Port) {
  for (const h of from.parked ?? [])
    if (h.maxMass <= hulls[0].maxMass && hullAvailable(from, h)) return true
  return false
}

// Share one departure window, never the tanker's payload or invoice.
// Only an entirely full group may add a small companion today. A failed
// price check on a ship with space is not a reason to launch another.
function convoyLead(w: World, from: Port, to: Port, ships: Ship[] | undefined, dock: boolean) {
  if (
    !ships ||
    (from.parked?.length ?? 0) < 2 ||
    from.criticalMonths ||
    to.criticalMonths ||
    from.stock.fuel < 0.9 * from.reserves.fuel
  )
    return
  let lead: Ship | undefined
  for (const s of ships) {
    const h = s.freighter!
    if (h.mass < h.maxMass - 1e-9 && h.volume < h.maxVolume - 1e-9) return
    if (
      s.ownerId === from.ownerId &&
      (!dock ||
        (s.quote?.resource === 'fuel' && s.cargo.fuel > 0)) &&
      s.route?.depart === w.day &&
      !s.route.cruise &&
      !s.parcels?.some((p) => p.stop) &&
      (!lead || s.cargo.fuel > lead.cargo.fuel)
    )
      lead = s
  }
  return lead
}

function shipOrder(
  w: World,
  order: Offer,
  pending: number,
  budget: number,
  loading: Loading,
  sailing: boolean,
  hullsDue: IncomingHulls,
  terms: Agreement | undefined,
  limit: number,
): Contract | Pick<Waiting, 'filled' | 'days'> | false {
  const { from, to, item } = order
  const f = w.factions[from.ownerId]
  const since = to.plant.dockWait?.[item]
  if (order.convoy?.dock && (since === undefined || w.day - since < 60)) return false
  const lead = order.convoy &&
    convoyLead(w, from, to, loading.get(routeKey(from, to)), order.convoy.dock)
  if (order.convoy && !lead) return false
  // A nearly full hold can admit very light cargo and still qualify as
  // a lead for larger items. Recheck the spare fleet on that fallback.
  if (lead && !wasm?.world && !hasCompanion(from)) return false
  const r = lead ? lead.route : cargoRoute(w, from, to)
  if (!r) return false
  const days = r.arrive - w.day
  const loadPlan = wasm?.world && planLoads(w, order, days, pending, budget, terms, limit, sailing, !!lead)
  // A rejected second stop can still reuse the ledger for pricing or
  // financing. Read all four dispatch fields before evaluating that stop.
  const want = loadPlan?.[40] ?? lot(w, order, days, pending, budget, terms, limit)
  const action = loadPlan?.[43]
  let quantity = loadPlan?.[41] ?? (lead ? Math.min(want, maxQuantity(f, item, hulls[0])) : want)
  const filled = loadPlan?.[42] ?? loadRatio(productSize(item, want), hulls[0])
  if (!lead) {
    const joined = joinSecondPort(w, order, budget, loading, r, want, terms)
    if (joined) return joined
  }
  if (action !== undefined) {
    if (!action) return false
    if (action === 2) return { filled, days }
  } else {
    if (!(want > 0)) return false
    if (lead && order.convoy?.dock && filled > 0.1) return false
    if (!lead && !sailing && filled < 1 && patience(days) && !urgent(to, item, pending))
      return { filled, days }
  }
  let plan = roundTrip(w, from, to, r, productSize(item, quantity))
  if (lead) {
    const fuel = lead.cargo.fuel || maxQuantity(f, 4, hulls[0])
    // Leave another capable hull and a full replacement fuel lot at home.
    // Do not draw down a destination depot to make this journey pay.
    if (
      !plan ||
      plan.freighter.maxMass > hulls[0].maxMass ||
      plan.freighter.refuel ||
      from.stock.fuel - plan.cost.fuel - fuel < 0.9 * from.reserves.fuel ||
      !from.parked?.some(
        (h) =>
          h.hullId !== plan!.freighter.hullId &&
          maxQuantity(f, 4, h) >= fuel &&
          engineLimit(h.engine ?? f.tech.propulsion) >= r.dv &&
          hullAvailable(from, h),
      )
    )
      return false
  }
  if (!plan) {
    let available = 0
    for (const hull of from.parked ?? [])
      available = Math.max(available, maxQuantity(f, item, hull))
    if (available > 0 && available < want) {
      quantity = available
      plan = roundTrip(w, from, to, r, productSize(item, quantity))
    }
    if (!plan) {
      if (order.maxLanded !== undefined) return false
      const bid =
        matchGrade(
          from,
          to,
          item,
          order.resale?.bid ?? order.dockBid ?? bidPrice(to, item),
        ) /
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
  const { contract, materials, risk, margin, status } = priceDispatch(
    w, order, preview, quantity, cost, budget, terms,
    { crew: plan.crewCr, depot: plan.depotCr },
  )
  if (!contract) {
    if (lead || status === 0) return false
    return hold(from, w.day, status === -1 ? '燃料不足' : status === -2
      ? '運航資材不足' : status === -3 ? '運賃込みで採算割れ' : '信用枠不足')
  }
  // The original quantity was sized for the direct ETA. Recheck space,
  // net use, pending deliveries and the 30-day limit on short-haul orders.
  const via = lead
    ? undefined
    : connection(
        w,
        from,
        to,
        contract,
        r,
        plan,
        risk,
        (arrival) =>
          arrival === r.arrive ||
          lot(w, order, arrival - w.day, pending, budget, terms, limit) >= quantity,
      )
  if (
    contract.pilot &&
    (via?.second.arrival ?? r.arrive) > contract.pilot.since + 360
  )
    return false
  if (via) contract.cost = via.cost
  if (
    !fundShipment(
      w,
      from,
      to,
      contract,
      terms,
      false,
      via?.second.arrival ?? r.arrive,
    )
  )
    return false
  if (via) {
    add(from, item, -quantity)
    shipResale(w, from, item, quantity)
    if (!contract.purchase) contract.manifest = consign(from, item, quantity)
    const s = dispatchConnection(w, from, to, contract, via, hullsDue)
    const expected =
      quantity *
        contract.unitPrice *
        retention(item, via.second.arrival - via.first.departure) *
        (1 - via.first.risk) *
        (1 - via.second.risk) -
      contract.cost
    recordShipment(
      w,
      from,
      to,
      item,
      quantity,
      expected,
      Math.max(
        via.first.flight?.plan.returnRoute.arrive ?? 0,
        via.second.flight?.plan.returnRoute.arrive ?? 0,
      ) - w.day,
      contract.manifest,
    )
    placeOrder(
      w,
      from,
      to,
      item,
      quantity,
      contract.unitPrice,
      s,
      contract.payment,
      contract.manifest,
    )
    s.purpose =
      products[item].name +
      '・' +
      via.hub.name +
      'で積み替え（' +
      contract.relay!.kind +
      '）'
    return contract
  }
  contract.materialsCr = materials
  load(from, none, cost)
  for (let i = 0; i < 5; i++) from.plant.stock[i] = from.stock[resources[i]]
  add(from, item, -quantity)
  shipResale(w, from, item, quantity)
  if (!contract.purchase) contract.manifest = consign(from, item, quantity)
  // Only a funded companion needs a private copy of its lead's route.
  const ship = launch(w, 'cargo', f, from, lead ? structuredClone(r) : r, to.id, cost)
  ship.trade = true
  assignFreighter(ship, plan, w)
  trackHull(hullsDue, ship, w.day)
  ship.contract = contract
  const expected = margin
  if (!order.resale)
    recordShipment(
      w,
      from,
      to,
      item,
      quantity,
      expected,
      plan.returnRoute.arrive - r.depart,
      contract.manifest,
    )
  if (!order.resale && to.kind === 'colony' && expected > 0) {
    const key = lineKey(from, to, item)
    const l = w.lines?.[key]
    if (l && l.last === w.day && l.trips > 1)
      offerSlots(
        w,
        key,
        l,
        from,
        to,
        ship,
        handlingRoom(w, from),
        handlingRoom(w, to),
      )
  }
  if (!order.resale)
    placeOrder(
      w,
      from,
      to,
      item,
      quantity,
      contract.unitPrice,
      ship,
      contract.payment,
      contract.manifest,
    )
  ship.purpose =
    products[item].name +
    ((w.lines?.[lineKey(from, to, item)]?.trips ?? 0) > 1
      ? 'の定期輸送'
      : 'の輸出')
  if (lead)
    ship.purpose += lead.cargo.fuel ? '（燃料便に随伴）' : '（船団輸送）'
  board(loading, ship)
  if (order.convoy) order.convoy.next++
  return contract
}

// The seller compares its best current alternative to the all-in delivered
// bid. Historical unit costs, including prior legs, stay fixed until delivery.
// Price a dedicated departure, an extra parcel, or a second stop. No
// random draw or change to inventory occurs before the financing succeeds.
function priceDispatch(
  w: World, order: Offer, ship: Ship, quantity: number, cost: Goods,
  budget: number, terms: Agreement | undefined,
  leg: { crew?: number; depot?: number; base?: Goods; second?: Ship },
) {
  const { from, to, item } = order
  const r = ship.route!
  const arrival = leg.second?.route?.arrive ?? r.arrive
  const days = arrival - r.depart
  const mode = leg.second ? 2 : leg.base ? 1 : 0
  const owner = w.factions[from.ownerId]
  let risk = 0, materials = leg.depot ?? 0
  const failed = (status: number) => ({ contract: undefined, materials, risk, status, margin: 0 })
  if (wasm?.world) {
    const p = from.plant
    const duty = tariff(w, from.ownerId, to.ownerId, item)
    const grade = mode ? 1 : efficiencyGrade(localTech(from, owner).automation ?? 1)
    const a = wasm.world.ledger(231, 91, (d) => {
      d.set([
        askPrice(from, item), quantity, 0, retention(item, days), 0,
        order.resale?.bid ?? order.dockBid ?? bidPrice(to, item),
        relativeGrade(from, to, item), duty, terms && !terms.reprice ? terms.unitPrice : -1,
        order.maxLanded ?? -1, p.unitCost?.[item] ?? p.price[item],
        p.embeddedFreight?.[item] ?? p.stockFreight?.[item] ?? 0,
      ])
      d.set(voyageInputs(w, ship), 12)
      if (leg.second) d.set(voyageInputs(w, leg.second), 28)
      d.set([mode, days, arrival - w.day, grade, leg.crew ?? 0, materials, p.price[item], budget], 44)
      for (let i = 0; i < 5; i++) {
        const res = resources[i]
        d[52+i] = from.stock[res]
        d[57+i] = from.reserves[res]
        d[62+i] = cost[res]
        d[67+i] = leg.base?.[res] ?? 0
        d[72+i] = p.unitCost?.[i] ?? p.price[i]
        d[77+i] = p.price[i]
      }
    })
    if (a[87] !== 1) return failed(a[87])
    if (leg.base) for (let i = 0; i < 5; i++) cost[resources[i]] = a[62+i]
    risk = a[4]
    materials = a[86]
    const margin = a[90]
    const contract = makeContract(w, from, to, item, quantity, a[2], days, risk, terms, order, a)
    return { contract, materials, risk, margin, status: 1 }
  }
  if (!mode && !canLoad(from, empty(), cost, 0.2))
    return failed(from.stock.fuel - cost.fuel < from.reserves.fuel * 0.2 ? -1 : -2)
  let expenses = (leg.crew ?? 0) + materials
  for (let i = 0; i < 5; i++) {
    const res = resources[i]
    if (leg.base) cost[res] = Math.max(0, cost[res] - leg.base[res])
    if (cost[res] > 0 && from.stock[res] - cost[res] < 0.22 * from.reserves[res]) return failed(0)
    expenses += cost[res] * (from.plant.unitCost?.[i] ?? from.plant.price[i])
    materials += cost[res] * from.plant.price[i]
  }
  risk = voyageRisk(w, ship)
  if (leg.second) risk = 1 - (1 - risk) * (1 - voyageRisk(w, leg.second))
  const labor = mode ? 0 : outboundLabor(from, owner, r, quantity)
  expenses += labor + (from.plant.price[item] * quantity * 0.06 * (arrival - w.day)) / YEAR
  const contract = makeContract(w, from, to, item, quantity, expenses, days, risk, terms, order)
  if (!contract || contract.cost > budget) return failed(!contract ? -3 : -4)
  const margin = quantity * contract.unitPrice * retention(item, days) * (1 - risk) - contract.cost
  return { contract, materials, risk, margin, status: 1 }
}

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
  quote?: Pick<Offer, 'resale' | 'maxLanded' | 'dockBid' | 'pilot'>,
  priced?: Float64Array,
): Contract | undefined {
  const resale = quote?.resale,
    maxLanded = quote?.maxLanded,
    dockBid = quote?.dockBid
  const ask = askPrice(from, item)
  const unitCost = from.plant.unitCost?.[item] ?? from.plant.price[item]
  const embeddedFreight =
    from.plant.embeddedFreight?.[item] ?? from.plant.stockFreight?.[item] ?? 0
  let unitPrice: number,
    procurement: number,
    cost: number,
    upstreamFreightCr: number
  if (priced) {
    unitPrice = priced[82]
    procurement = priced[83]
    cost = priced[84]
    upstreamFreightCr = priced[85]
  } else if (wasm?.world) {
    const offer = wasm.world.run(
      4,
      [
        ask,
        quantity,
        expenses,
        retention(item, days),
        risk,
        resale?.bid ?? dockBid ?? bidPrice(to, item),
        relativeGrade(from, to, item),
        tariff(w, from.ownerId, to.ownerId, item),
        terms && !terms.reprice ? terms.unitPrice : -1,
        maxLanded ?? -1,
        unitCost,
        embeddedFreight,
      ],
      4,
    )
    unitPrice = offer[0]
    if (!unitPrice) return
    procurement = offer[1]
    cost = offer[2]
    upstreamFreightCr = offer[3]
  } else {
    const bid =
      matchGrade(from, to, item, resale?.bid ?? dockBid ?? bidPrice(to, item)) /
      (1 + tariff(w, from.ownerId, to.ownerId, item))
    const arrival = quantity * retention(item, days) * (1 - risk)
    if (!(arrival > 0)) return
    const floor = (ask * quantity + expenses) / arrival
    unitPrice = agreedPrice(terms, floor, bid)
    if (!unitPrice) return
    if (
      maxLanded !== undefined &&
      unitPrice * (1 + tariff(w, from.ownerId, to.ownerId, item)) >=
        maxLanded * relativeGrade(from, to, item)
    )
      return
    procurement = unitCost * quantity
    cost = procurement + expenses
    upstreamFreightCr = embeddedFreight * quantity
  }
  return {
    ...(quote?.pilot && { pilot: quote.pilot }),
    dockBid,
    resale: resale ? true : undefined,
    importCr: resale
      ? priced?.[89] ?? unitPrice * quantity * (1 + tariff(w, from.ownerId, to.ownerId, item))
      : undefined,
    origins: departureMix(from, item),
    item,
    quantity,
    unitPrice,
    buyer: to.ownerId,
    seller: from.ownerId,
    cost,
    quality: from.plant.quality?.[item] ?? 1,
    procurement,
    goodsCr: priced?.[88] ?? from.plant.price[item] * quantity,
    unitCost,
    embeddedFreight,
    upstreamFreightCr,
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
    for (const p of ship.parcels ?? [])
      if (p.stop) (ports[p.stop.targetId] ??= []).push(id)
    const home = ship.freighter?.home
    if (home && home !== target && ship.route && ship.route.arrive <= w.day)
      (ports[home] ??= []).push(id)
  }
  return ports
}

export type BackhaulBatch = { ports?: ReturnType<typeof cargoDestinations> }

function inbound(w: World, to: Base, batch: BackhaulBatch) {
  // The daily schedule already reserves a place for each possible stop,
  // including the homeward journey. On closing day the fleet can change
  // ownership and routes, so keep the per-arrivals list as a fallback.
  const groups = shipGroups(w)
  const bound = groups
    ? groups.bound.get(to.id)
    : (batch.ports ??= cargoDestinations(w))[to.id]
  const pending = new Float64Array(products.length)
  for (const id of bound ?? []) {
    // Earlier arrivals may have delivered, cancelled or replaced a manifest.
    const other = w.ships[id]
    if (!other) continue
    if (other.targetId === to.id && other.contract)
      pending[other.contract.item] += other.contract.quantity
    if (other.parcels)
      for (const { contract: c, stop } of other.parcels)
        if ((stop?.targetId ?? other.targetId) === to.id)
          pending[c.item] += c.quantity
  }
  // A ship earlier in this pass may have handed off its invoice and
  // reused its ID for the trip home. Read the current road queue.
  for (const load of w.lastMile ?? [])
    if (load.targetId === to.id && load.contract)
      pending[load.contract.item] += load.contract.quantity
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
    const local = price(to, i)
    const cap = to.plant.dockWait ? dockCeiling(w, to, i, 0, local) : local
    if (price(from, i) >= cap) continue
    const deficit = shortage(to, i)
    if (!(deficit > 0)) continue
    const excess = exportable(w, from, to, i, shippingStock(w, from, i))
    if (!(excess > 0)) continue
    const made = Math.max(0, to.plant.made[i] - to.plant.used[i])
    const pending = (expected ??= inbound(w, to, batch))
    const need = deficit - pending[i] - (made * (r.arrive - w.day)) / 30
    const offer =
      cap > local
        ? deliveredBid(w, from, to, i, askPrice(from, i), local, cap)
        : local
    const dockBid =
      offer > local && dockGap(to, i, pending[i]) > 0 ? offer : undefined
    let quantity = Math.min(excess, need, maxQuantity(owner, i, h))
    if (dockBid)
      quantity = Math.min(
        quantity,
        dockGap(to, i, pending[i]),
        importRoom(w, to) / dockBid,
      )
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
      undefined,
      dockBid ? { dockBid } : undefined,
    )
    if (!contract) continue
    const accepted = quantity * retention(i, days) * (1 - risk)
    const margin = contract.unitPrice * accepted - contract.cost
    if (!(margin > 0)) continue
    // Allocate a share of the prepaid return cost based on hold usage.
    // Cap it at half of the expected surplus and the buyer's bid headroom.
    // Half of the fee is passed on in the negotiated price.
    const bid =
      matchGrade(from, to, i, dockBid ?? bidPrice(to, i)) /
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
  if (!fundShipment(w, from, to, best.contract, undefined, true, r.arrive))
    return
  const { contract, cost } = best,
    { item, quantity } = contract
  contract.materialsCr = resources.reduce(
    (sum, r, i) => sum + cost[r] * from.plant.price[i],
    0,
  )
  load(from, empty(), cost)
  for (let i = 0; i < 5; i++) from.plant.stock[i] = from.stock[resources[i]]
  add(from, item, -quantity)
  shipResale(w, from, item, quantity)
  if (!contract.purchase) contract.manifest = consign(from, item, quantity)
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
  s.parcels = undefined
  for (const p of parcels) {
    if (p.stop && success) continue
    settle(w, s, p.contract, p, success)
  }
  if (success) return parcels.find((p) => p.stop)
}
export function settleContract(
  w: World,
  s: RoadDelivery,
  success: boolean,
): void {
  const c = s.contract
  if (!c) return
  s.contract = undefined
  settle(w, s, c, s, success)
}
function settle(
  w: World,
  s: RoadDelivery,
  c: Contract,
  order: Pick<Ship, 'agreement'> & Pick<Parcel, 'stop'>,
  success: boolean,
) {
  const seller = c.seller ?? s.ownerId
  const from = w.bases[s.originId!],
    to = w.bases[order.stop?.targetId ?? s.targetId!]
  let received = 0
  if (
    success &&
    open(to) &&
    to.ownerId === c.buyer &&
    Number.isFinite(tariff(w, seller, c.buyer, c.item))
  ) {
    const days = s.route ? s.route.arrive - (c.loadedDay ?? s.route.depart) : 0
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
    // The merchant put up credit and storage at dispatch. A new duty
    // cannot force it to exceed the approved invoice on arrival.
    const room = c.resale
      ? (c.importCr ?? 0) /
        (c.unitPrice * (1 + tariff(w, seller, c.buyer, c.item)))
      : Math.max(0, goal + extra - stock(to, c.item))
    const funded =
      c.escrow === undefined
        ? Infinity
        : (c.escrow + (c.prepaid ?? 0)) /
          (c.unitPrice * (1 + tariff(w, seller, c.buyer, c.item)))
    received = Math.min(c.quantity * retention(c.item, days), room, funded)
  }
  const fixed = !!order.agreement || !!c.prepaid
  const prior = from.merchants ?? 0
  release(to, c)
  if (c.purchase) releasePurchase(from, to, c)
  else clearPayment(from, to, c)
  const dockLimit =
    c.dockBid && open(to) && dockGap(to, c.item) > 0 ? c.dockBid : 0
  const limit =
    Math.max(to.plant?.price[c.item] ?? 0, dockLimit) /
    (1 + tariff(w, seller, to.ownerId, c.item))
  const price = fixed || c.resale ? c.unitPrice : Math.min(c.unitPrice, limit)
  if (!c.purchase)
    received = Math.min(received, exportLimit(from, c.item, price))
  if (received > 0 && open(to)) {
    add(to, c.item, received)
    if (c.item === 18 && to.kind === 'colony' && s.route)
      to.plant.resinDays = Math.max(0, w.day - (c.loadedDay ?? s.route.depart))
    if (c.item < 5 && received > 0 && s.route) {
      const flows = (w.flows[s.route.from + '|' + s.route.to] ??= empty())
      flows[resources[c.item]] += received
    }
  }
  acceptOrder(w, order, received, c.manifest)
  bookSale(
    w,
    from,
    to,
    c.item,
    received,
    price,
    c.cost,
    seller,
    c.procurement === undefined ? 0 : c.cost - c.procurement,
    c.upstreamFreightCr,
    c.sharedCr
      ? { owner: c.relay?.owner ?? s.ownerId, amount: c.sharedCr }
      : undefined,
    c.quality ?? 1,
    c.goodsCr ?? c.procurement ?? c.cost,
    // Contracts signed before materials were recorded: charge every expense.
    c.materialsCr ??
      Math.max(0, c.cost - (c.procurement ?? c.cost) - (c.sharedCr ?? 0)),
    c.quantity,
    c.origins,
    c.resale,
    !!c.purchase,
    c.manifest,
  )
  if (c.relay) {
    const t = relayTotals(w)
    if (received > 0) t.delivered++
    else t.lost++
    t.profit += received * price - c.cost
    t.days += w.day - c.loadedDay!
  }
  closePurchase(w, from, c, (from.merchants ?? 0) - prior)
  if (c.ticket) settleSlot(w, c, to.id === c.ticket.to ? received : 0)
}
