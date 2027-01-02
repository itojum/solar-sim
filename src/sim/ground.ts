import { groupInputs, groupPreference } from './companyGroups'
import { lotRows, priceRows, type LotRow, type PriceRow } from './groundRows'
import {
  noSpotFunds,
  deliveredFloor,
  screenSellers,
  SpotFunding,
  invalidateFunds,
  type Funding,
  type GroundIndex,
} from './groundIndex'
import { workplaceSignal } from './companyTrust'
import { pantry } from './spoilage'
import { sourceRisk } from './sourceRisk'
import { numericRow } from './numericRows'
import { externalOffer, financeDelivery, salesCredit } from './externalCredit'
import { exportLimit } from './exportFunds'
import {
  approvedRoom,
  reopeningRoom,
  canImport,
  fundImport,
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
import { routeTariff, tariffRates } from './tariff'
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
        ? routeTariff(w, from, to, i)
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
  floor: number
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
  // Funding revision at which every remaining quote is unaffordable.
  idleAt: number
}
type Quote = PriceRow & {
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
export function handlingCapacity(b: Port) {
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
  // Crews make up what the terminal falls short of a 5% service, so
  // total receipts never drop as the terminal deteriorates. Urban crews can
  // meet trucks away from a destroyed terminal. Remote settlements need the
  // surviving part of their quay. One worker handles at most one mass unit
  // over a closing.
  const manualRoom = b.blockade
    ? 0
    : Math.min(
        Math.max(0, 0.05 - service) * b.population * (b.kind === 'city' ? 1 : 1 - b.damage),
        b.labor?.force ?? b.population,
      )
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
function freeStock(b: Port, i: number, sheet?: PortOrders) {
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

function quote(
  nextPrice: ReturnType<typeof priceRows>,
  w: World,
  supply: Supply,
  order: Request,
  i: number,
  reuse: Quote | undefined,
  terms?: Agreement,
  ordinaryOnly = false,
  groups?: ReturnType<typeof groupInputs>,
  customs?: number,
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
  const manual = !ordinaryOnly && manualReceipt(order.depot, i)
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
  const duty = customs ?? routeTariff(w, from, to, i)
  let price: number, unit: number, landed: number, assessed: number, net: number
  const gross = 1 + duty
  price = agreedPrice(terms, floor, bid / gross)
  if (!(price > 0 && yieldRatio > 0)) return
  unit = price * gross
  landed = unit / grade
  assessed = landed * (supply.preference * groupPreference(groups, i, supply, order))
  net = price * yieldRatio - freight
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
// optional replacement orders). Throughput and ownership of
// individual lots only matter when dispatching the winning quantity.
type Region = {
  sites: Depot[]
  need: number
  value: number
  inventory: number
  shared: boolean[]
  inputNeeds?: Float64Array
  index: number
  // Tariff rows by exporting region. Every lot of a region has one owner,
  // so all pairs of sites between two regions share a single rate.
  customs: (number[] | undefined)[]
}

function customsDuty(w: World, from: Region, to: Region, item: number) {
  const seller = from.sites[0].b.ownerId, buyer = to.sites[0].b.ownerId
  if (seller === buyer) return 0
  // 戦域の通行制限は国ペアのキャッシュに含めない。
  if (w.wars.length) return routeTariff(w, from.sites[0].b, to.sites[0].b, item)
  const rates = (to.customs[from.index] ??= tariffRates(w, seller, buyer))
  return rates?.[item] ?? routeTariff(w, from.sites[0].b, to.sites[0].b, item)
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
      // Merchants buy a specific lot for their own account. Warehouses
      // which still quote different prices remain distinct.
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

// True when no remaining seller could be paid, whatever it offers.
// Invoices never exceed the bid, so cash covering the whole order at its
// bid leaves no shortfall for supplemental credit. Without any cash or
// budget, only the buyer's own credit standing can still fund a lot.
// Funds change only with a settlement that bumps the funding revision.
export function unfunded(w: World, head: Request, item: number) {
  const { revision } = head.depot.funding
  if (head.idleAt === revision) return true
  for (let o: Request | undefined = head; o; o = o.nextLot) {
    const { columns, id, depot } = o
    const left = columns.left[id]
    if (!(left > 0)) continue
    // A closed desk still receives proposals for its entry margin.
    if (depot.closed) return false
    if (!depot.eligible) continue
    const budget = columns.budget[id], held = depot.b.merchants ?? 0
    if (budget > 0 && held > 0) return false
    const full = left * o.bid * (1 + 1e-9)
    if (!(budget > 0) && held >= full) continue
    if (columns.fundsAt[id] !== revision) {
      columns.cash[id] = approvedRoom(w, depot.b)
      columns.fundsAt[id] = revision
    }
    const cash = columns.cash[id]
    if (Math.min(cash, budget) > 0) return false
    if (!(budget > 0) && cash >= full) continue
    if (o.resale || held < 0) continue
    if (item === 3) return false
    if ((depot.b.businesses?.商社?.arrears ?? 0) > 0) continue
    if (salesCredit(w, depot.b) > 0) return false
  }
  head.idleAt = revision
  return true
}

// Spot budgets and credit standing only fall during an auction. Unlike a
// temporary cash shortage, a later sale by the same port cannot undo this.
export function excluded(w: World, head: Request, item: number) {
  for (let o: Request | undefined = head; o; o = o.nextLot) {
    const { columns, id, depot } = o
    if (!(columns.left[id] > 0)) continue
    if (depot.closed) return false
    if (!depot.eligible) continue
    if (columns.budget[id] > 0) return false
    if (o.resale) continue
    if (item === 3) return false
    if ((depot.b.businesses?.商社?.arrears ?? 0) > 0) continue
    if (salesCredit(w, depot.b) > 0) return false
  }
  return true
}

function anyFunded(w: World, orders: Request[], count: number, item: number) {
  for (let j = 0; j < count; j++)
    if (orders[j].quantity > 0 && !unfunded(w, orders[j], item)) return true
  return false
}

function inspected(head: Supply, phase: Inspection) {
  for (let lot: Supply | undefined = head; lot; lot = lot.nextLot)
    if (lot.columns.left[lot.id] > 0 && lot.checked !== phase) return false
  return true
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
) {
  // Each order owns a contiguous range. Keep the cursor relative to its
  // start because the second and later attempts count as alternate sales.
  for (const o of orders) {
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
  // Once nobody can pay, no settlement can restore anyone's funds.
  // The untried quotes would only repeat the same refusals.
  while (active && anyFunded(w, orders, active, item)) {
    let count = 0
    let next = 0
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
    for (let k = 0; k < count; k++) {
      const q = bids[k]
      // A clearance may span several origins and destinations. No city
      // inspects the losing countries or rebuilds their price ladders.
      if (!(q.supply.quantity > 0)) continue
      const idle = unfunded(w, q.order, item)
      if (idle && inspected(q.supply, phase)) continue
      for (
        let order: Request | undefined = q.order;
        order;
        order = order.nextLot
      ) {
        if (!(order.columns.left[order.id] > 0)) continue
        // All linked offers have the same country and delivery date.
        // Only a completed sale can change eligibility within this bid.
        let ready = !idle && eligible(order, item, q)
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
  const baseFreight = 0.008 * products[i].mass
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
          idleAt: -1,
        })
        order.columns.budget[order.id] = share < 1 ? share * left * bid : Infinity
        order.columns.left[order.id] = left
        order.quantity = order.start = order.end = order.next = 0
        order.idleAt = -1
        order.resale = depot.resale?.get(i)
        order.bid = bid
        order.nextLot = undefined
        order.columns.fundsAt[order.id] = -1
        depot.order = order
      }
      if (!depot.available) continue
      const held = stock(b, i)
      if (!(held > 0)) continue
      // Even fixed contracts must clear the delivered floor. Keep two-sided
      // depots regardless of price: their presence changes credit checks.
      // Basic goods have stock-dependent asks, so only use the posted
      // price shortcut for manufactured goods.
      if (!(left > 0) && i >= 5 && b.plant.price[i] >= highest) continue
      const ask = depot.row.ask(i)
      const floor = deliveredFloor(ask, baseFreight)
      if (!(left > 0) && floor >= highest) continue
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
        floor: 0,
        preference: 1,
        keep: 0,
        use: 0,
      })
      offer.columns.left[offer.id] = free
      offer.quantity = 0
      offer.nextLot = undefined
      offer.checked = free <= held ? 'opening' : undefined
      offer.ask = ask
      offer.floor = floor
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
  const requested = new Uint8Array(products.length)
  for (const members of productionAreas(w)) {
    requested.fill(0)
    const region: Region = {
      sites: [],
      need: 0,
      value: 0,
      inventory: 0,
      shared: [],
      index: regions.length,
      customs: [],
    }
    for (const b of members) {
      if (!open(b) || !onSurface(b)) continue
      const { service, capacity, manualRoom } = handlingCapacity(b)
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
        domesticDays: Math.ceil(3 / service),
        foreignDays: Math.ceil(8 / service),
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
      region.sites.push(depot)
      remaining.set(b, depot.remaining)
    }
    if (!region.sites.length) continue
    region.sites.sort((a, b) => stable(a.b.id, b.b.id))
    if (region.sites.length > 1) capOrders(region, requested)
    regions.push(region)
    const body = region.sites[0].b.bodyId
    const list = bodies.get(body)
    if (list) list.push(region)
    else bodies.set(body, [region])
  }
  // Only two or more surface ports can trade by land. Singletons still
  // contribute to demand, industrial losses and ship orders.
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
    markets.push({ book, demand, highest, selling: false })
    book.sort((a, b) => stable(a.sites[0].b.ownerId, b.sites[0].b.ownerId))
    for (const region of book) {
      // Input targets are fixed during clearing. Sum in site order while
      // pricing the shopping list, even on surfaces with no purchase order.
      // Physical stock and arrivals are still checked after each auction.
      const needs = (region.sites.length > 1)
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
          total += amount * depot.bids[i]
          if (needs && i >= 5 && depot.b.plant.inputs[i] > 0)
            needs[i] += Math.max(0, Math.min(depot.b.plant.inputs[i], storeGoal(depot.b, i)))
        }
        // Cash alone is a lower bound on approved funds at an open
        // desk. Only price the credit line if it can affect the share.
        if (total > 0 && (!depot.eligible || total > (depot.b.merchants ?? 0))) {
          const cash = depot.eligible ? approvedRoom(w, depot.b) : 0
          if (total > cash) depot.share = cash / total
        }
        if (depot.available || region.sites.length > 1)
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
  const buffer = spotBuffer(w)
  const quotes = buffer?.rows ?? []
  // A nested market must acquire its own rows until this auction ends.
  const nextPrice = buffer?.prices ?? priceRows(32)
  const retries = priceRows(2)
  if (buffer) { buffer.rows = undefined; buffer.prices = undefined }
  const groups = groupInputs(w)
  const bids: Quote[] = []
  let contractQuote: Quote | undefined
  // Share the buffers only within this clearing.
  // The per-item loops keep their cursors local, including on a retry.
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
      noSpotFunds(order, supply, q.columns.unit[q.id], buyer.funding.revision)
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
    const regular = quote(retries, w, supply, order, i, regularQuote, terms, true)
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
      if (manual && to.kind === 'city' && i < 5 && margin > 0 && to.labor?.force) {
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
  ) {
    const { days, freight, columns, id } = q
    const price = columns.price[id], unit = columns.unit[id]
    const from = supply.depot.b,
      buyer = order.depot,
      to = buyer.b
    const p = from.plant
    const shipping = amount * freight
    const cost = (p.unitCost?.[i] ?? p.price[i]) * amount + shipping
    const upstream = (p.embeddedFreight?.[i] ?? 0) * amount
    const origins = days > 30 ? departureMix(from, i) : undefined
    move(from, i, -amount)
    shipResale(w, from, i, amount)
    if (order.resale) order.resale.quantity = order.columns.left[order.id]
    const owners =
      days <= 30 ? loadOwners(from, i, amount) : consign(from, i, amount)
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
      move(to, i, amount)
      if (buyer.offer) buyer.offer.checked = undefined
      const direct = owners ? landOwners(from, i, owners, 1) : 0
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
      hold(to, parcel, parcel.invoice)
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

  function fillContract(i: number, a: Agreement, source: Supply, order: Request) {
    // Freight and quality cannot rescue a bid below the asking price.
    if (!(source.columns.left[source.id] > 0) || source.ask >= order.bid) return
    // Reuse the negotiated price until renewal. Freight and spoilage can
    // only raise the floor, and quality and duty can only lower the bid.
    // Keep the strict floor and inclusive bid of agreedPrice.
    if (!a.reprice && (
      a.unitPrice > order.bid ||
      source.floor >= a.unitPrice
    )) return
    if (!lineDemand(order.depot.b, i)) return
    const q = quote(retries, w, source, order, i, contractQuote, a)
    if (q) {
      contractQuote = q
      honor(i, q, a)
    }
  }

  function fillContracts(i: number, rows: Agreement[]) {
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
    for (const region of book) {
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
      if (!pool(region, i, orders, sellers)) separate = false
    }
    if (!orders.length || (!sellers.length)) return
    // A full sort is only needed on large ladders. Compact in original
    // order so tied offers keep their precedence, including linked lots.
    if (clearing.index && sellers.length > 12) {
      screenSellers(sellers, orders)
      if (!sellers.length) return
    }
    if (!shipping) {
      let kept = 0
      for (const order of orders)
        if (!excluded(w, order, i)) orders[kept++] = order
      orders.length = kept
      if (!anyFunded(w, orders, kept, i)) return
    }
    if (sellers.length > 1) rank(sellers, byAsk)
    let count = 0
    for (let j = 0; j < orders.length; j++) {
      const order = orders[j]
      if (separate && !shipping && !canBid(order, i)) continue
      order.start = count
      for (let k = 0; k < sellers.length; k++) {
        const seller = sellers[k]
        if (seller.floor >= order.bid) break
        if (
          seller.depot.region.sites.length === 1 &&
          seller.keep >= seller.quantity &&
          seller.use >= order.bid
        )
          continue
        // The invoice adds duty to at least the cheapest delivered price.
        // An embargo is an infinite duty. Neither needs freight or grade.
        const duty = customsDuty(w, seller.depot.region, order.depot.region, i)
        if (seller.floor >= order.bid / (1 + duty)) continue
        const q = quote(nextPrice, w, seller, order, i, quotes[count], undefined, false, groups, duty)
        if (q) quotes[count++] = q
      }
      order.end = count
    }
    if (shipping)
      for (const order of orders) {
        if (order.start === order.end || order.resale) continue
        let ceiling = Infinity
        for (let k = order.start; k < order.end; k++)
          ceiling = Math.min(ceiling, quotes[k].columns.landed[quotes[k].id])
        for (let port: Request | undefined = order; port; port = port.nextLot) {
          phase = 'afterFlights'
          const sent = shipping(port.depot.b, i, port.columns.left[port.id], ceiling)
          port.columns.left[port.id] -= sent
          order.quantity -= sent
        }
      }
    if (separate && shipping)
      for (const order of orders)
        if (order.start < order.end && !canBid(order, i))
          order.end = order.start
    allocate(w, i, orders, phase, quotes, bids, premium, trade)
  }

  try {
    const nextLot = lotRows(2 * nodes.size)
    for (let i = 0; i < products.length; i++) {
      phase = 'opening'
      // Keep recording industrial gaps even on surfaces without any bids.
      let canTrade = false
      for (const market of markets) {
        market.selling = !!market.demand[i] && prepareLots(nextLot, w, market.book, i, market.highest[i])
        if (market.selling) canTrade = true
      }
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
        region.need = region.inputNeeds?.[i] ?? 0
        reportGaps(region, i, incoming)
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
  }
  return remaining
}
