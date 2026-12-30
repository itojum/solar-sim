import { groundLots } from './groundLots'
import { contractPrice, openingLot } from './monthlyGround'
import type { Review } from './monthlyAgreements'
import { contractQuotes } from './groundContracts'
import { poolLots } from './groundPool'
import type { GroundTransfer } from './groundTransfers'
import { GroundAuction } from './groundAuction'
import { GroundSales } from './groundSales'
import { GroundGaps, openGround } from './groundWasm'
import { engine as wasm } from '../wasm/engine'
import { workplaceSignal } from './companyTrust'
import { pantry } from './spoilage'
import { sourceRisk } from './sourceRisk'
import { numericRow } from './numericRows'
import { externalOffer, financeDelivery } from './externalCredit'
import { exportLimit } from './exportFunds'
import type { ImportCheck } from './credit'
import {
  approvedRoom,
  available as merchantReserves,
  reopeningRoom,
  canImport,
  fundImport,
  fundGroundImport,
  hold,
  release,
} from './importFunds'
import { OrderBook, type PortOrders } from './orderBook'
import { capSharedOrders, type PortPlans } from './monthlyPorts'
import { exportable } from './regionalPolicy'
import {
  arrivalIndex, postArrival, released, merchantOffer, shipResale, type ResaleBid,
} from './resale'
import { departureMix } from './origins'
import type { Ship } from './types'

import { onSurface, productionAreas } from './baseIndex'
import { resources } from './core'
import { bookSale, recordDelivery } from './accounts'
import {
  acceptOrder,
  agreedPrice,
  fillLocalOrder,
  placeOrder,
  type Agreement,
  type LocalQueue,
} from './agreements'
import { lineDemand, lineKey } from './lines'
import {
  relativeGrade,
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
import { loadOwners, landOwners, workshop } from './ownerStock'
import { consign } from './sales'
import { tariff } from './tariff'
import type { World } from './types'

export type GroundFlow = {
  entryMargin?: number
  reliefMargin?: number
  ordered: number[]
  unmet: number[]
  alternate: number[]
  exports: number[]
  curtailed: number[]
}
type Parcel = {
  manifest?: import('./ownerStock').Manifest
  escrow?: number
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

const row = () => numericRow(products.length)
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

// A new market creates a fresh state, including any newly dispatched loads.
// A restored world likewise starts without a calendar entry.
const nextTruck = new WeakMap<GroundState, number>()
// The day of arrival, not the order date, determines whether the factory can
// use the cargo. A blocked or captured destination cannot charge a new owner.
export function groundArrivals(w: World) {
  const state = w.ground
  if (!state?.transit.length) return
  if (w.day < (nextTruck.get(state) ?? 0)) return
  let next = Infinity
  const pending: GroundLoad[] = []
  for (const load of state.transit) {
    if (load.arrive > w.day) {
      next = Math.min(next, load.arrive)
      pending.push(load)
      continue
    }
    const from = w.bases[load.from],
      to = w.bases[load.to]
    const deliverable =
      from?.plant &&
      to &&
      open(to) &&
      onSurface(to) &&
      to.ownerId === load.buyer &&
      from.ownerId === load.seller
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
      const rate = deliverable
        ? tariff(w, load.seller, load.buyer, i)
        : Infinity
      if (deliverable && Number.isFinite(rate)) {
        received = Math.min(
          quantity * retention(i, load.arrive - load.depart),
          exportLimit(from, i, price),
          parcel.invoice / (price * (1 + rate)),
        )
        if (i < 5)
          received = Math.min(
            received,
            Math.max(0, to.reserves[resources[i]] - stock(to, i)),
          )
        move(to, i, received)
      }
      if (to) release(to, parcel)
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
          false,
          parcel.manifest,
        )
      acceptOrder(w, parcel, received, parcel.manifest)
    }
  }
  state.transit = pending
  nextTruck.set(state, next)
}

export type Depot = {
  remaining: number[]
  resale?: Map<number, ResaleBid>
  row: PortOrders
  opening?: Float64Array
  region: Region
  b: Port
  flow: GroundFlow
  pending?: Float64Array
  sent: number
  received: number
  emergency: boolean
  manualRoom: number
  domesticDays: number
  foreignDays: number
  processing?: number[]
  order?: Request
  offer?: Supply
  requestBuffer?: Request
  supplyBuffer?: Supply
  share: number
  allocated?: number[]
  bids: number[]
  available: boolean
  closed: boolean
  eligible: boolean
  credit: { revision: number }
}
type Inspection = 'opening' | 'afterFlights'
export type Supply = {
  // Lower bound for the TS auction, including zero-distance freight.
  minimum?: number
  // Industrial freight depends only on this ask, mass and nationality.
  domesticFreight?: number
  foreignFreight?: number
  preference: number
  // Ownership itself is always read from the live ledger. Before flight
  // callbacks, the absence of any owner ledger is stable for this item.
  owners?: boolean
  depot: Depot
  left: number
  // The first lot carries the regional total. Physical stock stays in left.
  quantity: number
  checked?: Inspection
  // Only the TS spot book pools stock inspections. A rejected foreign
  // bid marks the head, while each lot remembers its last stock change.
  head?: Supply
  inspectAt?: number
  movedAt?: number
  nextLot?: Supply
  ask: number
  use: number
  keep: number
}
export type Request = {
  resale?: ResaleBid
  budget: number
  demand?: number
  maxUnit?: number
  cheapest?: number
  best?: number
  runner?: number
  depot: Depot
  left: number
  quantity: number
  fundsAt: number
  cash: number
  nextLot?: Request
  bid: number
  start: number
  end: number
  next: number
}
export type Quote = {
  grade?: number
  agreement?: Agreement
  supply: Supply
  order: Request
  days: number
  freight: number
  price: number
  unit: number
  assessed: number
  landed: number
  duty: number
  net: number
}
// A spot ladder can contain one quote per seller/buyer pair. Keep the
// numerical scratch rows between months, without keeping the previous
// market (linked lots, regional accounts and flows) alive through them.
const spotBuffers = new WeakMap<World, { rows?: Quote[] }>()
function spotBuffer(w: World) {
  let buffer = spotBuffers.get(w)
  if (!buffer) spotBuffers.set(w, (buffer = {}))
  return buffer
}

const stable = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// Monthly handling in product mass units. Installed depots carry at
// least a normal inventory turn when fully maintained.
function handlingCapacity(b: Port, volume: number) {
  const service = Math.min(
    1,
    Math.max(0, (1 - b.damage) * (b.maintenancePaid ?? 1)),
  )
  const handling = 0.5 + 0.5 * (b.infrastructure?.coverage ?? 1)
  const capacity =
    Math.min(service, handling) * Math.max(1, volume, b.population)
  // Urban crews can meet trucks away from a destroyed terminal.
  // Remote settlements still require a surviving quay. One worker
  // handles at most one mass unit over a closing.
  const manualRoom =
    b.population >= 80 && !b.blockade &&
    (b.kind === 'city'
      ? service < 0.05
      : service === 0 && b.damage < 0.95)
      ? Math.min(0.05 * b.population, b.labor?.force ?? b.population)
      : 0
  return { service, capacity, manualRoom }
}

