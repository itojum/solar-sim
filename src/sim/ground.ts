import { lotRows, priceRows, type LotRow, type PriceRow } from './groundRows'
import {
  noSpotFunds,
  pricedOut,
  screenSellers,
  SpotFunding,
  invalidateFunds,
  type Funding,
  type GroundIndex,
} from './groundIndex'
import { nationalMarket } from './nationalMarket'
import { groundLots } from './groundLots'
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
import {
  approvedRoom,
  reopeningRoom,
  canImport,
  fundImport,
  fundGroundImport,
  hold,
  release,
} from './importFunds'
import { OrderBook, type PortOrders } from './orderBook'
import { exportable } from './regionalPolicy'
import { released, merchantOffer, shipResale, type ResaleBid } from './resale'
import { departureMix } from './origins'
import type { Ship } from './types'

import { onSurface, productionAreas } from './baseIndex'
import { resources } from './core'
import { bookSale } from './accounts'
import {
  acceptOrder,
  agreedPrice,
  fillLocalOrder,
  placeOrder,
  type Agreement,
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
  funding: Funding
  remaining: number[]
  resale?: Map<number, ResaleBid>
  row: PortOrders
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
}
type Inspection = 'opening' | 'afterFlights'
export type Supply = LotRow & {
  preference: number
  depot: Depot
  // The first lot carries the regional total. Physical stock stays in left.
  quantity: number
  checked?: Inspection
  nextLot?: Supply
  ask: number
  use: number
  keep: number
}
export type Request = LotRow & {
  resale?: ResaleBid
  depot: Depot
  quantity: number
  nextLot?: Request
  bid: number
  start: number
  end: number
  next: number
}
export type Quote = PriceRow & {
  grade?: number
  agreement?: Agreement
  supply: Supply
  order: Request
  days: number
  freight: number
  duty: number
}
// A spot ladder can contain one quote per seller/buyer pair. Keep the
// numerical scratch rows between months, without keeping the previous
// market (linked lots, regional accounts and flows) alive through them.
const spotBuffers = new WeakMap<World, { rows?: Quote[]; prices?: ReturnType<typeof priceRows> }>()
function spotBuffer(w: World) {
  let buffer = spotBuffers.get(w)
  if (!buffer) spotBuffers.set(w, (buffer = {}))
  return buffer
}

const stable = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// Marginal value of the ingredient in a working line. Production cost already
// includes the ingredient, other inputs, energy, labour and conversion.
function handlingCapacity(b: Port) {
  const service = Math.min(
    1,
    Math.max(0, (1 - b.damage) * (b.maintenancePaid ?? 1)),
  )
  // Monthly handling in product mass units. Installed depots carry at
  // least a normal inventory turn when fully maintained.
  let volume = 0
  for (let i = 0; i < products.length; i++)
    volume += products[i].mass * b.plant.target[i]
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

function processingValue(b: Port) {
  const value = row()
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
export function freeStock(b: Port, i: number, sheet?: PortOrders) {
  if ((i >= 6 && i <= 25 && i !== 13) || (i >= 33 && i <= 36) || i === 1)
    return Math.max(0, stock(b, i))
  return Math.max(0, sheet ? sheet.spare(i) : surplus(b, i))
}

// Relief crews can carry essentials and farm nutrients. A partially
// operating terminal retains its slower route for all other merchandise.
function manualReceipt(d: Depot, i: number) {
  return d.emergency &&
    (i === 0 || i === 2 || i === 3 || i === 4 || i === 20 || i === 31 || i === 33)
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
  private nextPrice = priceRows()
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
      ...this.nextPrice(),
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
      q.columns.price[q.id] = out[i + 1]
      q.columns.unit[q.id] = out[i + 2]
      q.columns.landed[q.id] = out[i + 3]
      q.columns.assessed[q.id] = out[i + 4]
      q.columns.net[q.id] = out[i + 5]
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
  nextPrice: ReturnType<typeof priceRows>,
  w: World,
  supply: Supply,
  order: Request,
  i: number,
  reuse: Quote | undefined,
  terms?: Agreement,
  mode?: 'ordinary' | 'national',
): Quote | undefined {
  const { ask, depot } = supply,
    from = depot.b,
    to = order.depot.b
  if (
    ask >= order.bid ||
    !(supply.columns.left[supply.id] > 0) ||
    (!supply.nextLot && (from === to || from.id === order.resale?.outlet))
  )
    return
  const manual = !mode && manualReceipt(order.depot, i)
  if (!(order.depot.received > 0 || (manual && order.depot.manualRoom > 0))) return
  const freight = localFreight(from, to, i, ask)
  // Grade, duties and spoilage can only narrow this gap.
  if (ask + freight >= order.bid) return
  const grade = relativeGrade(from, to, i)
  const days =
    from.ownerId === to.ownerId
      ? Math.max(depot.domesticDays, manual ? 60 : order.depot.domesticDays)
      : Math.max(depot.foreignDays, manual ? 160 : order.depot.foreignDays)
  if (!Number.isFinite(days) || !(grade > 0)) return
  const yieldRatio = days <= 30 ? 1 : retention(i, days - 30)
  const floor = (ask + freight) / yieldRatio
  const bid = order.bid * Math.min(1, grade)
  // A duty can only lower the bid. Fixed contracts must also cover
  // the floor and fit the pre-duty bid.
  if (
    !(floor < bid) ||
    (terms &&
      !terms.reprice &&
      !(terms.unitPrice > floor && terms.unitPrice <= bid))
  )
    return
  const duty = from.ownerId === to.ownerId ? 0 : tariff(w, from.ownerId, to.ownerId, i)
  let price: number, unit: number, landed: number, assessed: number, net: number
  if (wasm?.world && mode !== 'national') {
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
    price = agreedPrice(terms, floor, bid / gross)
    if (!(price > 0 && yieldRatio > 0)) return
    unit = price * gross
    landed = unit / grade
    assessed = landed * supply.preference
    net = price * yieldRatio - freight
  }
  reuse ??= { ...nextPrice(), supply, order, days, freight, duty }
  reuse.supply = supply
  reuse.order = order
  reuse.days = days
  reuse.freight = freight
  reuse.columns.price[reuse.id] = price
  reuse.columns.unit[reuse.id] = unit
  reuse.columns.assessed[reuse.id] = assessed
  reuse.columns.landed[reuse.id] = landed
  reuse.duty = duty
  reuse.columns.net[reuse.id] = net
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
  inputNeeds?: Float64Array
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
function capOrders(region: Region, requested: Uint8Array) {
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
    let total = 0,
      pending = 0,
      made = 0,
      stock = 0,
      target = 0,
      used = 0,
      spoiled = 0,
      unpaid = 0,
      inquiries = 0
    for (const site of sites) {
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
    for (const site of sites) {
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
  for (const site of region.sites) {
    const order = site.order
    if (
      order && order.columns.left[order.id] > 0 &&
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
        head.quantity += order.columns.left[order.id]
        order.nextLot = head.nextLot
        head.nextLot = order
      } else {
        order.quantity = order.columns.left[order.id]
        orders.push(order)
      }
    }
    const offer = site.offer
    if (!offer || !(offer.columns.left[offer.id] > 0 && site.sent > 0)) continue
    let head: Supply | undefined
    for (let j = firstSale; i >= 5 && j < sellers.length; j++) {
      const prior = sellers[j]
      if (prior.ask === offer.ask && prior.preference === offer.preference && sameTerms(prior.depot, site, i)) {
        head = prior
        break
      }
    }
    if (head) {
      head.quantity += offer.columns.left[offer.id]
      offer.nextLot = head.nextLot
      head.nextLot = offer
    } else {
      offer.quantity = offer.columns.left[offer.id]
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
  if (i >= 5 && region.sites.length > 1) {
    if (!(region.need > 0)) return
    let missing = region.need
    for (const { b } of region.sites)
      missing -= stock(b, i) + (incoming.get(b.id)?.[i] ?? 0)
    if (!(missing > 0)) return
    // The machine which needs the input and the warehouse which ordered
    // it can differ. Reassign open orders first so we only add the part
    // of the loss which no existing regional order covered.
    let uncovered = 0,
      spare = 0
    for (const { b, flow } of region.sites) {
      const use = Math.max(0, Math.min(b.plant.inputs[i], storeGoal(b, i)))
      const gap = missing * (use / region.need)
      const difference = gap - flow.unmet[i]
      if (difference > 0) uncovered += difference
      else spare -= difference
      recordGap(flow, i, gap)
    }
    if (uncovered > 0 && spare > 0) {
      const transfer = Math.min(1, uncovered / spare)
      for (const { flow } of region.sites) {
        const moved = (flow.unmet[i] - flow.curtailed[i]) * transfer
        flow.ordered[i] -= moved
        flow.unmet[i] -= moved
      }
    }
    return
  }
  for (const { b, flow } of region.sites) {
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
  if (o.columns.budget[o.id] !== 0) return true
  const b = o.depot.b
  if (o.depot.closed) return true
  if (o.resale || (b.merchants ?? 0) < 0) return false
  if (q && (q.days > 30 || q.supply.depot.b.ownerId === b.ownerId)) return false
  return item === 3 || (b.office?.last?.sales ?? 0) > 0
}

function canBid(head: Request, item: number) {
  for (let o: Request | undefined = head; o; o = o.nextLot)
    if (o.columns.left[o.id] > 0 && eligible(o, item)) return true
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
  supply.columns.left[supply.id] = Math.min(
    supply.columns.left[supply.id],
    released(w, from, item, stock(from, item)),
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
    a.columns.assessed[a.id] - b.columns.assessed[b.id] ||
    a.days - b.days ||
    stable(a.supply.depot.b.id, b.supply.depot.b.id)
  )
}
function byReturn(a: Quote, b: Quote) {
  return (
    b.columns.net[b.id] - a.columns.net[a.id] ||
    a.days - b.days ||
    stable(a.order.depot.b.id, b.order.depot.b.id)
  )
}

// Match each distinct bid against a regional price book. A rejected remainder
// advances once through the book, without repricing or rebuilding the market.
function allocate(
  w: World,
  item: number,
  orders: Request[],
  phase: Inspection,
  quotes: Quote[],
  bids: Quote[],
  premium: ReturnType<typeof sourceRisk>,
  trade: (
    item: number,
    q: Quote,
    supply: Supply,
    order: Request,
  ) => boolean | undefined,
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
  if (!auction) for (const o of orders) {
    if (o.end - o.start < 2) continue
    // Only the first choice participates in the opening round. Determine
    // the runner-up at the same time to keep the premium lookup conditional.
    let best = o.start, second = best + 1
    if (byCost(quotes[second], quotes[best]) < 0) {
      best = o.start + 1
      second = o.start
    }
    for (let j = o.start + 2; j < o.end; j++) {
      if (byCost(quotes[j], quotes[best]) < 0) {
        second = best
        best = j
      } else if (byCost(quotes[j], quotes[second]) < 0) second = j
    }
    const leader = quotes[best]
    let chosen = best
    if (quotes[second].columns.assessed[quotes[second].id] <= leader.columns.landed[leader.id] * 1.08 * 1.01) {
      const origin = leader.supply.depot.b.ownerId
      const risk = premium(o.depot.b, origin, item)
      if (risk) {
        const ceiling = leader.columns.landed[leader.id] * (1 + risk)
        for (let j = o.start; j < o.end; j++) {
          const q = quotes[j]
          if (q.columns.landed[q.id] > ceiling || q.days > leader.days + 30 ||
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
    for (let k = 0; k < count; k++) {
      const q = bids[k]
      // A clearance may span several origins and destinations. No city
      // inspects the losing countries or rebuilds their price ladders.
      if (!(q.supply.quantity > 0)) continue
      for (
        let order: Request | undefined = q.order;
        order;
        order = order.nextLot
      ) {
        if (!(order.columns.left[order.id] > 0)) continue
        // All linked offers have the same country and delivery date.
        // Only a completed sale can change eligibility within this bid.
        let ready = eligible(order, item, q)
        for (let lot: Supply | undefined = q.supply; lot; lot = lot.nextLot) {
          if (
            !(lot.columns.left[lot.id] > 0) ||
            lot.depot === order.depot ||
            lot.depot.b.id === order.resale?.outlet
          )
            continue
          // Keep the stock clamp even on rejection. Another purchase at
          // the same warehouse can change its fresh stock before a retry.
          if (lot.checked !== phase) checkSupply(w, lot, item, phase)
          if (!ready) continue
          const before = order.columns.left[order.id]
          if (!trade(item, q, lot, order)) continue
          const sold = before - order.columns.left[order.id]
          q.order.quantity -= sold
          q.supply.quantity -= sold
          if (!(order.columns.left[order.id] > 0)) break
          if (lot.nextLot) ready = eligible(order, item, q)
        }
      }
    }
  }
}

function prepareLots(nextLot: ReturnType<typeof lotRows>, w: World, trading: Region[], i: number, highest: number) {
  let selling = false
  // Keep the price and remaining quantities with each depot while the
  // current product is on the market. No per-product map rebuild.
  for (let r = 0; r < trading.length; r++) {
    const region = trading[r]
    region.need = region.inputNeeds?.[i] ?? 0
    region.value = 0
    for (let k = 0; k < region.sites.length; k++) {
      const depot = region.sites[k]
      const { b, flow, share } = depot
      if (i >= 5 && region.inputNeeds && b.plant.inputs[i] > 0)
        region.value = Math.max(region.value, depot.processing![i])
      const left = flow.ordered[i]
      if (left > 0) {
        const bid = depot.bids[i]
        // Each depot has at most one request and one offer per item.
        // The previous auction is over; never carry quotes or links.
        const order = (depot.requestBuffer ??= {
          depot,
          ...nextLot(),
          quantity: 0,
          resale: undefined,
          bid: 0,
          nextLot: undefined,
          start: 0,
          end: 0,
          next: 0,
        })
        order.columns.budget[order.id] = depot.allocated?.[i] ?? (share < 1 ? share * left * bid : Infinity)
        order.columns.left[order.id] = left
        order.quantity = order.start = order.end = order.next = 0
        order.resale = depot.resale?.get(i)
        order.bid = bid
        order.nextLot = undefined
        order.columns.fundsAt[order.id] = -1
        depot.order = order
      }
      if (!depot.available) continue
      const held = stock(b, i)
      if (!(held > 0)) continue
      // Manufactured goods cannot be sold below their posted price.
      // Keep two-sided ports: a matching buyer/seller changes the auction's
      // credit checks even when the offer itself is too expensive.
      if (i >= 5 && !(left > 0) && b.plant.price[i] >= highest) continue
      const owned = merchantOffer(w, b, i)
      if (!(b.plant.target[i] > 0 || owned > 0 || depot.resale?.has(i)))
        continue
      const free = released(
        w,
        b,
        i,
        Math.max(owned, freeStock(b, i, depot.row)),
      )
      if (!(free > 0)) continue
      const offer = (depot.supplyBuffer ??= {
        depot,
        ...nextLot(),
        quantity: 0,
        nextLot: undefined,
        checked: undefined,
        ask: 0,
        preference: 1,
        keep: 0,
        use: 0,
      })
      offer.columns.left[offer.id] = free
      offer.quantity = 0
      offer.nextLot = undefined
      offer.checked = free <= held ? 'opening' : undefined
      offer.ask = depot.row.ask(i)
      offer.preference = 1 - 0.01 * workplaceSignal(w.companies, workshop(b, i))
      offer.keep = Math.min(free, b.plant.inputs[i])
      offer.use = depot.processing![i]
      depot.offer = offer
      selling = true
    }
  }
  return selling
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
  contracts: Agreement[] | GroundIndex,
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
) {
  const state: GroundState = {
    day: w.day,
    flows: {},
    transit: w.ground?.transit ?? [],
  }
  w.ground = state
  const trucks = new Map<string, GroundLoad>()
  const bodies = new Map<string, Region[]>()
  const regions: Region[] = []
  const nodes = new Map<string, Depot>()
  const funding = new SpotFunding()
  const remaining = new Map<Port, number[]>()
  const wasmGaps = wasm?.world ? new GroundGaps() : undefined
  const requested = new Uint8Array(products.length)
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
      const { service, capacity, manualRoom } = wasmGaps
        ? { service: 0, capacity: 0, manualRoom: 0 }
        : handlingCapacity(b)
      const depot: Depot = {
        funding: funding.forOwner(w.factions[b.ownerId]),
        remaining: row(),
        resale: resales.get(b),
        row: orders.at(b),
        region,
        b,
        flow: (state.flows[b.id] = flow()),
        pending: incoming.get(b.id),
        sent: capacity,
        emergency: manualRoom > 0,
        manualRoom,
        received: capacity,
        domesticDays: wasmGaps ? 0 : Math.ceil(3 / service),
        foreignDays: wasmGaps ? 0 : Math.ceil(8 / service),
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
      nodes.set(b.id, depot)
      // Price the entire initial shopping list before allocating credit.
      // If all invoices would exceed cash, apportion it rather than spending
      // it all on the first commodity in the catalogue.
      if (!wasmGaps) {
        const speculative = depot.resale
        for (let i = 0; i < products.length; i++) {
          const trade = speculative?.get(i)
          if (!(b.plant.target[i] > 0 || trade)) continue
          const order =
            trade?.quantity ??
            Math.max(0, depot.row.wanted(i, depot.pending?.[i] ?? 0))
          if (!(order > 0)) continue
          requested[i] = 1
          depot.flow.ordered[i] = order
          const bid = trade?.bid ?? depot.row.bid(i)
          depot.bids[i] = bid
        }
      }
      region.sites.push(depot)
      remaining.set(b, depot.remaining)
    }
    if (!region.sites.length) continue
    region.sites.sort((a, b) => stable(a.b.id, b.b.id))
    if (!wasmGaps && region.sites.length > 1) capOrders(region, requested)
    regions.push(region)
    const body = region.sites[0].b.bodyId
    const list = bodies.get(body)
    if (list) list.push(region)
    else bodies.set(body, [region])
  }
  if (wasmGaps) {
    const singles = new Set<Region>()
    for (const book of bodies.values())
      if (book.length === 1 && book[0].sites.length === 1) singles.add(book[0])
    orders.prepareGround(remaining.keys())
    openGround(w, regions, singles)
  }
  // Only two or more surface ports can trade by land. Singletons still
  // contribute to demand, industrial losses and ship orders.
  const hubs = new Map<Region[], ReturnType<typeof nationalMarket>>()
  const markets: { book: Region[]; demand: Uint8Array; highest: Float64Array; selling: boolean }[] = []
  for (const book of bodies.values()) {
    if (book.length === 1 && book[0].sites.length === 1) {
      const site = book[0].sites[0]
      site.flow.unmet = site.flow.ordered.slice()
      const outstanding = site.remaining
      for (let i = 0; i < products.length; i++)
        if (site.flow.ordered[i] > 0) outstanding[i] = site.flow.ordered[i]
      continue
    }
    // A bid opens only the surface on which it was placed. A shortage on
    // another body cannot use these offers, even under a fixed contract.
    const demand = new Uint8Array(products.length)
    const highest = new Float64Array(products.length)
    markets.push({ book, demand, highest, selling: !!wasmGaps })
    book.sort((a, b) => stable(a.sites[0].b.ownerId, b.sites[0].b.ownerId))
    hubs.set(book, nationalMarket(book))
    for (const region of book) {
      // Input targets are fixed during clearing. Sum in site order while
      // pricing the shopping list, even on surfaces with no purchase order.
      // Physical stock and arrivals are still checked after each auction.
      const needs = !wasmGaps && region.sites.length > 1
        ? (region.inputNeeds = new Float64Array(products.length))
        : undefined
      for (const depot of region.sites) {
        let total = 0
        for (let i = 0; i < products.length; i++) {
          const amount = depot.flow.ordered[i]
          if (amount > 0) {
            demand[i] = 1
            highest[i] = Math.max(highest[i], depot.bids[i])
          }
          if (!wasmGaps) total += amount * depot.bids[i]
          if (needs && i >= 5 && depot.b.plant.inputs[i] > 0)
            needs[i] += Math.max(0, Math.min(depot.b.plant.inputs[i], storeGoal(depot.b, i)))
        }
        if (!wasmGaps) {
          // Cash alone is a lower bound on approved funds at an open
          // desk. Only price the credit line if it can affect the share.
          if (total > 0 && (!depot.eligible || total > (depot.b.merchants ?? 0))) {
            const cash = depot.eligible ? approvedRoom(w, depot.b) : 0
            if (total > cash) depot.share = cash / total
          }
        }
        if (!wasmGaps && (depot.available || region.sites.length > 1))
          depot.processing = processingValue(depot.b)
      }
    }
  }
  const clearing = Array.isArray(contracts)
    ? { due: groupContracts(contracts, nodes) }
    : { index: contracts, ports: contracts.resolve(nodes) }
  // Scratch lists do not escape the synchronous auction.
  const ordersForItem: Request[] = [],
    sellersForItem: Supply[] = []
  // Contract quotes are consumed immediately. Spot quotes live until
  // allocate finishes for this item on this body, never across auctions.
  const buffer = wasm?.world ? undefined : spotBuffer(w)
  const quotes = buffer?.rows ?? []
  // A nested market must acquire its own rows until this auction ends.
  const nextPrice = buffer?.prices ?? priceRows(wasm?.world ? 0 : 32)
  const retries = priceRows(2)
  if (buffer) { buffer.rows = undefined; buffer.prices = undefined }
  const spot = wasm?.world ? new QuoteBook() : undefined
  const auction = spot && Array.isArray(contracts)
    ? new GroundAuction(new Set([...nodes.keys(), ...contracts.map(a => a.from)]))
    : undefined
  const sales = spot ? new GroundSales(w) : undefined
  const bids: Quote[] = []
  let contractQuote: Quote | undefined
  // Share the settlement counter and the buffers only within this clearing.
  // The per-item loops keep their cursors local, including on a retry.
  let settlement = 0
  let regularQuote: Quote | undefined
  function trade(
    i: number,
    q: Quote,
    supply: Supply,
    order: Request,
    terms?: Agreement,
  ) {
    const buyer = order.depot
    const manual = manualReceipt(buyer, i)
    // allocate already applied the stock clamp. Manual receipt can retry
    // at another price, and contracts are not capped by the spot budget.
    if (
      !terms && !manual && clearing.index &&
      noSpotFunds(order, supply, q.columns.unit[q.id], sales ? settlement : buyer.funding.revision)
    )
      return
    const before = order.columns.left[order.id]
    const sold = settle(i, q, supply, order, terms, manual)
    if (
      !manual || buyer.received <= 0 || buyer.manualRoom > 1e-9 ||
      order.columns.left[order.id] <= 0 || supply.columns.left[supply.id] <= 0
    ) return sold
    // A working terminal may carry the remainder, at its own price and
    // delivery date. Keep the remaining order, escrow and contract cap.
    const left = (terms?.quantity ?? Infinity) - (before - order.columns.left[order.id])
    if (!(left > 0)) return sold
    const regular = quote(retries, w, supply, order, i, regularQuote, terms, 'ordinary')
    if (!regular) return sold
    regularQuote = regular
    return settle(i, regular, supply, order, terms, false, left) || sold
  }
  function settle(
    i: number,
    q: Quote,
    supply: Supply,
    order: Request,
    terms: Agreement | undefined,
    manual: boolean,
    contractLimit = terms?.quantity ?? Infinity,
    mode?: 'national',
  ) {
    const mass = products[i].mass
    const { columns: buy, id: buyerId } = order
    const { columns: sell, id: sellerId } = supply
    const { days, columns, id } = q
    const price = columns.price[id], unit = columns.unit[id]
    const seller = supply.depot,
      buyer = order.depot,
      from = seller.b,
      to = buyer.b
    if (terms && !supply.checked) checkSupply(w, supply, i, 'opening')
    // The next national lot depends on this invoice. Use the shared
    // scalar path instead of a separate Wasm batch per physical port.
    if (sales && mode !== 'national') {
      const { result, offer, transfer, funding } = sales.quote(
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
      sales.commit(supply, transfer)
      settlement++
      sell.left[sellerId] = result[5]
      supply.checked = undefined
      buy.left[buyerId] = result[6]
      if (Number.isFinite(buy.budget[buyerId])) buy.budget[buyerId] = result[7]
      seller.sent = result[8]
      if (manual) buyer.manualRoom = result[9]
      else buyer.received = result[9]
      if (!terms && i >= 5) {
        seller.region.inventory -= amount
        if (days <= 30) buyer.region.inventory += amount
      }
      if (from.ownerId !== to.ownerId) seller.flow.exports[i] += amount
      if (q.order.next > 1) buyer.flow.alternate[i] += amount
      dispatch(i, q, supply, order, amount, arrive, terms, result, transfer)
      return true
    }
    const closed = buyer.closed
    if (!closed && !buyer.eligible) return
    // Linked lots can exhaust a terminal before the next order reaches
    // it. Keep the stock check above, even when nothing can ship.
    const roomLeft = manual ? buyer.manualRoom : buyer.received
    if (!(roomLeft > 0) || (mass > 0 && !(seller.sent > 0))) return
    if (!(sell.left[sellerId] > 0)) return
    const margin = closed ? Math.min(order.bid, to.plant.price[i]) - columns.landed[id] : 0
    if (closed && !(margin > 0)) return
    // Supplemental credit only covers the part above ordinary cash.
    if (
      !terms &&
      !closed &&
      buy.budget[buyerId] <= 0 &&
      (to.merchants ?? 0) >= Math.min(sell.left[sellerId], buy.left[buyerId]) * unit
    )
      return
    let free = sell.left[sellerId]
    if (!terms && supply.use >= columns.net[id]) {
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
          free, buy.left[buyerId], limit, room, gap, contractLimit,
          exportLimit(from, i, price), reopeningRoom(w, to) / unit,
        ) : 0
        if (lot > 0)
          buyer.flow.reliefMargin = Math.max(buyer.flow.reliefMargin ?? 0, lot * margin)
      }
      const volume = Math.min(free, buy.left[buyerId], limit, room, to.plant.used[i])
      if (volume > 0 && margin > 0)
        buyer.flow.entryMargin = Math.max(
          buyer.flow.entryMargin ?? 0,
          volume * margin,
        )
      return
    }
    const volume = Math.min(
      free,
      buy.left[buyerId],
      exportLimit(from, i, price),
      limit,
      contractLimit,
      room,
    )
    if (!(volume > 0)) return
    // Contracts precede space bookings and never cache. Spot quotes
    // live only inside this item's allocation, after all flight callbacks.
    // Both trading desks can spend reserves, including supplier credit.
    // A fully cash-covered lot needs no bank quote. Keep the strict
    // inequality for floating-point ties. Never cache this lower
    // bound for a larger lot.
    let cash = to.merchants ?? 0
    const full = volume * unit
    const external = days <= 30 && !order.resale && from.ownerId !== to.ownerId
    // Without supplemental credit the budget alone can bind. Do not
    // cache a cash-only lower bound as a quote for later lots.
    if (!(cash > full) && (terms || external || !(cash > buy.budget[buyerId]))) {
      if (terms || buy.fundsAt[buyerId] !== buyer.funding.revision) {
        buy.cash[buyerId] = approvedRoom(w, to)
        if (!terms) buy.fundsAt[buyerId] = buyer.funding.revision
      }
      cash = buy.cash[buyerId]
    }
    const ordinary = Math.max(
      0,
      Math.min(cash, terms ? Infinity : buy.budget[buyerId]),
    )
    const offer =
      external && full > cash
        ? externalOffer(w, from, to, i, price)
        : undefined
    // Additional funds are tied to this invoice. Only spend this item's
    // share of ordinary cash and never borrow the share reserved for others.
    const extra = offer ? Math.min(offer.limit, full - cash) : 0
    const amount = Math.min(volume, (ordinary + extra) / unit)
    if (!(amount > 0)) return
    const arrive = w.day + Math.max(0, days - 30)
    const bill = amount * unit
    if (offer && bill > ordinary) {
      if (!financeDelivery(w, from, to, bill, ordinary, offer)) return
    } else if (
      !Number.isFinite(bill) ||
      bill < 0 ||
      (!(bill <= (to.merchants ?? 0)) && !fundImport(w, to, bill, arrive))
    )
      return
    invalidateFunds(buyer.funding, seller.funding)
    sell.left[sellerId] -= amount
    supply.checked = undefined
    buy.left[buyerId] -= amount
    if (!terms && i >= 5) {
      seller.region.inventory -= amount
      if (days <= 30) buyer.region.inventory += amount
    }
    buy.budget[buyerId] -= Math.min(ordinary, bill)
    seller.sent -= amount * mass
    if (manual) buyer.manualRoom -= amount * mass
    else buyer.received -= amount * mass
    if (from.ownerId !== to.ownerId) seller.flow.exports[i] += amount
    if (q.order.next > 1) buyer.flow.alternate[i] += amount
    dispatch(i, q, supply, order, amount, arrive, terms)
    return true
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
    const { days, freight, columns, id } = q
    const price = columns.price[id], unit = columns.unit[id]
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
    if (order.resale) order.resale.quantity = order.columns.left[order.id]
    const owners =
      transfer ? shipped : days <= 30 ? loadOwners(from, i, amount) : consign(from, i, amount)
    if (terms) fillLocalOrder(w, terms, amount, price, owners, days > 30)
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
      if (transfer) transfer.receive(to, i)
      else move(to, i, amount)
      if (buyer.offer) buyer.offer.checked = undefined
      const direct = !transfer && owners ? landOwners(from, i, owners, 1) : 0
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
        false,
        undefined,
        direct,
        q.duty,
        transfer,
      )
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
    if (!(source.columns.left[source.id] > 0 && order.columns.left[order.id] > 0)) return
    const requested = order.columns.left[order.id]
    trade(i, q, source, order, a)
    if (order.columns.left[order.id] < requested && !to.region.shared[i]) {
      const rest = Math.min(
        0.22 * storeGoal(to.b, i),
        depletion(to.b, i) - (incoming.get(to.b.id)?.[i] ?? 0),
      )
      if (rest > order.columns.left[order.id]) {
        to.flow.ordered[i] += rest - order.columns.left[order.id]
        order.columns.left[order.id] = rest
      }
    }
  }

  function honorBatch(i: number, count: number) {
    sales!.prepare(i, quotes, count, manualReceipt, settlement)
    for (let j = 0; j < count; j++) {
      const q = quotes[j], a = q.agreement!
      const { supply, order } = q, d = order.depot
      if (!(supply.columns.left[supply.id] > 0 && order.columns.left[order.id] > 0)) continue
      if (!(d.received > 0 || (manualReceipt(d, i) && d.manualRoom > 0))) continue
      // A previous delivery can blend the buyer's or the seller's grade.
      // Handling capacity only falls; other quote terms are fixed this round.
      const grade = relativeGrade(supply.depot.b, d.b, i)
      // Only closed desks use the landed value for a contract. Otherwise
      // a capped grade or an improved grade on an accepted fixed price
      // cannot change either the invoice or its admissibility.
      const unchanged = grade === q.grade || (!d.closed && (
        (grade >= 1 && q.grade! >= 1) ||
        (q.columns.price[q.id] > 0 && !a.reprice && grade > q.grade!)
      ))
      if (!unchanged) {
        const revised = quote(retries, w, supply, order, i, contractQuote, a)
        if (revised) {
          contractQuote = revised
          honor(i, !d.closed && revised.columns.price[revised.id] === q.columns.price[q.id] ? q : revised, a)
        }
      } else if (q.columns.price[q.id]) honor(i, q, a)
    }
  }

  function fillContract(i: number, a: Agreement, source: Supply, order: Request) {
    // Freight and quality cannot rescue a bid below the asking price.
    if (!(source.columns.left[source.id] > 0) || source.ask >= order.bid) return
    // Reuse the negotiated price until renewal. Freight and spoilage can
    // only raise the floor, and quality and duty can only lower the bid.
    // Keep the strict floor and inclusive bid of agreedPrice.
    if (!a.reprice && (
      a.unitPrice > order.bid ||
      pricedOut(source.ask, a.unitPrice, 0.008 * products[i].mass)
    )) return
    if (!lineDemand(order.depot.b, i)) return
    const q = quote(retries, w, source, order, i, contractQuote, a)
    if (q) {
      contractQuote = q
      honor(i, q, a)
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
      const source = from.offer,
        order = to.order
      if (!source || !order || order.resale || !(order.columns.left[order.id] > 0)) continue
      fillContract(i, a, source, order)
    }
  }

  function openRegion(region: Region, i: number) {
    // For a shared input the outside bid competes against the value
    // of using it anywhere in the region. Reserve only the amount
    // that is actually needed after honouring committed orders.
    region.inventory = 0
    if (i >= 5 && region.sites.length > 1) {
      for (const site of region.sites) {
        region.inventory += stock(site.b, i)
        if (site.offer) site.offer.use = region.value
      }
    }
  }

  let nationalQuote: Quote | undefined
  let phase: Inspection = 'opening'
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
    if (hubs.get(book)?.(
      products[i].mass,
      order => manualReceipt(order.depot, i),
      (from, to) => tariff(w, from, to, i),
      () => { for (const region of book) openRegion(region, i) },
      (seller, order, limit) => {
        const q = quote(nextPrice, w, seller, order, i, nationalQuote, undefined, 'national')
        if (!q) return false
        nationalQuote = q
        if (order.next++ === 0 && shipping) {
          phase = 'afterFlights'
          const sent = shipping(order.depot.b, i, order.columns.left[order.id], q.columns.landed[q.id])
          order.columns.left[order.id] -= sent
        }
        if (!(order.columns.left[order.id] > 0) || !eligible(order, i, q)) return true
        if (seller.checked !== phase) checkSupply(w, seller, i, phase)
        settle(i, q, seller, order, undefined, false, limit, 'national')
        return true
      },
    )) return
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
    else for (const region of book) {
      openRegion(region, i)
      if (!pool(region, i, orders, sellers)) separate = false
    }
    if (!orders.length || (!auction && !sellers.length)) return
    const baseFreight = 0.008 * products[i].mass
    // A full sort is only needed on large ladders. Compact in original
    // order so tied offers keep their precedence, including linked lots.
    if (clearing.index && sellers.length > 12) {
      screenSellers(sellers, orders, baseFreight)
      if (!sellers.length) return
    }
    if (!auction && sellers.length > 1) rank(sellers, byAsk)
    let count = 0
    if (!auction) for (let j = 0; j < orders.length; j++) {
      const order = orders[j]
      if (separate && !shipping && !canBid(order, i)) continue
      order.start = count
      for (let k = 0; k < sellers.length; k++) {
        const seller = sellers[k]
        if (pricedOut(seller.ask, order.bid, baseFreight)) break
        if (
          seller.depot.region.sites.length === 1 &&
          seller.keep >= seller.quantity &&
          seller.use >= order.bid
        )
          continue
        const q = quote(nextPrice, w, seller, order, i, quotes[count])
        if (q) quotes[count++] = q
      }
      order.end = count
    }
    // All pooled lots are positive. Only an intervening flight can
    // invalidate the opening bids before the first settlement.
    const first = auction && !shipping
      ? { item: i, premium, bids, count: 0, next: 0 }
      : undefined
    spot?.finish(orders, quotes, auction!, first)
    if (shipping)
      for (const order of orders) {
        if (order.start === order.end || order.resale) continue
        let ceiling = spot ? spot.ceilings[order.start] : Infinity
        if (!spot) for (let k = order.start; k < order.end; k++)
          ceiling = Math.min(ceiling, quotes[k].columns.landed[quotes[k].id])
        for (let port: Request | undefined = order; port; port = port.nextLot) {
          phase = 'afterFlights'
          const sent = shipping(port.depot.b, i, port.columns.left[port.id], ceiling)
          port.columns.left[port.id] -= sent
          order.quantity -= sent
        }
      }
    if (!auction && separate && shipping)
      for (const order of orders)
        if (order.start < order.end && !canBid(order, i))
          order.end = order.start
    allocate(w, i, orders, phase, quotes, bids, premium, trade, auction, sales, () => settlement, first, separate && !!shipping)
  }

  try {
    const nextLot = lotRows(wasmGaps ? 0 : 2 * nodes.size)
    const lots = wasmGaps ? groundLots(w, markets) : undefined
    for (let i = 0; i < products.length; i++) {
      phase = 'opening'
      // Keep recording industrial gaps even on surfaces without any bids.
      let canTrade = !!lots
      if (lots) lots(i)
      else for (const market of markets) {
        market.selling = !!market.demand[i] && prepareLots(nextLot, w, market.book, i, market.highest[i])
        if (market.selling) canTrade = true
      }
      settlement = 0
      if (canTrade) {
        if (clearing.index) clearing.index.visit(i, clearing.ports, fillContract)
        else if (clearing.due[i].length) fillContracts(i, clearing.due[i])
      }
      for (const { book, demand, selling } of markets) if (selling && demand[i]) clearSpot(i, book)
      for (let r = 0; r < regions.length; r++) {
        const region = regions[r]
        for (let k = 0; k < region.sites.length; k++) {
          const depot = region.sites[k]
          const { order, remaining, flow } = depot
          // A dormant surface will not open lots next item. Never expose
          // its previous lots to a contract on another active surface.
          depot.order = depot.offer = undefined
          if (!order) continue
          remaining[i] = order.columns.left[order.id]
          flow.unmet[i] = order.columns.left[order.id]
        }
        if (wasmGaps) wasmGaps.add(region, i, incoming)
        else {
          region.need = region.inputNeeds?.[i] ?? 0
          reportGaps(region, i, incoming)
        }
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
      buffer.prices = nextPrice
    }
    sales?.release()
    wasm?.world?.releaseLots()
  }
  wasmGaps?.flush()
  return remaining
}