// Marginal value of the ingredient in a working line. Production cost already
// includes the ingredient, other inputs, energy, labour and conversion.
function processingValue(b: Port) {
  const value = row()
  const p = b.plant
  if (p.productionCost)
    for (let j = 5; j < products.length; j++) {
      if (!(p.made[j] > 0 && p.productionCost[j] > 0)) continue
      // Read the two numeric columns directly. Destructuring the
      // ingredient pairs creates an iterator for every recipe input.
      const recipe = processRecipe(b, j)
      for (let k = 0; k < recipe.length; k++) {
        const i = recipe[k][0], units = recipe[k][1]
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
export function freeStock(b: Port, i: number, sheet?: PortOrders, held?: number) {
  if ((i >= 6 && i <= 25 && i !== 13) || (i >= 33 && i <= 36) || i === 1)
    return Math.max(0, held ?? stock(b, i))
  return Math.max(0, sheet ? sheet.spare(i) : surplus(b, i))
}

// Relief crews can carry essentials and farm nutrients. A partially
// operating terminal retains its slower route for all other merchandise.
function manualCargo(i: number) {
  return i === 0 || i === 2 || i === 3 || i === 4 || i === 20 || i === 31 || i === 33
}
function manualReceipt(d: Depot, i: number) {
  return d.emergency && manualCargo(i)
}

// One surface and item at a time. Each input keeps its lot identity on the
// host. Zig returns indices and prices in the final order of consideration.
const candidateWidth = 11
const offerWidth = 8
type FirstBid = {
  bids: Quote[]
  item: number
  premium: ReturnType<typeof sourceRisk>
  count: number
  next: number
}
class QuoteBook {
  private premiums: number[] = []
  readonly ceilings: number[] = []
  private pairs: (Quote & { retained: number })[] = []
  private size = 0

  add(
    supply: Supply,
    order: Request,
    days: number,
    freight: number,
    grade: number,
    retained: number,
    duty: number,
    terms?: Agreement,
  ) {
    const k = this.size++
    const q = (this.pairs[k] ??= {
      supply, order, days, freight, duty, retained, grade, agreement: terms,
      price: 0, unit: 0, assessed: 0, landed: 0, net: 0,
    })
    q.grade = grade
    q.retained = retained
    q.agreement = terms
    q.supply = supply
    q.order = order
    q.days = days
    q.freight = freight
    q.duty = duty
  }

  take(quotes: Quote[], auction?: GroundAuction, first?: FirstBid) {
    if (!this.size) return 0
    // A first call to premium can itself open the trade ledger. Resolve
    // it before borrowing the shared quote buffer, only for competing bids.
    if (first) {
      for (let k = 0; k < this.size; k++) {
        const { supply, order } = this.pairs[k]
        const competing = (k && this.pairs[k - 1].order === order) ||
          (k + 1 < this.size && this.pairs[k + 1].order === order)
        this.premiums[k] = competing
          ? first.premium(order.depot.b, supply.depot.b.ownerId, first.item)
          : 0
      }
    }
    const width = first ? candidateWidth + 3 : candidateWidth
    const out = wasm!.world!.ledger(238, 1 + width * this.size, (rows) => {
      // Contracts keep their precedence even if the first price is rejected.
      rows[0] = first ? 2 : auction ? 0 : 1
      let i = 1
      for (let k = 0; k < this.size; k++) {
        const q = this.pairs[k], a = q.agreement
        rows[i++] = q.supply.ask
        rows[i++] = q.order.bid
        rows[i++] = q.freight
        rows[i++] = q.grade!
        rows[i++] = q.retained
        rows[i++] = q.duty
        rows[i++] = q.supply.preference
        rows[i++] = a && !a.reprice ? a.unitPrice : -1
        rows[i++] = +(k === 0 || q.order !== this.pairs[k - 1].order)
        rows[i++] = q.days
        rows[i++] = auction ? auction.sellerId(q.supply) : 0
        if (first) {
          rows[i++] = auction!.ownerId(q.supply)
          rows[i++] = this.premiums[k]
          rows[i++] = auction!.buyerId(q.order)
        }
      }
    })
    const offset = 1 + offerWidth * this.size
    this.size = 0
    const count = out[0]
    for (let k = 0; k < count; k++) {
      const i = 1 + k * offerWidth
      const q = this.pairs[out[i]]
      q.price = out[i + 1]
      q.unit = out[i + 2]
      q.landed = out[i + 3]
      q.assessed = out[i + 4]
      q.net = out[i + 5]
      if (auction && !first && (!k || quotes[k - 1].order !== q.order))
        this.ceilings[k] = out[i + 7]
      quotes[k] = q
    }
    if (first) {
      first.count = out[offset]
      for (let j = 0; j < first.count; j++)
        first.bids[j] = quotes[out[offset + 1 + j]]
    }
    return count
  }

  finish(orders: Request[], quotes: Quote[], auction: GroundAuction, first?: FirstBid) {
    const count = this.take(quotes, auction, first)
    let cursor = 0
    for (const order of orders) {
      order.start = cursor
      while (cursor < count && quotes[cursor].order === order) cursor++
      order.end = cursor
      if (first && order.start < order.end) {
        order.next = 1
        if (order.start + 1 < order.end) orders[first.next++] = order
      }
    }
  }
}

// Keep the callback and its captured arguments off the hot path for
// ordinary offers. Only a live retry needs a new one-row Wasm ledger.
function retryQuote(
  supply: Supply,
  order: Request,
  freight: number,
  grade: number,
  yieldRatio: number,
  duty: number,
  terms: Agreement | undefined,
  days: number,
) {
  return wasm!.world!.ledger(238, 1 + candidateWidth, (rows) => {
    rows.set([
      0, supply.ask, order.bid, freight, grade, yieldRatio, duty, supply.preference,
      terms && !terms.reprice ? terms.unitPrice : -1, 1, days, 0,
    ])
  })
}

function quote(
  w: World,
  supply: Supply,
  order: Request,
  i: number,
  reuse: Quote | undefined,
  terms?: Agreement,
  ordinaryOnly = false,
): Quote | undefined {
  const { ask, depot } = supply,
    from = depot.b,
    to = order.depot.b
  if (
    ask >= order.bid ||
    !(supply.left > 0) ||
    (!supply.nextLot && (from === to || from.id === order.resale?.outlet))
  )
    return
  const manual = !ordinaryOnly && manualReceipt(order.depot, i)
  if (!(order.depot.received > 0 || (manual && order.depot.manualRoom > 0))) return
  const domestic = from.ownerId === to.ownerId
  const freight = (domestic ? supply.domesticFreight : supply.foreignFreight)
    ?? localFreight(from, to, i, ask)
  // A standing price already covers the same freight floor checked on
  // the spot book. Do the two tests together before customs and spoilage.
  const fixed = terms && !terms.reprice
  const delivered = ask + freight
  if (fixed ? !(terms.unitPrice > delivered && terms.unitPrice <= order.bid)
            : delivered >= order.bid) return
  // A contract at an open desk only uses quality to cap the bid. A
  // premium above parity cannot raise a fixed or renegotiated price.
  const grade = terms && !order.depot.closed && !wasm?.world &&
    (from.plant.quality?.[i] ?? 1) >= Math.max(1, to.plant.quality?.[i] ?? 1)
    ? 1 : relativeGrade(from, to, i)
  const days =
    domestic
      ? Math.max(depot.domesticDays, manual ? 60 : order.depot.domesticDays)
      : Math.max(depot.foreignDays, manual ? 160 : order.depot.foreignDays)
  if (!Number.isFinite(days) || !(grade > 0)) return
  const yieldRatio = days <= 30 ? 1 : retention(i, days - 30)
  const floor = days <= 30 ? delivered : delivered / yieldRatio
  const bid = order.bid * Math.min(1, grade)
  // Only damage or a lower grade can invalidate the pre-duty check.
  if ((days > 30 || grade < 1) &&
      (fixed ? !(terms.unitPrice > floor && terms.unitPrice <= bid) : !(floor < bid)))
    return
  const duty = domestic ? 0 : tariff(w, from.ownerId, to.ownerId, i)
  let price: number, unit: number, landed: number, assessed: number, net: number
  if (wasm?.world) {
    // A second attempt at ordinary handling depends on the first sale.
    const values = retryQuote(supply, order, freight, grade, yieldRatio, duty, terms, days)
    if (!values[0]) return
    price = values[2]
    unit = values[3]
    landed = values[4]
    assessed = values[5]
    net = values[6]
  } else {
    const gross = 1 + duty
    if (fixed) {
      price = terms.unitPrice
      if (!(price <= bid / gross)) return
    } else price = agreedPrice(terms, floor, bid / gross)
    if (!(price > 0 && yieldRatio > 0)) return
    unit = price * gross
    // Contracts are already ordered and never join the spot ladder.
    // Only closed offices use their landed value for a reopening signal.
    if (terms) {
      landed = order.depot.closed ? unit / grade : 0
      assessed = net = 0
    } else {
      landed = unit / grade
      assessed = landed * supply.preference
      net = price * yieldRatio - freight
    }
  }
  if (!reuse)
    return { supply, order, days, freight, price, unit, landed, assessed, duty, net }
  reuse.supply = supply
  reuse.order = order
  reuse.days = days
  reuse.freight = freight
  reuse.price = price
  reuse.unit = unit
  reuse.assessed = assessed
  reuse.landed = landed
  reuse.duty = duty
  reuse.net = net
  return reuse
}

// The negotiation unit is the country on this surface. Keep separate
// price levels for different limits, grades and delivery dates (including
// old saves and optional replacement orders). Throughput and ownership of
// individual lots only matter when dispatching the winning quantity.
export type Region = {
  sites: Depot[]
  need: number
  value: number
  inventory: number
  shared: boolean[]
}

// The regional stock target already includes every site's share. Applying
// depletion separately to each building would ask for imports while an
// equivalent lot was idle across town. Do not net prospective exports away:
// only inventory already on hand and incoming commitments count here.
function createPool() {
  return {
    made: row(),
    stock: row(),
    target: row(),
    used: row(),
    spoiled: row(),
    unpaid: row(),
    inquiries: row(),
  }
}
let poolRows: ReturnType<typeof createPool> | undefined
function capOrders(region: Region, requested: Uint8Array, plans?: PortPlans) {
  const pooledStock = (poolRows ??= createPool())
  const { sites } = region
  const first = sites[0].b
  // Only the current product is read. Reuse the scratch arrays across
  // regions, keeping each sum in a local until the region actually bids.
  const projection = {
    stock: first.stock,
    reserves: first.reserves,
    plant: {
      price: first.plant.price,
      productionCost: first.plant.productionCost,
      robotBid: first.plant.robotBid,
      inputs: first.plant.inputs,
      welfare: first.plant.welfare,
      ...pooledStock,
    },
  }
  const p = projection.plant
  items: for (let i = 5; i < products.length; i++) {
    // Only a positive order can be capped or extended by a later contract.
    if (!requested[i]) continue
    if (plans && capSharedOrders(plans, sites, i)) {
      region.shared[i] = true
      continue
    }
    let total = 0,
      pending = 0,
      made = 0,
      stock = 0,
      target = 0,
      used = 0,
      spoiled = 0,
      unpaid = 0,
      inquiries = 0
    for (let k = 0; k < sites.length; k++) {
      const site = sites[k]
      const local = site.b.plant
      // Merchants buy a specific lot for their own account. Legacy
      // warehouses which still quote different prices remain distinct.
      if (site.resale?.has(i) || local.price[i] !== p.price[i]) continue items
      total += site.flow.ordered[i]
      pending += site.pending?.[i] ?? 0
      made += local.made[i]
      stock += local.stock[i]
      target += local.target[i]
      used += local.used[i]
      spoiled += local.spoiled?.[i] ?? 0
      unpaid += local.unpaid?.[i] ?? 0
      inquiries += local.inquiries?.[i] ?? 0
    }
    region.shared[i] = true
    if (!(total > 0)) continue
    p.made[i] = made
    p.stock[i] = stock
    p.target[i] = target
    p.used[i] = used
    p.spoiled[i] = spoiled
    p.unpaid[i] = unpaid
    p.inquiries[i] = inquiries
    const amount = Math.max(0, shortage(projection, i, pending))
    const share = Math.min(1, amount / total)
    const bid = bidPrice(projection, i)
    for (let k = 0; k < sites.length; k++) {
      const site = sites[k]
      site.flow.ordered[i] *= share
      site.bids[i] = Math.min(site.bids[i], bid)
    }
  }
}

function sameTerms(a: Depot, b: Depot, i: number) {
  // Freight on basic goods depends on both endpoints, even at equal bids.
  if (i < 5) return false
  return (
    a.emergency === b.emergency &&
    a.domesticDays === b.domesticDays &&
    a.foreignDays === b.foreignDays &&
    (a.b.plant.quality?.[i] ?? 1) === (b.b.plant.quality?.[i] ?? 1)
  )
}

function pool(region: Region, i: number, orders: Request[], sellers: Supply[]) {
  let separate = true
  const firstOrder = orders.length,
    firstSale = sellers.length
  for (let k = 0; k < region.sites.length; k++) {
    const site = region.sites[k]
    const order = site.order
    if (
      order && order.left > 0 &&
      (site.received > 0 || (site.manualRoom > 0 && manualReceipt(site, i)))
    ) {
      if (site.offer) separate = false
      let head: Request | undefined
      if (i >= 5 && !order.resale)
        for (let j = firstOrder; j < orders.length; j++) {
          const prior = orders[j]
          if (
            !prior.resale &&
            prior.bid === order.bid &&
            sameTerms(prior.depot, site, i)
          ) {
            head = prior
            break
          }
        }
      if (head) {
        head.quantity += order.left
        order.nextLot = head.nextLot
        head.nextLot = order
      } else {
        order.quantity = order.left
        orders.push(order)
      }
    }
    const offer = site.offer
    if (!offer || !(offer.left > 0 && site.sent > 0)) continue
    let head: Supply | undefined
    for (let j = firstSale; i >= 5 && j < sellers.length; j++) {
      const prior = sellers[j]
      if (prior.ask === offer.ask && prior.preference === offer.preference && sameTerms(prior.depot, site, i)) {
        head = prior
        break
      }
    }
    if (head) {
      head.quantity += offer.left
      offer.head = head
      offer.nextLot = head.nextLot
      head.nextLot = offer
    } else {
      offer.quantity = offer.left
      sellers.push(offer)
    }
  }
  return separate
}

function recordGap(flow: GroundFlow, i: number, gap: number) {
  flow.curtailed[i] = gap
  // Own inputs displaced by an export may have had no purchase order.
  if (gap > flow.unmet[i]) {
    flow.ordered[i] += gap - flow.unmet[i]
    flow.unmet[i] = gap
  }
}

// A shortage of a pooled industrial input only exists after considering all
// surface inventories and inbound orders. Attribute it to actual users.
function reportGaps(
  region: Region,
  i: number,
  incoming: Map<string, Float64Array>,
) {
  const sites = region.sites
  if (i >= 5 && sites.length > 1) {
    if (!(region.need > 0)) return
    let missing = region.need
    for (let j = 0; j < sites.length; j++) {
      const b = sites[j].b
      missing -= stock(b, i) + (incoming.get(b.id)?.[i] ?? 0)
    }
    if (!(missing > 0)) return
    // The machine which needs the input and the warehouse which ordered
    // it can differ. Reassign open orders first so we only add the part
    // of the loss which no existing regional order covered.
    let uncovered = 0,
      spare = 0
    for (let j = 0; j < sites.length; j++) {
      const { b, flow } = sites[j]
      const use = Math.max(0, Math.min(b.plant.inputs[i], storeGoal(b, i)))
      const gap = missing * (use / region.need)
      const difference = gap - flow.unmet[i]
      if (difference > 0) uncovered += difference
      else spare -= difference
      recordGap(flow, i, gap)
    }
    if (uncovered > 0 && spare > 0) {
      const transfer = Math.min(1, uncovered / spare)
      for (let j = 0; j < sites.length; j++) {
        const flow = sites[j].flow
        const moved = (flow.unmet[i] - flow.curtailed[i]) * transfer
        flow.ordered[i] -= moved
        flow.unmet[i] -= moved
      }
    }
    return
  }
  for (let j = 0; j < sites.length; j++) {
    const { b, flow } = sites[j]
    if (!(b.plant.inputs[i] > 0)) continue
    const need = Math.min(b.plant.inputs[i], storeGoal(b, i))
    const gap = need - stock(b, i) - (incoming.get(b.id)?.[i] ?? 0)
    if (gap > 0) recordGap(flow, i, gap)
  }
}

// Look at every port in a pooled bid. A closed office still needs the
// margin signal. With no ordinary budget, only food aid or a credit sale
// can clear a lot. This check runs after any competing space bookings.
function eligible(o: Request, item: number, q?: Quote) {
  if (o.budget !== 0) return true
  const b = o.depot.b
  if (o.depot.closed) return true
  if (o.resale || (b.merchants ?? 0) < 0) return false
  if (q && (q.days > 30 || q.supply.depot.b.ownerId === b.ownerId)) return false
  return item === 3 || (b.office?.last?.sales ?? 0) > 0
}

function canBid(head: Request, item: number) {
  for (let o: Request | undefined = head; o; o = o.nextLot)
    if (o.left > 0 && eligible(o, item)) return true
  return false
}

// A contract may already have spent this product's entire allowance.
// Supplemental finance only covers the amount *above* the buyer's live
// ordinary credit. Even taking the full outstanding quantity at this
// price cannot trigger it if the ordinary line would cover that invoice.
// Keep closed offices in the queue for the reopening margin.
function canSettle(o: Request, item: number, unit: number) {
  const buyer = o.depot
  if (buyer.closed) return true
  if (!buyer.eligible) return false
  if (o.budget > 0) return true
  if (o.resale) return false
  const b = buyer.b
  const cash = b.merchants ?? 0
  if (cash < 0 || (item !== 3 && !((b.office?.last?.sales ?? 0) > 0)))
    return false
  const ceiling = o.left * unit
  return cash < ceiling && (o.fundsAt !== buyer.credit.revision || o.cash < ceiling)
}

// Stop only when *all* live lots are blocked even at the most expensive
// price on their ladder. Otherwise another sale may change a shared bank
// or a merchant's cash before a currently blocked buyer gets its turn.
function canRetry(orders: Request[], count: number, item: number) {
  for (let j = 0; j < count; j++) {
    const head = orders[j]
    if (!(head.quantity > 0) || head.start + head.next >= head.end) continue
    for (let o: Request | undefined = head; o; o = o.nextLot)
      if (o.left > 0 && canSettle(o, item, head.maxUnit!)) return true
  }
  return false
}

function checkSupply(
  w: World,
  supply: Supply,
  item: number,
  phase: Inspection,
) {
  supply.checked = phase
  const from = supply.depot.b
  const held = stock(from, item)
  supply.left = Math.min(
    supply.left,
    released(
      w, from, item, held,
      wasm?.world ? undefined : supply.depot.row.arrivals?.[item] ?? 0,
      held,
    ),
  )
}

// Short price ladders and small rounds dominate. Insert after equal bids,
// preserving the same tie order as the stable sort on larger markets.
function rank<T>(
  rows: T[],
  compare: (a: T, b: T) => number,
  start = 0,
  end = rows.length,
) {
  if (end - start > 12) {
    if (start === 0 && end === rows.length) rows.sort(compare)
    else {
      const sorted = rows.slice(start, end).sort(compare)
      for (let i = start; i < end; i++) rows[i] = sorted[i - start]
    }
    return
  }
  for (let i = start + 1; i < end; i++) {
    const q = rows[i]
    let j = i
    while (j > start && compare(q, rows[j - 1]) < 0) {
      rows[j] = rows[j - 1]
      j--
    }
    rows[j] = q
  }
}

function byContract(a: Agreement, b: Agreement) {
  return a.start - b.start || stable(a.from, b.from) || stable(a.to, b.to)
}

// New agreements usually append to the ledger in date order. Only
// equal-date runs need endpoint comparisons. Fall back to the full stable
// ranking for unordered inputs and large cohorts of simultaneous contracts.
function rankContracts(rows: Agreement[]) {
  let first = 0
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i]
    if (a.start > rows[first].start) {
      first = i
      continue
    }
    if (a.start < rows[first].start || i - first >= 24) {
      rows.sort(byContract)
      return
    }
    let j = i
    while (j > first && byContract(a, rows[j - 1]) < 0) {
      rows[j] = rows[j - 1]
      j--
    }
    rows[j] = a
  }
}

function byAsk(a: Supply, b: Supply) {
  return a.ask - b.ask
}

function byCost(a: Quote, b: Quote) {
  return (
    a.assessed - b.assessed ||
    a.days - b.days ||
    stable(a.supply.depot.b.id, b.supply.depot.b.id)
  )
}
function byReturn(a: Quote, b: Quote) {
  return (
    b.net - a.net ||
    a.days - b.days ||
    stable(a.order.depot.b.id, b.order.depot.b.id)
  )
}

// Match each distinct bid against a regional price book. A rejected remainder
// advances once through the book, without repricing or rebuilding the market.
function allocate(
  item: number,
  orders: Request[],
  quotes: Quote[],
  bids: Quote[],
  premium: ReturnType<typeof sourceRisk>,
  award: (item: number, quote: Quote) => void,
  auction?: GroundAuction,
  sales?: GroundSales,
  settled?: () => number,
  first?: FirstBid,
  checkFlights = false,
) {
  // Each order owns a contiguous range. Keep the cursor relative to its
  // start because the second and later attempts count as alternate sales.
  // Wasm already ranked the spot ladders. Flight bookings can only drop
  // a whole range, and their ceiling is independent of seller order.
  // A flight or contract may have consumed all demand or all usable
  // budgets. Do the opening round's live check before ranking sellers.
  if (!auction && settled && !canRetry(orders, orders.length, item)) return
  if (!auction) for (let k = 0; k < orders.length; k++) {
    const o = orders[k]
    if (!(o.quantity > 0)) continue
    if (o.end - o.start < 2) continue
    // A competing flight can affect stock and thus source risk, but
    // cannot change the original quotes or their relative price order.
    const best = o.best!, second = o.runner!
    const leader = quotes[best]
    let chosen = best
    const rival = quotes[second]
    if (rival.assessed <= leader.landed * 1.08 * 1.01) {
      const origin = leader.supply.depot.b.ownerId
      // If the runner-up qualifies, every other alternative ranks behind it.
      // Keep offers from the same country or over 30 days later as fallbacks.
      const alternative = rival.days <= leader.days + 30 &&
        rival.supply.depot.b.ownerId !== origin
      const risk = alternative || o.end - o.start > 2
        ? premium(o.depot.b, origin, item) : 0
      if (risk) {
        const ceiling = leader.landed * (1 + risk)
        if (alternative && rival.landed <= ceiling) chosen = second
        else for (let j = o.start; j < o.end; j++) {
          const q = quotes[j]
          if (q.landed > ceiling || q.days > leader.days + 30 ||
            q.supply.depot.b.ownerId === origin) continue
          if (chosen === best || byCost(q, quotes[chosen]) < 0) chosen = j
        }
      }
    }
    // Rotate, never swap: equal fallback offers retain their original order.
    const winner = quotes[chosen]
    for (let j = chosen; j > o.start; j--) quotes[j] = quotes[j - 1]
    quotes[o.start] = winner
    // We already know the next choice, including when the risk premium
    // promoted a different supplier. Keep the rest stable and defer sorting
    // until a buyer actually needs a third offer.
    if (o.end - o.start > 2) {
      const fallback = chosen === best ? second : best
      const index = fallback < chosen ? fallback + 1 : fallback
      const runner = quotes[index]
      for (let j = index; j > o.start + 1; j--) quotes[j] = quotes[j - 1]
      quotes[o.start + 1] = runner
    }
  }
  // Only orders with unexamined quotes can bid again. Compact the
  // scratch list in place, preserving tie order and the linked lots.
  let active = orders.length
  while (active) {
    let count = 0
    let next = 0
    if (auction) {
      const round = first ?? auction.round(active, orders, quotes, bids, item, premium, checkFlights)
      checkFlights = false
      first = undefined
      count = round.count
      active = round.next
      sales!.prepare(item, bids, count, manualReceipt, settled!())
    } else {
      for (let j = 0; j < active; j++) {
        const o = orders[j]
        if (!(o.quantity > 0)) continue
        while (o.start + o.next < o.end) {
          // A sale that satisfies the entire order never sorts its tail.
          // A seller may also sell out before this order's first turn.
          if (o.next === 2 && o.end - o.start > 3)
            rank(quotes, byCost, o.start + 2, o.end)
          const q = quotes[o.start + o.next++]
          if (q.supply.quantity > 0) {
            bids[count++] = q
            if (o.start + o.next < o.end) orders[next++] = o
            break
          }
        }
      }
      active = next
      if (count > 1) rank(bids, byReturn, 0, count)
    }
    for (let k = 0; k < count; k++) award(item, bids[k])
    if (!auction && active && settled && !canRetry(orders, active, item)) return
  }
}

function prepareLots(
  w: World,
  trading: Region[],
  i: number,
  demand: number,
  highest: number,
  ordered: Request[],
) {
  let competitive = false
  const baseFreight = 0.008 * products[i].mass
  // Keep the price and remaining quantities with each depot while the
  // current product is on the market. No per-product map rebuild.
  for (let r = 0; r < trading.length; r++) {
    const region = trading[r]
    // Without opening orders there are no eligible contracts either.
    // Pooled sites still need their industrial shortfall after clearing.
    if (!demand) {
      if (i >= 5 && region.sites.length > 1) {
        region.need = 0
        for (const { b } of region.sites)
          if (b.plant.inputs[i] > 0)
            region.need += Math.max(0, Math.min(b.plant.inputs[i], storeGoal(b, i)))
      }
      continue
    }
    region.need = region.value = 0
    for (let k = 0; k < region.sites.length; k++) {
      const depot = region.sites[k]
      depot.order = depot.offer = undefined
      const { b, flow, share } = depot
      if (i >= 5 && region.sites.length > 1 && b.plant.inputs[i] > 0) {
        region.need += Math.max(0, Math.min(b.plant.inputs[i], storeGoal(b, i)))
        region.value = Math.max(region.value, depot.processing![i])
      }
      const left = flow.ordered[i]
      if (left > 0) {
        const bid = depot.bids[i]
        // Each depot has at most one request and one offer per item.
        // The previous auction is over; never carry quotes or links.
        const order = (depot.requestBuffer ??= {
          depot,
          budget: 0,
          demand: undefined,
          maxUnit: 0,
          cheapest: 0,
          best: 0,
          runner: 0,
          left: 0,
          quantity: 0,
          resale: undefined,
          bid: 0,
          nextLot: undefined,
          fundsAt: -1,
          cash: NaN, // valid only at the matching bank revision
          start: 0,
          end: 0,
          next: 0,
        })
        order.budget = depot.allocated?.[i] ?? (share < 1 ? share * left * bid : Infinity)
        order.demand = undefined
        order.left = left
        order.quantity = order.start = order.end = order.next = 0
        order.resale = depot.resale?.get(i)
        order.bid = bid
        order.nextLot = undefined
        order.fundsAt = -1
        depot.order = order
        ordered.push(order)
      }
      if (!depot.available) continue
      const held = stock(b, i)
      if (!(held > 0)) continue
      // Even an immediate domestic delivery has a freight floor. Keep
      // the same grouping as localFreight. A warehouse which also buys
      // still participates in the eligibility check if its ask cannot win.
      const at = depot.opening ? openingLot(w, depot, i, held) : 0
      const ask = at ? depot.opening![at + 17] : depot.row.ask(i)
      const domesticFreight = at ? depot.opening![at + 32] : baseFreight + ask * 0.008
      const minimum = at ? depot.opening![at + 34] : ask >= 0 ? ask + domesticFreight : ask
      if (minimum >= highest && !(left > 0)) continue
      let free: number
      if (at) free = depot.opening![at + 35]
      else {
        const owned = merchantOffer(w, b, i, held)
        if (!(b.plant.target[i] > 0 || owned > 0 || depot.resale?.has(i)))
          continue
        free = released(
          w,
          b,
          i,
          Math.max(owned, freeStock(b, i, depot.row, held)),
          depot.row.arrivals?.[i] ?? 0,
          held,
        )
      }
      if (!(free > 0)) continue
      const offer = (depot.supplyBuffer ??= {
        depot,
        left: 0,
        quantity: 0,
        nextLot: undefined,
        checked: undefined,
        head: undefined,
        inspectAt: -1,
        movedAt: 0,
        ask: 0,
        minimum: 0,
        domesticFreight: undefined,
        foreignFreight: undefined,
        preference: 1,
        owners: false,
        keep: 0,
        use: 0,
      })
      offer.left = free
      offer.quantity = 0
      offer.nextLot = offer.head = undefined
      offer.inspectAt = -1
      offer.movedAt = 0
      offer.checked = free <= held ? 'opening' : undefined
      offer.ask = ask
      offer.minimum = minimum
      // Basic resources still use the exact endpoints and road access.
      offer.domesticFreight = i < 5 ? undefined : domesticFreight
      offer.foreignFreight = i < 5 ? undefined : at ? depot.opening![at + 33] : baseFreight + ask * 0.025
      if (minimum < highest) competitive = true
      const plant = workshop(b, i)
      offer.owners = !!plant?.accounts
      offer.preference = w.companies && plant && plant.lots.length > 1
        ? 1 - 0.01 * workplaceSignal(w.companies, plant)
        : 1
      offer.keep = Math.min(free, b.plant.inputs[i])
      offer.use = depot.processing![i]
      depot.offer = offer
    }
  }
  return competitive
}

function groupContracts(contracts: Agreement[], nodes: Map<string, Depot>) {
  const due: Agreement[][] = []
  for (let i = 0; i < products.length; i++) due.push([])
  // A contract without an opening order cannot enter this clearing.
  // Retain precedence among the remaining contracts.
  for (let j = 0; j < contracts.length; j++) {
    const a = contracts[j]
    const to = nodes.get(a.to)
    if (to && to.flow.ordered[a.item] > 0) due[a.item].push(a)
  }
  return due
}

export function groundMarket(
  w: World,
  contracts: Agreement[] | LocalQueue,
  incoming: Map<string, Float64Array>,
  _locked: Map<string, number>,
  resales: Map<Port, Map<number, ResaleBid>> = new Map(),
  trySpace?: (
    to: Port,
    i: number,
    quantity: number,
    maxLanded: number,
  ) => number,
  orders = new OrderBook(),
  hasFlight?: (body: string, item: number) => boolean,
  premium = sourceRisk(w),
  review?: Review,
) {
  const forecasts = review?.quotes(w)
  const state: GroundState = {
    day: w.day,
    flows: {},
    transit: w.ground?.transit ?? [],
  }
  w.ground = state
  const trucks = new Map<string, GroundLoad>()
  const bodies = new Map<string, Region[]>()
  const regions: Region[] = []
  const queue = Array.isArray(contracts) ? undefined : contracts
  const depots: Depot[] = []
  const nodes = new Map<string, Depot>()
  const remaining = new Map<Port, number[]>()
  // Loan liquidity is shared by clients of a bank, not by every port
  // on the surface. Ports without a bank draw only their own balances.
  const lenders = new Map<object, { revision: number }>()
  let arrivals = wasm?.world ? undefined : arrivalIndex(w)
  const wasmGaps = wasm?.world ? new GroundGaps() : undefined
  const requested = new Uint8Array(products.length)
  const gaps: Region[][] = products.map(() => [])
  let manualHandling = false
  for (const members of productionAreas(w)) {
    requested.fill(0)
    const region: Region = {
      sites: [],
      need: 0,
      value: 0,
      inventory: 0,
      shared: [],
    }
    for (const b of members) {
      if (!open(b) || !onSurface(b)) continue
      const lender = w.factions[b.ownerId]?.bank ?? b
      let credit = lenders.get(lender)
      if (!credit) lenders.set(lender, (credit = { revision: 0 }))
      const depot: Depot = {
        credit,
        remaining: row(),
        resale: resales.get(b),
        row: orders.at(b),
        opening: orders.openingPlans?.get(b)?.data,
        region,
        b,
        flow: (state.flows[b.id] = flow()),
        pending: incoming.get(b.id),
        sent: 0,
        emergency: false,
        manualRoom: 0,
        received: 0,
        domesticDays: 0,
        foreignDays: 0,
        bids: row(),
        order: undefined,
        offer: undefined,
        processing: undefined,
        requestBuffer: undefined,
        supplyBuffer: undefined,
        share: 1,
        available: canExport(w, b),
        // No desk closes or settles past dues during clearing. New cargo
        // has escrow and new external debts mature at least 90 days later.
        closed: b.businesses?.商社?.state === '閉鎖',
        eligible: canImport(w, b),
      }
      depot.row.arrivals = arrivals?.orders.get(b.id)
      if (queue) depots[queue.slots.get(b)!] = depot
      else nodes.set(b.id, depot)
      // Price the entire initial shopping list before allocating credit.
      // If all invoices would exceed cash, apportion it rather than spending
      // it all on the first commodity in the catalogue.
      if (!wasmGaps) {
        const speculative = depot.resale
        for (let i = 0; i < products.length; i++) {
          // List industrial requirements before shipping, even if an
          // incoming load already covers the whole initial order. Read
          // final holdings only after the last sale of this commodity.
          if (b.plant.inputs[i] > 0) {
            const users = gaps[i]
            if (users[users.length - 1] !== region) users.push(region)
          }
          const trade = speculative?.get(i)
          if (!(b.plant.target[i] > 0 || trade)) continue
          const order = trade?.quantity ??
            depot.row.order(i, depot.pending?.[i] ?? 0, depot.bids)
          if (!(order > 0)) continue
          requested[i] = 1
          depot.flow.ordered[i] = order
          if (trade) depot.bids[i] = trade.bid
        }
      }
      region.sites.push(depot)
      remaining.set(b, depot.remaining)
    }
    if (!region.sites.length) continue
    region.sites.sort((a, b) => stable(a.b.id, b.b.id))
    if (!wasmGaps && region.sites.length > 1) capOrders(region, requested, orders.openingPlans)
    regions.push(region)
    const body = region.sites[0].b.bodyId
    const list = bodies.get(body)
    if (list) list.push(region)
    else bodies.set(body, [region])
  }
  // All opening requests have now been priced. Even a booking for a
  // different product can change the stock of a port's fuel or parts.
  orders.finishOpening()
  if (wasmGaps) {
    const singles = new Set<Region>()
    for (const book of bodies.values())
      if (book.length === 1 && book[0].sites.length === 1) singles.add(book[0])
    orders.prepareGround(remaining.keys())
    openGround(w, regions, singles)
  }
  // Only two or more surface ports can trade by land. Singletons still
  // contribute to demand, industrial losses and ship orders.
  const markets: { book: Region[]; demand: Uint8Array; highest: Float64Array }[] = []
  for (const book of bodies.values()) {
    if (book.length === 1 && book[0].sites.length === 1) {
      const site = book[0].sites[0]
      const outstanding = site.remaining
      for (let i = 0; i < products.length; i++) {
        const amount = site.flow.ordered[i]
        site.flow.unmet[i] = amount
        if (amount > 0) outstanding[i] = amount
      }
      continue
    }
    // A bid opens only the surface on which it was placed. A shortage on
    // another body cannot use these offers, even under a fixed contract.
    const demand = new Uint8Array(products.length)
    const highest = new Float64Array(products.length)
    markets.push({ book, demand, highest })
    book.sort((a, b) => stable(a.sites[0].b.ownerId, b.sites[0].b.ownerId))
    for (const region of book) {
      for (const depot of region.sites) {
        let total = 0, volume = 0
        for (let i = 0; i < products.length; i++) {
          const amount = depot.flow.ordered[i]
          if (amount > 0) {
            demand[i] = 1
            if (depot.bids[i] > highest[i]) highest[i] = depot.bids[i]
          }
          if (!wasmGaps) {
            total += amount * depot.bids[i]
            if (!depot.row.handling) volume += products[i].mass * depot.b.plant.target[i]
          }
        }
        if (!wasmGaps) {
          // Only markets with multiple ports need handling capacity.
          const handling = depot.row.handling ?? handlingCapacity(depot.b, volume)
          const { capacity, manualRoom } = handling
          depot.sent = depot.received = capacity
          depot.manualRoom = manualRoom
          depot.emergency = manualRoom > 0
          if (depot.emergency) manualHandling = true
          depot.domesticDays = 'service' in handling ? Math.ceil(3 / handling.service) : handling.domesticDays
          depot.foreignDays = 'service' in handling ? Math.ceil(8 / handling.service) : handling.foreignDays
          // Cash alone is a lower bound on approved funds at an open
          // desk. Only price the credit line if it can affect the share.
          if (total > 0 && (!depot.eligible || total > (depot.b.merchants ?? 0))) {
            const cash = depot.eligible ? approvedRoom(w, depot.b, depot.row.funding) : 0
            if (total > cash) depot.share = cash / total
          }
        }
        if (!wasmGaps && (depot.available || region.sites.length > 1))
          depot.processing = processingValue(depot.b)
      }
    }
  }
  const due = Array.isArray(contracts) ? groupContracts(contracts, nodes) : undefined
  // Scratch lists do not escape the synchronous auction.
  const ordersForItem: Request[] = [],
    sellersForItem: Supply[] = []
  // Contract quotes are consumed immediately. Spot quotes live until
  // allocate finishes for this item on this body, never across auctions.
  const buffer = wasm?.world ? undefined : spotBuffer(w)
  const quotes = buffer?.rows ?? []
  // A nested market must acquire its own rows until this auction ends.
  if (buffer) buffer.rows = undefined
  const spot = wasm?.world ? new QuoteBook() : undefined
  const auction = spot && Array.isArray(contracts)
    ? new GroundAuction(new Set([...nodes.keys(), ...contracts.map(a => a.from)]))
    : undefined
  const sales = spot ? new GroundSales(w) : undefined
  const bids: Quote[] = []
  const ordered: Request[] = []
  let contractQuote: Quote | undefined
  // Share the settlement counter and the buffers only within this clearing.
  // The per-item loops keep their cursors local, including on a retry.
  let settlement = 0
  let regularQuote: Quote | undefined
  // Most surfaces have no emergency handling. A normal quote can go
  // straight to settlement without setting up a fallback voyage.
  let trade: typeof tryManual = settle
  const settled = () => settlement
  function tryManual(
    i: number,
    q: Quote,
    supply: Supply,
    order: Request,
    terms?: Agreement,
  ) {
    const buyer = order.depot
    const manual = manualReceipt(buyer, i)
    const before = order.left
    const sold = settle(i, q, supply, order, terms, manual)
    if (
      !manual || buyer.received <= 0 || buyer.manualRoom > 1e-9 ||
      order.left <= 0 || supply.left <= 0
    ) return sold
    // A working terminal may carry the remainder, at its own price and
    // delivery date. Keep the remaining order, escrow and contract cap.
    const left = (terms?.quantity ?? Infinity) - (before - order.left)
    if (!(left > 0)) return sold
    const regular = quote(w, supply, order, i, regularQuote, terms, true)
    if (!regular) return sold
    regularQuote = regular
    return settle(i, regular, supply, order, terms, false, left) || sold
  }
  function settle(
    i: number,
    q: Quote,
    supply: Supply,
    order: Request,
    terms?: Agreement,
    manual = false,
    contractLimit = terms?.quantity ?? Infinity,
  ) {
    const mass = products[i].mass
    const { price, unit } = q
    const seller = supply.depot,
      buyer = order.depot,
      from = seller.b,
      to = buyer.b
    if (terms && !supply.checked) checkSupply(w, supply, i, 'opening')
    if (sales) return settleLedger(i, q, supply, order, terms, manual, contractLimit)
    const closed = buyer.closed
    if (!closed && !buyer.eligible) return
    // Linked lots can exhaust a terminal before the next order reaches
    // it. Keep the stock check above, even when nothing can ship.
    const roomLeft = manual ? buyer.manualRoom : buyer.received
    if (!(roomLeft > 0) || (mass > 0 && !(seller.sent > 0))) return
    if (!(supply.left > 0)) return
    const margin = closed ? Math.min(order.bid, to.plant.price[i]) - q.landed : 0
    if (closed && !(margin > 0)) return
    // Supplemental credit only covers the part above ordinary cash.
    if (
      !terms &&
      !closed &&
      order.budget === 0 &&
      (to.merchants ?? 0) >= Math.min(supply.left, order.left) * unit
    )
      return
    let free = supply.left
    if (!terms && supply.use >= q.net) {
      const region = seller.region
      if (i >= 5 && region.sites.length > 1) {
        if (buyer.region !== region)
          free = Math.min(free, region.inventory - region.need)
      } else free -= supply.keep
    }
    if (!(free > 0)) return
    const limit = mass > 0 ? Math.min(seller.sent, roomLeft) / mass : Infinity
    const room = i < 5 ? to.reserves[resources[i]] - stock(to, i) : Infinity
    if (!(room > 0)) return
    if (!terms) {
      free = exportable(w, from, to, i, free)
      if (!(free > 0)) return
    }
    // A closed desk can receive a proposal but cannot place an order.
    // Keep only the best available lot, never book a hypothetical sale.
    if (closed) {
      // With no stock, metered use may be zero despite an unpaid
      // maintenance bill or a continuing household deficit.
      if (manual && to.kind === 'city' && to.damage >= 0.65 && i < 5 && margin > 0 && to.labor?.force) {
        const r = resources[i]
        const gap = Math.max(0, -30 * to.balance[r], to.maintenance?.[r] ?? 0)
          - to.stock[r] - (i === 3 ? pantry(to) : 0) - (buyer.pending?.[i] ?? 0)
        const lot = gap > 0 ? Math.min(
          free, order.left, limit, room, gap, contractLimit,
          exportLimit(from, i, price), reopeningRoom(w, to) / unit,
        ) : 0
        if (lot > 0)
          buyer.flow.reliefMargin = Math.max(buyer.flow.reliefMargin ?? 0, lot * margin)
      }
      const volume = Math.min(free, order.left, limit, room, to.plant.used[i])
      if (volume > 0 && margin > 0)
        buyer.flow.entryMargin = Math.max(
          buyer.flow.entryMargin ?? 0,
          volume * margin,
        )
      return
    }
    return purchase(i, q, supply, order, terms, manual, contractLimit, free, limit, room)
  }

  // Both spot awards and standing contracts reach the same funding and
  // posting code. Review the live account after the previous transaction.
  function purchase(
    i: number,
    q: Quote,
    supply: Supply,
    order: Request,
    terms: Agreement | undefined,
    manual: boolean,
    contractLimit: number,
    free: number,
    limit: number,
    room: number,
  ) {
    const seller = supply.depot, buyer = order.depot
    const from = seller.b, to = buyer.b
    const { price, days, unit } = q
    const mass = products[i].mass
    const volume = Math.min(
      free,
      order.left,
      exportLimit(from, i, price),
      limit,
      contractLimit,
      room,
    )
    if (!(volume > 0)) return
    // A spot approval is local to one port, item and bank revision.
    // Contract terms precede space bookings and never cache.
    // A fully cash-covered lot needs no bank quote. Keep the strict
    // inequality for floating-point ties. Never cache this lower
    // bound for a larger lot.
    const merchants = to.merchants ?? 0
    let cash = merchants
    let check: ImportCheck | undefined
    const full = volume * unit
    // Non-food supplier credit is capped by last period's turnover.
    // Neither credit nor food aid is available to a desk in deficit.
    const external = days <= 30 && !order.resale && from.ownerId !== to.ownerId &&
      merchants >= 0 && (i === 3 || (to.office?.last?.sales ?? 0) > 0)
    // Without supplemental credit the budget alone can bind. Do not
    // cache a cash-only lower bound as a quote for later lots.
    if (!(cash > full)) {
      if (terms) {
        // No per-item budget applies to an existing agreement. A strict
        // surplus after protecting payroll covers the entire invoice
        // without quoting a loan. fundImport still draws the actual funds.
        cash += merchantReserves(to)
        if (!(cash > full)) {
          check = buyer.row.funding
          cash = approvedRoom(w, to, check, cash)
        }
      } else if (external || !(cash > order.budget)) {
        if (order.fundsAt !== buyer.credit.revision) {
          check = buyer.row.funding
          order.cash = approvedRoom(w, to, check)
          order.fundsAt = buyer.credit.revision
        }
        cash = order.cash
      }
    }
    const ordinary = Math.max(
      0,
      Math.min(cash, terms ? Infinity : order.budget),
    )
    const offer =
      external && full > cash
        ? externalOffer(w, from, to, i, price)
        : undefined
    // Additional funds are tied to this invoice. Only spend this item's
    // share of ordinary cash and never borrow the share reserved for others.
    const extra = offer ? Math.min(offer.limit, full - cash) : 0
    // At equality the rounded product can divide back to a slightly
    // smaller lot. Only skip the division on a strict surplus.
    const amount = ordinary > full ? volume : Math.min(volume, (ordinary + extra) / unit)
    if (!(amount > 0)) return
    const arrive = w.day + Math.max(0, days - 30)
    const bill = amount * unit
    if (offer && bill > ordinary) {
      if (!financeDelivery(w, from, to, bill, ordinary, offer, check)) return
    } else if (
      !Number.isFinite(bill) ||
      bill < 0 ||
      (!(bill <= merchants) && !fundImport(w, to, bill, arrive, undefined, check))
    )
      return
    settlement++
    if (!terms) {
      // A purchase can reduce the common bank limit. Selling changes
      // only the seller's own cash or reserves, never its bank balance.
      buyer.credit.revision++
      if (seller.order) seller.order.fundsAt = -1
      supply.movedAt = settlement
    }
    supply.left -= amount
    // With no fresh lots, stock and the validated offer both lose the
    // same quantity. Receipts invalidate the check in dispatch, and a
    // competing voyage changes phase before the next spot award.
    supply.checked = !seller.row.arrivals?.[i] && !w.resale?.[from.id]?.[i]
      ? phase : undefined
    order.left -= amount
    if (!terms && i >= 5) {
      seller.region.inventory -= amount
      if (days <= 30) buyer.region.inventory += amount
    }
    order.budget -= Math.min(ordinary, bill)
    seller.sent -= amount * mass
    if (manual) buyer.manualRoom -= amount * mass
    else buyer.received -= amount * mass
    if (from.ownerId !== to.ownerId) seller.flow.exports[i] += amount
    if (q.order.next > 1) buyer.flow.alternate[i] += amount
    dispatch(i, q, supply, order, amount, arrive, terms)
    return true
  }

  function settleLedger(
    i: number,
    q: Quote,
    supply: Supply,
    order: Request,
    terms: Agreement | undefined,
    manual: boolean,
    contractLimit: number,
  ) {
    const seller = supply.depot, buyer = order.depot
    const from = seller.b, to = buyer.b
    const { result, offer, transfer, funding } = sales!.quote(
      i, q, supply, order, manual, !!terms, contractLimit, settlement,
    )
    if (result[0] !== 1) {
      if (result[1] > 0)
        buyer.flow.entryMargin = Math.max(buyer.flow.entryMargin ?? 0, result[1])
      if (result[2] > 0)
        buyer.flow.reliefMargin = Math.max(buyer.flow.reliefMargin ?? 0, result[2])
      return
    }
    const [, amount, ordinary, bill, arrive] = result
    if (offer && bill > ordinary) {
      if (!financeDelivery(w, from, to, bill, ordinary, offer)) return
    } else if (bill < 0 || (bill > (to.merchants ?? 0) && !fundGroundImport(w, to, bill, arrive, funding))) return
    sales!.commit(supply, transfer)
    settlement++
    supply.left = result[5]
    supply.checked = undefined
    order.left = result[6]
    if (Number.isFinite(order.budget)) order.budget = result[7]
    seller.sent = result[8]
    if (manual) buyer.manualRoom = result[9]
    else buyer.received = result[9]
    if (!terms && i >= 5) {
      seller.region.inventory -= amount
      if (q.days <= 30) buyer.region.inventory += amount
    }
    if (from.ownerId !== to.ownerId) seller.flow.exports[i] += amount
    if (q.order.next > 1) buyer.flow.alternate[i] += amount
    dispatch(i, q, supply, order, amount, arrive, terms, result, transfer)
    return true
  }

  // One row per clearing. Keep the amounts numeric across the hot
  // dispatch/posting boundary; only delayed parcels retain a copy.
  const delivery = {
    sourceSlot: -1,
    targetSlot: -1,
    quantity: NaN,
    unitPrice: NaN,
    cost: NaN,
    shipping: NaN,
    upstreamFreightCr: NaN,
  }

  // Only funded lots reach dispatch. The allocation loop can award a
  // different physical pair than the heads used to compute the quote.
  function dispatch(
    i: number,
    q: Quote,
    supply: Supply,
    order: Request,
    amount: number,
    arrive: number,
    terms?: Agreement,
    invoice?: Float64Array,
    transfer?: GroundTransfer,
  ) {
    const { days, price, freight, unit } = q
    const from = supply.depot.b,
      buyer = order.depot,
      to = buyer.b
    const p = from.plant
    const shipping = invoice?.[10] ?? amount * freight
    const cost = invoice?.[11] ?? (p.unitCost?.[i] ?? p.price[i]) * amount + shipping
    const upstream = invoice?.[12] ?? (p.embeddedFreight?.[i] ?? 0) * amount
    const origins = days > 30 ? departureMix(from, i) : undefined
    if (!transfer) move(from, i, -amount)
    const shipped = transfer?.ship(from, i, days <= 30)
    shipResale(w, from, i, amount)
    if (order.resale) order.resale.quantity = order.left
    const owners = transfer ? shipped
      : days > 30 ? consign(from, i, amount)
      : phase === 'opening' && supply.owners === false ? undefined
      : loadOwners(from, i, amount)
    if (terms) fillLocalOrder(w, terms, amount, price, owners, days > 30, order.demand)
    else if (!order.resale) {
      // A spot shipment can only attach to a newly opened agreement.
      terms = placeOrder(
        w,
        from,
        to,
        i,
        amount,
        price,
        'spot',
        undefined,
        owners,
        days > 30,
      )
    }
    // Normal traffic completes within the 30-day accounting period.
    if (days <= 30) {
      const prior = buyer.offer
      if (prior && !transfer && prior.movedAt !== undefined) {
        // Resolve a pending inspection before incoming stock can change
        // the released quantity. An outgoing sale already checked stock.
        if (prior.left > 0 && prior.checked !== phase &&
          (prior.head ?? prior).inspectAt! >= prior.movedAt)
          checkSupply(w, prior, i, phase)
        prior.movedAt = settlement
      }
      if (transfer) transfer.receive(to, i)
      else move(to, i, amount)
      if (buyer.offer) buyer.offer.checked = undefined
      const direct = !transfer && owners ? landOwners(from, i, owners, 1) : 0
      delivery.sourceSlot = supply.depot.row.posting
      delivery.targetSlot = buyer.row.posting
      delivery.quantity = amount
      delivery.unitPrice = price
      delivery.cost = cost
      delivery.shipping = shipping
      delivery.upstreamFreightCr = upstream
      recordDelivery(
        w,
        from,
        to,
        i,
        delivery,
        !!order.resale,
        direct,
        q.duty,
        transfer,
      )
      if (arrivals) postArrival(w, arrivals, buyer.row)
    } else {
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
      let manifest = incoming.get(to.id)
      if (!manifest)
        incoming.set(to.id, (manifest = new Float64Array(products.length)))
      manifest[i] += amount
      const parcel: Parcel = {
        manifest: owners,
        origins,
        resale: !!order.resale,
        item: i,
        quantity: amount,
        price,
        shipping,
        upstream,
        cost,
        quality: p.quality?.[i] ?? 1,
        goods: invoice?.[13] ?? p.price[i] * amount,
        invoice: invoice?.[3] ?? amount * unit,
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
      if (transfer) {
        parcel.escrow = transfer.debit
        to.merchants = transfer.balance
      } else hold(to, parcel, parcel.invoice)
      load.items.push(parcel)
    }
  }

  function honor(i: number, q: Quote, a: Agreement) {
    const { supply: source, order } = q
    const to = order.depot
    if (!(source.left > 0 && order.left > 0)) return
    const requested = order.left
    if (trade === settle && i >= 5 && !to.closed && q.days <= 30) {
      // The named pair has just cleared the price and reception checks.
      // No pooling, export quota, manual handling or basic-store capacity
      // applies to this immediate contract. Stock and throughput are live.
      if (!source.checked) checkSupply(w, source, i, 'opening')
      if (!to.eligible || !(source.left > 0 && to.received > 0)) return
      const mass = products[i].mass
      const limit = mass > 0 ? Math.min(source.depot.sent, to.received) / mass : Infinity
      if (!(limit > 0)) return
      purchase(i, q, source, order, a, false, a.quantity, source.left, limit, Infinity)
    } else trade(i, q, source, order, a)
    if (order.left < requested && !to.region.shared[i]) {
      const goal = storeGoal(to.b, i)
      const cap = 0.22 * goal
      if (cap <= order.left) return
      const gap = depletion(to.b, i, goal)
      if (gap <= order.left) return
      const rest = Math.min(cap, gap - (incoming.get(to.b.id)?.[i] ?? 0))
      if (rest > order.left) {
        to.flow.ordered[i] += rest - order.left
        order.left = rest
      }
    }
  }

  function honorBatch(i: number, count: number) {
    sales!.prepare(i, quotes, count, manualReceipt, settlement)
    for (let j = 0; j < count; j++) {
      const q = quotes[j], a = q.agreement!
      const { supply, order } = q, d = order.depot
      if (!(supply.left > 0 && order.left > 0)) continue
      if (!(d.received > 0 || (manualReceipt(d, i) && d.manualRoom > 0))) continue
      // A previous delivery can blend the buyer's or the seller's grade.
      // Handling capacity only falls; other quote terms are fixed this round.
      const grade = relativeGrade(supply.depot.b, d.b, i)
      // Only closed desks use the landed value for a contract. Otherwise
      // a capped grade or an improved grade on an accepted fixed price
      // cannot change either the invoice or its admissibility.
      const unchanged = grade === q.grade || (!d.closed && (
        (grade >= 1 && q.grade! >= 1) ||
        (q.price > 0 && !a.reprice && grade > q.grade!)
      ))
      if (!unchanged) {
        const revised = quote(w, supply, order, i, contractQuote, a)
        if (revised) {
          contractQuote = revised
          honor(i, !d.closed && revised.price === q.price ? q : revised, a)
        }
      } else if (q.price) honor(i, q, a)
    }
  }

  function fillContracts(i: number, rows: Agreement[]) {
    // Sorting only within the commodity preserves contract precedence.
    if (auction) {
      honorBatch(i, contractQuotes(w, i, rows, nodes, auction, quotes, manualReceipt))
      return
    }
    if (rows.length > 1) rankContracts(rows)
    for (const a of rows) {
      const from = nodes.get(a.from),
        to = nodes.get(a.to)
      if (!from || !to || from.b.bodyId !== to.b.bodyId) continue
      fulfill(i, a, from, to)
    }
  }

  function fillQueue(i: number, queue: LocalQueue) {
    const calls = queue.items[i]
    let kept = 0
    for (let j = 0; j < calls.length; j++) {
      const call = calls[j], a = call.agreement
      if (a.state === '終了') continue
      if (kept !== j) calls[kept] = call
      kept++
      if (call.turn !== queue.turn) continue
      const from = depots[call.source], to = depots[call.target]
      // A surface without opening orders does not prepare any new
      // lots. Never consume the previous product’s scratch order there.
      if (to && to.flow.ordered[i] > 0 && from) fulfill(i, a, from, to, call.quoteAt)
    }
    calls.length = kept
  }

  function fulfill(i: number, a: Agreement, from: Depot, to: Depot, at = 0) {
    const source = from.offer,
      order = to.order
    if (!source || !order || order.resale || !(order.left > 0)) return
    if (!(source.left > 0) || source.minimum! >= order.bid) return
    // Monthly use and output stay fixed through all deliveries to one
    // buyer. Holdings, quality and funding can change on every delivery.
    if (!(order.demand ??= lineDemand(to.b, i))) return
    const prior = forecasts && at ? contractPrice(w, forecasts, at, i, a, source, order, contractQuote) : null
    const q = prior === null ? quote(w, source, order, i, contractQuote, a) : prior
    if (q) {
      contractQuote = q
      honor(i, q, a)
    }
  }

  let phase: Inspection = 'opening'
  function award(item: number, q: Quote) {
    // A clearance may span several origins and destinations. No city
    // inspects the losing countries or rebuilds their price ladders.
    if (!(q.supply.quantity > 0)) return
    // Every linked lot in a quote shares its region and delivery date.
    // A manual receipt can retry at a different price, so retain the
    // full path for those auctions and for the optional Wasm ledger.
    const ordinary = trade === settle
    const seller = q.supply.depot, buyer = q.order.depot
    const foreign = seller.b.ownerId !== buyer.b.ownerId
    const blocked = ordinary && (
      (item >= 5 && seller.region.sites.length > 1 &&
        seller.region !== buyer.region && q.supply.use >= q.net &&
        seller.region.inventory <= seller.region.need) ||
      (foreign && w.regionalPolicy?.byOwner[seller.b.ownerId]?.restricted[item])
    )
    for (
      let order: Request | undefined = q.order;
      order;
      order = order.nextLot
    ) {
      if (!(order.left > 0)) continue
      // All linked offers have the same country and delivery date.
      // Only a completed sale can change eligibility within this bid.
      let ready = ordinary
        ? !blocked && (order.budget > 0 || order.depot.closed || (foreign && q.days <= 30)) &&
          canSettle(order, item, q.unit)
        : eligible(order, item, q)
      // A foreign regular buyer cannot be a member of the selling
      // region or have an excluded resale outlet. If it cannot pay,
      // mark the whole group once instead of walking all its depots.
      // Inspect a lot only at its next sale or before its next receipt.
      if (!ready && ordinary && foreign && !order.resale) {
        q.supply.inspectAt = settlement
        continue
      }
      for (let lot: Supply | undefined = q.supply; lot; lot = lot.nextLot) {
        if (
          !(lot.left > 0) ||
          lot.depot === order.depot ||
          lot.depot.b.id === order.resale?.outlet
        )
          continue
        // Keep the stock clamp even on rejection. Another purchase at
        // the same warehouse can change its fresh stock before a retry.
        if (lot.checked !== phase) checkSupply(w, lot, item, phase)
        if (!ready) continue
        const before = order.left
        if (!trade(item, q, lot, order)) {
          // The first lot may have obtained a fresh bank ceiling. If
          // it covers the whole remainder, no sibling lot can use aid.
          if (ordinary && order.budget <= 0 && order.fundsAt === order.depot.credit.revision &&
            order.cash >= order.left * q.unit) ready = false
          continue
        }
        const sold = before - order.left
        q.order.quantity -= sold
        q.supply.quantity -= sold
        if (!(order.left > 0)) break
        if (lot.nextLot) ready = ordinary
          ? (order.budget > 0 || (foreign && q.days <= 30)) &&
            canSettle(order, item, q.unit)
          : eligible(order, item, q)
      }
    }
  }

  function clearSpot(i: number, book: Region[]) {
    const orders = ordersForItem,
      sellers = sellersForItem
    let separate = true
    orders.length = sellers.length = 0
    // When a buyer also sells this same item, a later receipt may
    // affect cash or the stock clamp. Keep every bid in that case.
    const shipping =
      i >= 5 &&
      trySpace &&
      (!hasFlight || hasFlight(book[0].sites[0].b.bodyId, i))
        ? trySpace
        : undefined
    if (auction) {
      separate = poolLots(book, i, orders, !!shipping, (seller, order, days, grade, cost) => {
        const from = seller.depot.b, to = order.depot.b
        const freight = i < 5 ? localFreight(from, to, i, seller.ask) : cost
        if (seller.ask + freight >= order.bid) return
        spot!.add(seller, order, days, freight, grade,
          days <= 30 ? 1 : retention(i, days - 30),
          tariff(w, from.ownerId, to.ownerId, i))
      })
    }
    else for (let j = 0; j < book.length; j++) {
      const region = book[j]
      // For a shared input the outside bid competes against the value
      // of using it anywhere in the region. Reserve only the amount
      // that is actually needed after honouring committed orders.
      region.inventory = 0
      if (i >= 5 && region.sites.length > 1) {
        for (let k = 0; k < region.sites.length; k++) {
          const site = region.sites[k]
          region.inventory += stock(site.b, i)
          if (site.offer) site.offer.use = region.value
        }
      }
      if (!pool(region, i, orders, sellers)) separate = false
    }
    if (!orders.length || (!auction && !sellers.length)) return
    if (!auction && sellers.length > 1) rank(sellers, byAsk)
    let count = 0, active = 0
    if (!auction) for (let j = 0; j < orders.length; j++) {
      const order = orders[j]
      if (separate && !shipping && !canBid(order, i)) continue
      // Keep the two cheapest assessed quotes and the actual landed
      // minimum as each quote arrives. Do not revisit the entire ladder
      // for shipping and then again for first-round supplier selection.
      order.start = count
      let best = count, runner = count, ceiling = Infinity, maxUnit = 0
      for (let k = 0; k < sellers.length; k++) {
        const seller = sellers[k]
        // The delivered lower bound is monotone in the sorted asks.
        if (seller.minimum! >= order.bid) break
        if (
          seller.depot.region.sites.length === 1 &&
          seller.keep >= seller.quantity &&
          seller.use >= order.bid
        )
          continue
        const q = quote(w, seller, order, i, quotes[count])
        if (q) {
          if (count > order.start) {
            if (byCost(q, quotes[best]) < 0) {
              runner = best
              best = count
            } else if (runner === best || byCost(q, quotes[runner]) < 0) runner = count
          }
          if (shipping) ceiling = Math.min(ceiling, q.landed)
          if (q.unit > maxUnit) maxUnit = q.unit
          quotes[count++] = q
        }
      }
      order.end = count
      if (order.start < count) {
        order.best = best
        order.runner = runner
        order.cheapest = ceiling
        order.maxUnit = maxUnit
        orders[active++] = order
      }
    }
    if (!auction) {
      if (!count) return
      orders.length = active
    }
    // All pooled lots are positive. Only an intervening flight can
    // invalidate the opening bids before the first settlement.
    const first = auction && !shipping
      ? { item: i, premium, bids, count: 0, next: 0 }
      : undefined
    spot?.finish(orders, quotes, auction!, first)
    if (shipping) {
      const journal = w.unposted, countBefore = journal?.length
      for (let j = 0; j < orders.length; j++) {
        const order = orders[j]
        if (order.start === order.end || order.resale) continue
        const ceiling = spot ? spot.ceilings[order.start] : order.cheapest!
        for (let port: Request | undefined = order; port; port = port.nextLot) {
          phase = 'afterFlights'
          const sent = shipping(port.depot.b, i, port.left, ceiling)
          port.left -= sent
          order.quantity -= sent
        }
      }
      // Normal flights only book future cargo. A custom booking can
      // also post a receipt, including a port's first of the month.
      if (arrivals && (journal !== w.unposted || countBefore !== journal?.length)) {
        arrivals = arrivalIndex(w)
        for (const region of regions)
          for (const site of region.sites) site.row.arrivals = arrivals.orders.get(site.b.id)
      }
    }
    if (!auction && separate && shipping)
      for (let j = 0; j < orders.length; j++) {
        const order = orders[j]
        if (order.start < order.end && !canBid(order, i))
          order.end = order.start
      }
    // With one candidate per active buyer there is only one round.
    // All quote ranges have length one, even if a flight has since
    // filled a request. No supplier comparison or risk premium is due.
    if (!auction && count === active) {
      if (count > 1) rank(quotes, byReturn, 0, count)
      for (let k = 0; k < count; k++) {
        const q = quotes[k], o = q.order
        if (o.start === o.end || !(o.quantity > 0)) continue
        o.next = 1
        award(i, q)
      }
      return
    }
    allocate(i, orders, quotes, bids, premium, award, auction, sales,
      auction || trade === settle ? settled : undefined, first, separate && !!shipping)
  }

  try {
    const lots = wasmGaps ? groundLots(w, markets) : undefined
    for (let i = 0; i < products.length; i++) {
      phase = 'opening'
      trade = sales || (manualHandling && manualCargo(i)) ? tryManual : settle
      // Keep recording industrial gaps even on surfaces without any bids.
      if (lots) lots(i)
      else {
        ordered.length = 0
        for (let j = 0; j < markets.length; j++) {
          const { book, demand, highest } = markets[j]
          if (!prepareLots(w, book, i, demand[i], highest[i], ordered))
            demand[i] = 0
        }
      }
      settlement = 0
      if (queue) fillQueue(i, queue)
      else if (due![i].length) fillContracts(i, due![i])
      for (let j = 0; j < markets.length; j++) {
        const market = markets[j]
        if (market.demand[i]) clearSpot(i, market.book)
      }
      if (!wasmGaps) {
        // Every request belongs to one depot. Pooling retains links to
        // the actual requests, even when the auction compacts its queue.
        for (let j = 0; j < ordered.length; j++) {
          const order = ordered[j]
          order.depot.remaining[i] = order.left
          order.depot.flow.unmet[i] = order.left
        }
        const users = gaps[i]
        for (let j = 0; j < users.length; j++) reportGaps(users[j], i, incoming)
        continue
      }
      for (let r = 0; r < regions.length; r++) {
        const region = regions[r]
        for (let k = 0; k < region.sites.length; k++) {
          const { order, remaining, flow } = region.sites[k]
          if (!order) continue
          remaining[i] = order.left
          flow.unmet[i] = order.left
        }
        wasmGaps.add(region, i, incoming)
      }
    }
  } finally {
    if (buffer) {
      // Every accepted quote overwrites both pointers before use.
      for (let j = 0; j < quotes.length; j++) {
        const row: Partial<Quote> = quotes[j]
        row.order = row.supply = undefined
      }
      buffer.rows = quotes
    }
    sales?.release()
    wasm?.world?.releaseLots()
  }
  wasmGaps?.flush()
  return remaining
}
