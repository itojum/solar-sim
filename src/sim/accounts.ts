import { material } from './materialId'
import type { ResidentPlan } from './monthlyResidents'
import { publishPorts, portIndex, portTerms, PortPlans } from './monthlyPorts'
import type { PopulationPlan } from './monthlyPopulation'
import { prepareFinance } from './monthlyFinance'
import type { ConstructionQuotes } from './monthlyConstruction'
import { facilityBuild } from './facilityBuild'
import { closeTraining, maintainSites, siteReserve } from './siteMonth'
import { productionFinance, closeProductionFinance } from './productionFinance'
import { trainingMonth } from './trainingMonth'
import { modeMonth } from './modeMonth'
import { settleServices } from './serviceReview'
import { reserveMarkets } from './clientServicesWasm'
import { closeResidents } from './residentsWasm'
import type { GroundTransfer } from './groundTransfers'
import type { OrderBook, PortOrders } from './orderBook'
import type { Port } from './portQuotes'
import { settlePorts } from './merchantWasm'
import { monthlyWords, type Operating } from './monthlyBatch'
import { prepareAgreements, agreementWords } from './monthlyAgreements'
import { prepareTariffs, tariffWords } from './monthlyTariff'
import { preparePayments } from './monthlyPayments'
import { prepareEnvironment } from './monthlyEnvironment'
import { applyUpkeep } from './monthlyUpkeep'
import { applyHousing, applyHomeOrder, firstHousehold } from './monthlyHousing'
import { distributionReserve } from './regionalWasm'
import { basicPrices, postMargins } from './closingWasm'
import { volumes } from '../wasm/volumes'
import { engine } from '../wasm/engine'
import { payWorkplaces } from './servicePayWasm'
import { supplementWages } from './companySharing'
import { reviewModes } from './operatorMode'
import { numericRow } from './numericRows'
import { closeOrbitOrders } from './orbitalOperator'
import { beginContracts } from './contractWork'
import { researchLandscape } from './serviceMethods'
import { reconstructionOrder, reconstruct } from './postwar'
import { postExport } from './exportFunds'
import {
  settleHousing,
  finishHousing,
  housingOutput,
  baseRent,
} from './housing'
import { reserveMonthlyClients, settleClients, inputs } from './clientServices'
import { regionalPrice } from './regionalPrice'
import { prepareInfrastructure, infrastructurePrice } from './infrastructure'
import { assignPlots } from './subsistence'
import { closeOccupations, schoolYear } from './occupations'
import { merchantFlow } from './merchantOffice'
import { reviewOreLots } from './warehouse'
import { layOutPlant } from './shapes'
import { baseIndex, productionAreas } from './baseIndex'
import { reviewNow } from './rotation'
import { originJournal, traceOrigins, type Mix } from './origins'
import { receiveResale } from './resale'
import {
  businessDebt,
  coverInventoryPayroll,
  fundUntilPayment,
  fundOperators,
  withLoanIndex,
} from './credit'
import { deliver } from './sales'
import { wearDeposits } from './ore'
import { reclaimDurables } from './scrap'
import { payFunds, withDividendClearing } from './equity'
import { closeExternal } from './externalCredit'
import { remit, settleMerchants } from './invoices'
import { postDomestic, finishReconciliation, type Audit } from './nationalAccounts'
import { bookMargins, type BilateralEntry, type MarginRow } from './tradeMargin'
import { chainOf, linkYear, realPrices } from './chain'
import { blend, realUnits } from './quality'
import { localTech } from './localTech'
import { build, repairSites } from './facilities'
import { repairHomes } from './building'
import { buildFactory } from './industrialPolicy'
import { develop, climateMonth } from './projects'
import { initializeAcademy, fundAcademies, settleAcademy } from './labs'
import { prepareHouseholds, settleHouseholds } from './households'
import {
  reviewServices,
  networkServices,
  serviceOutput,
  services as sectors,
  standardServicePrices,
} from './services'
import { incomeRate } from './tax'
import { consumerIndex, postCpi } from './cpi'
import { collectTradePeriod, openTradePeriod } from './dutyPolicy'
import { reviewBasics, settleBasics, finishGoods } from './basicFacilities'
import { allocateSubsidies } from './subsidies'
import { accumulateTraining, recruit, renewShifts } from './labor'
import { refresh } from './economy'
import { reviewFactories } from './industrialPolicy'
import { reviewYard } from './yardBusiness'
import { registerFactories } from './factories'
import { initializeCosts, receiveCost, updateProductionCost } from './costing'
import { tariff } from './tariff'
import { resources, YEAR, START_DAY } from './core'
import {
  domestic,
  manufacture,
  type ProductionLine,
  finishProduction,
  products,
  regionalCapacity,
  learnLocalProduction,
} from './products'
import {
  openDistrict,
  openDistricts,
  regionalLabor,
  distributeProduction,
  type District,
} from './regionalProduction'
import {
  prepareRegionalHouseholds,
  settleRegionalHouseholds,
} from './regionalHouseholds'
import { fundProcessing } from './recoveryCapital'
import { reserveMaterials } from './regionalMaterials'
import { prepareMonthlyFirms, reviewRegionalFirms } from './regionalFirms'
import type { Base, World, TradeTotal, Faction } from './types'

export type Plant = {
  periodServices?: {
    household: number
    officeSales: number
    officePurchases: number
    publicCost: number
    privateCost: number
    housing?: number
  }
  // Preserved food eaten in place of missing meals, last period
  rations?: number
  // Construction material the public works budget will pay for this month.
  buildGrant?: number
  ownSales?: number
  inputLots?: number[]
  publicOrders?: number
  privateOrders?: number
  warrant?: {
    owner: string
    arms: number
    works: number
    delivered?: number
    civil?: number
  }
  nutrientBill?: number
  openingStock?: number[]
  origins?: import('./origins').Origins
  quality?: number[]
  outputGrade?: number[]
  inputGrade?: number[]
  consumerBase?: number
  homeFood?: number
  unpaid?: number[]
  salePrice?: number[]
  essentialPaid?: number
  spoiled?: number[]
  // Physical units per 30 days, indexed by product, no monetary conversion.
  // Per-product maximum over 30 days. Shared inputs cannot be summed across lines.
  available?: number[]
  forecast?: number[]
  plan?: number[]
  useTrend?: number[]
  // What waiting firms would pay for a robot, when they are most of its buyers.
  pilotOrder?: import('./pilotOrder').PilotOrder
  glassBoards?: boolean
  resinDays?: number
  dockWait?: Record<number, number>
  robotBid?: number
  // Work and energy per unit mined, 1 for the ground of the Earth in 2026.
  digging?: number[]
  // Goods merchants would ship to other bodies, per 30 days, and the
  // price left after duty and freight (weighted mean for processed goods).
  inquiries?: number[]
  // Possible sales of a factory not yet built. Never warehouse orders.
  prospects?: Record<number, { volume: number; price: number }>
  netback?: number[]
  // Goods sent to other ports and not yet paid for, in Cr at the local price
  // on departure.
  afloat?: number[]
  periodGross?: number[]
  periodInputs?: number[]
  household?: number
  unitCost?: number[]
  embeddedFreight?: number[]
  lastBasicCost?: number[]
  // Share of on-hand units and their invoice less direct freight per unit of total stock.
  deliveries?: ({ share: number; net: number } | null)[]
  productionCost?: number[]
  productionFreight?: number[]
  halted?: boolean[]
  freight?: number[]
  stockFreight?: number[]
  stock: number[]
  price: number[]
  target: number[]
  made: number[]
  used: number[]
  inputs: number[]
  welfare: number
}
export type Meter = {
  homeFood?: number
  made: number[]
  used: number[]
  inputs: number[]
  // Food lost to decay since the last closing. Included in `used`.
  spoiled?: number
  // Preserved food eaten in place of missing meals since the last closing
  rations?: number
}
export type Accounts = {
  sectors?: number[]
  audit?: Audit
  cpi?: number
  // Fixed at closing. A later migration or change of sovereignty must not
  // change the denominator of the period's per-capita figures.
  residents?: number
  household?: number
  real: number
  customs: number
  gdp: number
  gross: number
  intermediate: number
  // Provider-side value added. Knowledge services are a subset.
  services?: number
  knowledge?: number
  // Commerce and transport, included in the two totals above.
  tradeOutput?: number
  tradeInputs?: number
  exports: number
  imports: number
  profit: number
  outgoing: number[]
  incoming: number[]
}
export type Deal = {
  origins?: Mix
  resale?: boolean
  haulage?: { owner: string; amount: number }
  freight?: number
  tariff: number
  day: number
  from: string
  to: string
  seller: string
  buyer: string
  item: number
  quantity: number
  value: number
  profit: number
  // Valued at departure: the goods sent at the port's price, and the fuel and
  // supplies used on the voyage. At arrival: the goods at the local price.
  goodsCr?: number
  materialsCr?: number
  landedCr?: number
}
const line = (): number[] => numericRow(products.length)
function blank(): Accounts {
  const accounts = {
    residents: 0,
    services: 0,
    knowledge: 0,
    household: 0,
    real: 0,
    customs: NaN,
    gdp: 0,
    gross: 0,
    intermediate: 0,
    exports: 0,
    imports: 0,
    profit: 0,
    outgoing: line(),
    incoming: line(),
    // Reconciliation, margins and CPI are posted in this order.
    audit: undefined,
    sectors: undefined,
    tradeOutput: undefined,
    tradeInputs: undefined,
    cpi: undefined,
  }
  accounts.customs = 0
  return accounts
}
const meter = (): Meter => ({
  made: [0, 0, 0, 0, 0],
  used: [0, 0, 0, 0, 0],
  inputs: [0, 0, 0, 0, 0],
})
const annual = YEAR / 30
function basic(w: World, b: Base, p: Plant) {
  const market = w.markets?.[b.bodyId]
  const index = w.factions[b.ownerId]?.priceTerms?.index ?? 1
  for (let i = 0; i < resources.length; i++) {
    const r = resources[i]
    const spot = market?.prices[r] ?? products[i].price
    const freight = market?.freight?.[r] ?? 0
    const local =
      !!p.lastBasicCost?.[i] || (!!b.stock[r] && !!p.deliveries?.[i]?.share)
    p.stock[i] = b.stock[r]
    p.target[i] = b.reserves[r] * 0.75
    p.price[i] = local ? regionalPrice(p, i, products[i].price * index) : spot
    if (local || market?.freight || p.freight)
      (p.freight ??= line())[i] = local
        ? p.stock[i] > 0
          ? (p.stockFreight?.[i] ?? 0)
          : 0
        : freight
  }
}
export function initializePlant(w: World, b: Base) {
  initializeAcademy(b)
  registerFactories(b, w.factions[b.ownerId])
  if (b.status === 'abandoned') return
  if (b.plant) {
    initializeCosts(b.plant)
    b.meter ??= meter()
    return
  }
  const p = layOutPlant({
    consumerBase: w.cpiBase,
    freight: line(),
    stock: line(),
    price: line(),
    target: line(),
    made: line(),
    used: line(),
    inputs: line(),
    welfare: 1,
  })
  b.plant = p
  b.meter = meter()
  basic(w, b, p)
  const f = w.factions[b.ownerId]
  manufacture(b, f, p, true)
  p.openingStock = p.stock.slice()
  initializeCosts(p)
  for (let i = 0; i < products.length; i++) updateProductionCost(b, f, i)
}
export function initializeAccounts(w: World) {
  // Only a save from before this record lacks it everywhere. A country that
  // split off since and has shipped nothing yet must stay without one.
  const nations = Object.values(w.factions)
  if (nations.every((f) => f.lastFreightDay === undefined))
    for (const f of nations) f.lastFreightDay = w.day
  w.tradeRecord ??= { since: w.day, imports: {}, exports: {} }
  for (const b of Object.values(w.bases)) initializePlant(w, b)
}
// Only synchronous monthly sales can use the scratch journal. Previously
// published deals and invoices waiting for closing must remain independent.
// Physical cargo belongs to the site; national totals belong to the owner
// at dispatch. Only immediate sales in this clearing use both shortcuts.
type PostingPort = {
  row: PortOrders
  owner: Faction
  office?: ReturnType<typeof merchantFlow>
  imports?: Totals
  exports?: Totals
  body?: Accounts
  deflator?: number
  local?: MarginRow
  country?: MarginRow
  planet?: MarginRow
}
export type SalesJournal = {
  world: World
  rows: Deal[]
  used: number
  first: number
  ports: PostingPort[]
  pairs: number[]
}
const journals = new WeakMap<World, SalesJournal>()
let posting: SalesJournal | undefined

// Number the actual ports once, in market order. Neither opening a port nor
// asking for a quote creates a merchant office or a trade history entry.
export function openSalesPorts(w: World, ports: Port[], orders: OrderBook) {
  if (posting?.world !== w || engine?.world) return
  const rows = posting.ports
  for (const b of ports) {
    const row = orders.at(b)
    row.posting = rows.length
    rows.push({
      row, owner: w.factions[b.ownerId], office: b.office?.current,
      imports: undefined, exports: undefined, body: undefined, deflator: undefined,
      local: undefined, country: undefined, planet: undefined,
    })
  }
}

export function postMonthlySales(w: World, clear: () => void) {
  const previous = posting
  const journal = journals.get(w) ?? {
    world: w, rows: [], used: 0, first: 0, ports: [], pairs: [],
  }
  journal.first = w.unposted?.length ?? 0
  journals.delete(w)
  posting = journal
  if (w.unposted) w.unposted = w.unposted.slice()
  try {
    clear()
    // Only cross-border sales can be visible after settlement. Compact
    // the private tail in place, retaining domestic rows even when they
    // were interleaved with the 80 most recent public receipts.
    if (!w.unposted?.length) {
      let visible = w.deals?.length ?? 0
      let used = journal.used
      for (let i = used - 1; visible && i >= 0; i--) {
        const d = journal.rows[i]
        if (d.seller === d.buyer || !(d.quantity > 0)) continue
        visible--
        journal.rows[i] = journal.rows[--used]
      }
      journal.rows.length = used
      journal.used = 0
      journals.set(w, journal)
    }
  } finally {
    for (const site of journal.ports) site.row.posting = -1
    journal.ports.length = 0
    posting = previous
  }
}

function receipt(batch?: SalesJournal): Deal {
  if (batch && batch.used < batch.rows.length) return batch.rows[batch.used++]
  const row = {
    origins: undefined,
    resale: undefined,
    haulage: undefined,
    freight: NaN,
    tariff: NaN,
    day: 0,
    from: '',
    to: '',
    seller: '',
    buyer: '',
    item: 0,
    quantity: NaN,
    value: NaN,
    profit: NaN,
    goodsCr: NaN,
    materialsCr: NaN,
    landedCr: NaN,
  }
  if (batch) batch.rows[batch.used++] = row
  return row
}

// Only the last 80 cross-border deals are visible. The full journal
// remains available to the auction and to every ledger at the close.
let clearing: World | undefined
export function withDealFeed<T>(w: World, run: () => T) {
  const previous = clearing
  if (previous === w) return run()
  clearing = w
  const start = w.unposted?.length ?? 0
  const limit = Math.max(80, w.deals?.length ?? 0)
  try {
    return run()
  } finally {
    clearing = previous
    publishDeals(w, start, limit)
  }
}

function publishDeals(w: World, start: number, limit: number) {
  const ledger = w.unposted
  if (!ledger) return
  let first = ledger.length, count = 0
  while (first > start && count < limit) {
    const d = ledger[--first]
    if (d.seller !== d.buyer && d.quantity > 0) count++
  }
  if (!count) return
  const feed = (w.deals ??= [])
  const drop = feed.length + count - limit
  if (drop > 0) {
    feed.copyWithin(0, drop)
    feed.length -= drop
  }
  for (let i = first; i < ledger.length; i++) {
    const d = ledger[i]
    if (d.seller !== d.buyer && d.quantity > 0) feed.push(d)
  }
}

// Settlement belongs to the seller who dispatched the goods. Revenue is not
// extra output: the goods have already been valued once at production.
export function bookSale(
  w: World,
  from: Base,
  to: Base,
  item: number,
  quantity: number,
  unitPrice: number,
  cost: number,
  seller = from.ownerId,
  shipping = 0,
  upstreamFreightCr?: number,
  haulage?: Deal['haulage'],
  quality = from.plant?.quality?.[item] ?? 1,
  goodsCr = quantity * (from.plant?.price[item] ?? unitPrice),
  materialsCr = 0,
  // Put aboard a ship earlier. Sales within a body change hands at once.
  dispatched = 0,
  origins?: Mix,
  resale?: boolean,
  purchased?: boolean,
  manifest?: import('./ownerStock').Manifest,
  direct = 0,
  // Immediate surface deliveries settle under the same owner pair and
  // tariff as the winning quote. In-transit cargo pays the arrival rate.
  rate = tariff(w, seller, to.ownerId, item),
  surface?: GroundTransfer,
) {
  recordDelivery(w, from, to, item, {
    quantity, unitPrice, cost, shipping, upstreamFreightCr,
    seller, haulage, quality, goodsCr, materialsCr, dispatched,
    origins, purchased, manifest,
  }, resale, direct, rate, surface)
}

type Delivery = {
  sourceSlot?: number
  targetSlot?: number
  quantity: number
  unitPrice: number
  cost: number
  shipping: number
  upstreamFreightCr?: number
  seller?: string
  haulage?: Deal['haulage']
  quality?: number
  goodsCr?: number
  materialsCr?: number
  dispatched?: number
  origins?: Mix
  purchased?: boolean
  manifest?: import('./ownerStock').Manifest
}

// The surface auction reuses a single working row for every
// immediate delivery. Read them synchronously; the receipt, journal and
// visible feed must never retain the auction's working row.
export function recordDelivery(
  w: World, from: Base, to: Base, item: number,
  line: Delivery, resale: boolean | undefined, direct: number, rate: number,
  surface?: GroundTransfer,
) {
  const {
    unitPrice, cost, shipping, upstreamFreightCr, seller = from.ownerId, haulage,
    quality = from.plant?.quality?.[item] ?? 1,
    goodsCr = line.quantity * (from.plant?.price[item] ?? unitPrice),
    materialsCr = 0, dispatched = 0, origins, purchased, manifest,
  } = line
  const quantity = Number.isFinite(rate) ? line.quantity : 0
  if (purchased) {
    from.merchants = (from.merchants ?? 0) + quantity * unitPrice
  } else if (dispatched > 0) deliver(from, item, dispatched, quantity, manifest)
  else if (!surface && from.enterpriseStock && quantity > 0) {
    const s = from.enterpriseStock
    const rest = Math.max(0, quantity - direct)
    s.shipped[item] += rest
    if (direct) {
      const fixed = (s.direct ??= {})
      fixed[item] = (fixed[item] ?? 0) + rest
    }
  }
  const value = surface?.value ?? quantity * unitPrice
  const batch = posting?.world === w ? posting : undefined
  let source: PostingPort | undefined, target: PostingPort | undefined
  if (batch) {
    const index = batch.used * 2
    const a = line.sourceSlot ?? -1, b = line.targetSlot ?? -1
    if (a >= 0 && b >= 0) {
      const origin = batch.ports[a], destination = batch.ports[b]
      if (origin?.row.port === from && destination?.row.port === to &&
          origin.owner.id === seller && destination.owner.id === to.ownerId) {
        source = origin
        target = destination
      }
    }
    batch.pairs[index] = source ? a : -1
    batch.pairs[index + 1] = target ? b : -1
  }
  const d = receipt(batch)
  d.origins = origins
  d.resale = resale
  d.haulage = haulage
  d.freight = surface?.freight ?? Math.min(value, Math.max(0, shipping))
  d.tariff = surface?.duty ?? (value ? value * rate : 0)
  d.day = w.day
  d.from = from.id
  d.to = to.id
  d.seller = seller
  d.buyer = to.ownerId
  d.item = item
  d.quantity = quantity
  d.value = value
  d.profit = surface?.profit ?? value - cost
  d.goodsCr = goodsCr
  d.materialsCr = materialsCr
  d.landedCr = surface?.landed ?? (to.plant
    ? quantity * to.plant.price[item]
    : value + d.tariff)
  if (quantity > 0) {
    const invoice = surface?.debit ?? value + d.tariff
    if (resale) receiveResale(w, to, item, quantity, invoice)
    if (surface) surface.settle(from, to)
    else to.merchants = (to.merchants ?? 0) - invoice
    const buyerOffice = target
      ? (target.office ??= merchantFlow(to))
      : merchantFlow(to)
    buyerOffice.imports += invoice
    // Producers receive their local sale price via sellOutput. Only the
    // difference belongs to the exporting desk, including on a discount.
    const proceeds = surface?.margin ?? (purchased
      ? value
      : postExport(from, item, unitPrice, quantity))
    const out = source ? (source.office ??= merchantFlow(from)) : merchantFlow(from)
    // Only the successful inter-body leg can fund a freight management
    // commission. The carrier's shared leg has its own existing settlement.
    if (from.bodyId !== to.bodyId && from.ownerId === seller && !resale) {
      const net = Math.min(
        d.freight - (haulage?.amount ?? 0),
        proceeds,
        d.profit,
      )
      if (net > 0) out.spaceFee = (out.spaceFee ?? 0) + net * 0.05
    }
    out.exports += value
    out.sales += proceeds
  }
  if (to.plant && quantity > 0)
    blend(to.plant, item, to.plant.stock[item] - quantity, quantity, quality)
  if (quantity > 0)
    receiveCost(
      to,
      item,
      quantity,
      value + d.tariff,
      d.freight,
      upstreamFreightCr ??
        quantity * (from.plant?.embeddedFreight?.[item] ?? 0),
    )
  ;(w.unposted ??= []).push(d)
  // The carrier already funded the empty leg. Its recovery is offset by the
  // exact same expense in the seller's contract, even if a shipment is lost.
  if (haulage) {
    const carrier = w.factions[haulage.owner]
    carrier.tradeProfit = (carrier.tradeProfit ?? 0) + haulage.amount
  }
  const f = source?.owner ?? w.factions[seller]
  f.tradeProfit = (f.tradeProfit ?? 0) + d.profit
  if (seller !== to.ownerId && quantity > 0) {
    // Retain totals after individual receipts leave the bounded global feed.
    // Use ownership at the time of the sale even after a base changes hands.
    if (w.tradeRecord) {
      const incoming = accumulate(importTotals, w.tradeRecord.imports, to.ownerId, to, value, w.day, target?.imports)
      const outgoing = accumulate(exportTotals, w.tradeRecord.exports, seller, from, value, w.day, source?.exports)
      if (target) target.imports = incoming
      if (source) source.exports = outgoing
    }
    if (clearing !== w) {
      const recent = (w.deals ??= [])
      recent.push(d)
      if (recent.length > 80) recent.shift()
    }
  }
}
// These counters are cumulative, including after a port changes owner.
// Keep the three destination rows together. The contract determines the
// exporting country, which can differ from the current owner of a port.
type Totals = {
  book: Record<string, TradeTotal>
  nation: string
  body: string
  site: string
  countryTotal: TradeTotal
  bodyTotal: TradeTotal
  siteTotal: TradeTotal
}
const importTotals = new WeakMap<Base, Totals>()
const exportTotals = new WeakMap<Base, Totals>()
function accumulate(
  index: WeakMap<Base, Totals>,
  book: Record<string, TradeTotal>,
  nation: string,
  b: Base,
  value: number,
  day: number,
  row = index.get(b),
) {
  if (!row || row.book !== book || row.nation !== nation ||
      row.body !== b.bodyId || row.site !== b.id) {
    row = {
      book, nation, body: b.bodyId, site: b.id,
      countryTotal: (book[nation] ??= { count: 0, amount: 0, last: day }),
      bodyTotal: (book[b.bodyId] ??= { count: 0, amount: 0, last: day }),
      siteTotal: (book[b.id] ??= { count: 0, amount: 0, last: day }),
    }
    index.set(b, row)
  }
  addTotal(row.countryTotal, value, day)
  addTotal(row.bodyTotal, value, day)
  addTotal(row.siteTotal, value, day)
  return row
}

function addTotal(row: TradeTotal, value: number, day: number) {
  row.count++
  row.amount += value
  row.last = day
}
type Opening = { prices?: () => Base[] }
// Factory charges are used during review, never by deferred settlements.
const factoryCharges = new Float64Array(40)
export function productionMonth(w: World, cycle = 1, rehearsal = false, opening?: Opening) {
  const reports = withLoanIndex(() => produce(w, cycle, rehearsal, opening), w)
  if (w.day === START_DAY + 30 && !rehearsal)
    for (const b of Object.values(w.bases))
      for (const name in b.businesses)
        b.businesses[name].openingSales = undefined
  return reports
}
function produce(w: World, cycle: number, rehearsal: boolean, opening?: Opening) {
  if (!opening) fundAcademies(w)
  if (w.companies) fundOperators(w)
  const quarterly = (w.day - START_DAY) % 90 === 0
  const rivals: Record<string, number> = {}
  const active: Base[] = []
  const pending: Array<() => void> = []
  const areas = productionAreas(w)
  const all = baseIndex(w).all
  const employers: Base[] = []
  const joint = new Map<Base, District>()
  const residents = engine?.production.combined ? new Map<Base, ResidentPlan>() : undefined
  const ports = engine?.production.combined ? new PortPlans(engine.production) : undefined
  const population = residents && new Map<Base, PopulationPlan>()
  let largestDistrict = 0, pooled = 0
  for (const sites of areas) {
    const b = sites[0]
    largestDistrict = Math.max(largestDistrict, sites.length)
    if (sites.length > 1) pooled += sites.length
    if (!b.blockade) rivals[b.bodyId] = (rivals[b.bodyId] ?? 0) + 1
  }
  for (const b of all) {
    if (b.status === 'abandoned') {
      if (b.works) {
        b.works.condition = Math.max(0, b.works.condition - 0.005)
        b.works.orbitalMW = b.works.ringSeats = b.works.localControl = 0
      }
      b.occupations = undefined
      b.plant = undefined
      b.meter = undefined
      b.households = undefined
      reviewOreLots(w, b)
      b.enterpriseStock = undefined
      b.serviceSales = undefined
      b.serviceMarket = undefined
      b.serviceDemand = undefined
      continue
    }
    beginContracts(b)
    finishHousing(b, w.factions[b.ownerId])
    initializePlant(w, b)
    if (!engine?.world) {
      basic(w, b, b.plant!)
      prepareMeters(b)
    }
    active.push(b)
  }
  if (engine?.world) {
    basicPrices(engine.world, w, opening?.prices?.() ?? active)
    for (const b of active) prepareMeters(b)
    modeMonth(engine.world, w, active)
  }
  function prepareMeters(b: Base) {
    const p = b.plant!,
      counter = b.meter!
    // Copy metered basic goods. Manufacture reads the last completed
    // processing period's use before resetting the remaining product rows.
    for (let i = 0; i < resources.length; i++) {
      p.made[i] = counter.made[i]
      p.used[i] = counter.used[i]
      p.inputs[i] = counter.inputs[i]
      counter.used[i] = counter.inputs[i] = counter.made[i] = 0
    }
    ;(p.spoiled ??= line())[3] = counter.spoiled ?? 0
    counter.spoiled = 0
    p.homeFood = 0
    p.rations = counter.rations ?? 0
    counter.rations = 0
    b.incomeRate = w.factions[b.ownerId].budget?.nextIncomeRate ?? incomeRate
    if (engine?.world) return
    for (const name of b.factories ?? []) {
      const shop = b.plots?.[name]
      if (
        shop &&
        shop.item >= 15 &&
        (shop.lots.length > 1 || shop.lots[0]?.method)
      )
        reviewModes(w, b, shop)
    }
  }
  // Wasm funds every region before any post-production settlement.
  // TS keeps the original order, settling each region immediately.
  const districts = engine?.world && openDistricts(areas, w)
  const batches: NonNullable<ReturnType<typeof manufacture>>[] = []
  function prepareOrders(market: Base, owner: Faction, sites: Base[], d?: District) {
    if (d) prepareRegionalHouseholds(market, sites, owner)
    else prepareHouseholds(market, domestic, owner)
  }
  function prepareJobs(b: Base, owner: Faction, reviews?: Set<Base>) {
    const automation = localTech(b, owner).automation
    if (!reviews) accumulateTraining(b, quarterly)
    if (reviews ? reviews.has(b) : reviewNow(b, w.day, cycle)) recruit(b, automation, w.companies)
    else renewShifts(b, automation, w.companies)
  }
  let equipmentLimits: Map<Base, number> | undefined
  if (districts && engine?.world) {
    // Recruitment is local. Keep advances and production in their original
    // order, after all shared workplaces have posted this month's payroll.
    const owners = areas.map((sites) => {
      const d = districts.get(sites)
      const market = d?.market ?? sites[0]
      const owner = w.factions[market.ownerId]
      prepareOrders(market, owner, sites, d)
      return owner
    })
    const sitesInOrder = areas.flat()
    const reviews = trainingMonth(engine.world, w, sitesInOrder, cycle)
    for (const [i, sites] of areas.entries())
      for (const b of sites) prepareJobs(b, owners[i], reviews)
    payWorkplaces(engine.world, w, areas)
    equipmentLimits = productionFinance(engine.world, w, sitesInOrder)
  }
  // Training and payroll can grow Wasm memory. Bind production views only
  // after the variable-length preparation ledgers have released their data.
  const monthly = engine?.production
  engine?.resident?.align(areas)
  const environment = monthly?.combined && areas.length ? prepareEnvironment(w) : undefined
  const finance = environment && prepareFinance(w)
  const terms = environment && portTerms(w)
  const scratchWords = monthly?.combined
    ? monthlyWords(areas.length, all.length, pooled, active) + (environment?.words ?? 0) + (finance?.words ?? 0) +
      tariffWords(w) + agreementWords(w)
    : Math.max(distributionReserve(largestDistrict), engine?.world ? siteReserve(active) : 0)
  monthly?.begin(areas.length, all.length, scratchWords)
  const globalWords = environment?.bind(monthly!).length ?? 0
  const fiscalWords = finance?.bind(monthly!).length ?? 0
  const tariffs = environment && prepareTariffs(w, monthly!)
  const scratchStart = environment ? monthly!.allocate(0).byteOffset : 0
  for (const sites of areas) {
    const d = districts
      ? districts.get(sites)
      : sites.length > 1
        ? openDistrict(sites, w)
        : undefined
    const market = d?.market ?? sites[0]
    const owner = w.factions[market.ownerId]
    if (!districts) {
      prepareOrders(market, owner, sites, d)
      for (const b of sites) {
        prepareJobs(b, owner)
        supplementWages(w, b)
        fundUntilPayment(b, owner)
        fundProcessing(b)
        const p = b.plant!
        for (let i = 0; i < 5; i++) {
          const cost = updateProductionCost(b, owner, i)
          if (p.made[i] > 0) (p.lastBasicCost ??= [0, 0, 0, 0, 0])[i] = cost
        }
        if (d) joint.set(b, d)
      }
    }
    if (d) {
      if (!engine?.world) regionalLabor(market, sites)
      prepareMonthlyFirms(market, sites)
      regionalCapacity(d, owner)
      if (districts) for (const b of sites) joint.set(b, d)
    }
    let extra = 0
    if (w.postwar) {
      if (d) {
        for (const [j, site] of sites.entries()) {
          const need = reconstructionOrder(w, site)
          d.works[j] += need
          d.worksTotal += need
        }
      } else extra = reconstructionOrder(w, market)
    }
    const prepared = manufacture(
      market,
      owner,
      market.plant!,
      false,
      market.blockade ? 0 : Math.max(0, (rivals[market.bodyId] ?? 1) - 1),
      d,
      extra,
      monthly ? batches.length : undefined,
      equipmentLimits?.get(sites[sites.length - 1]),
      w,
      terms,
    )
    if (prepared) {
      if (environment) {
        const sizes = prepared.block.clearing!.sections
        sizes[12] = environment.link(sites, prepared.monthly).length
        sizes[13] = batches.length === 0 ? globalWords : 0
        sizes[18] = batches.length === 0 ? fiscalWords : 0
        sizes[20] = batches.length === 0 ? tariffs?.data.length ?? 0 : 0
      }
      batches.push(prepared)
    } else finishArea(sites, market, owner, d)
  }
  finance?.seal()
  const payments = monthly?.combined ? preparePayments(w, batches, monthly, scratchStart) : undefined
  const agreements = monthly?.combined && tariffs
    ? prepareAgreements(w, batches, monthly, scratchStart, tariffs) : undefined
  if (monthly?.combined && batches.length)
    monthly.area(0).clearing!.sections[22] = agreements?.data.length ?? 0
  monthly?.run()
  payments?.cargo()
  const operating = engine?.world
  let first = 0
  for (const [index, prepared] of batches.entries()) {
    // A replacement loan, construction financing or a project event must
    // see the preceding regions' books and chronicle in their original order.
    const { b, district } = prepared
    if (operating && index > first &&
        (prepared.batch.desk.needsBank() ||
          (district ? district.sites.some(hasProject) : hasProject(b)))) {
      finishGroup(operating, first, index)
      first = index
    }
    finishProduction(prepared)
    if (!operating) finishArea(district?.sites ?? [b], b, w.factions[b.ownerId],
      district, prepared.batch.lines, prepared.tasks)
    else if (district) {
      distributeProduction(district)
      for (const site of district.sites) learnLocalProduction(site, undefined, prepared.batch.lines)
    }
  }
  if (operating && first < batches.length) finishGroup(operating, first, batches.length)

  function hasProject(b: Base) {
    return b.homesite || b.slipway || b.construction || b.factoryProjects?.length ||
      (b.works && (b.works.job || b.works.owner !== b.ownerId))
  }
  function finishGroup(world: NonNullable<typeof operating>, start: number, end: number) {
    const sites: Base[] = []
    const regions: District[] = []
    for (let i = start; i < end; i++) {
      const { b, district } = batches[i]
      if (district) {
        regions.push(district)
        sites.push(...district.sites)
      } else sites.push(b)
    }
    const settle = maintainSites(world, w, sites, regions)
    for (const b of sites) construct(b, w.factions[b.ownerId])
    settle()
    closeTraining(world, w, sites)
    for (let i = start; i < end; i++) {
      const { b, district } = batches[i]
      reviewArea(district?.sites ?? [b], b, w.factions[b.ownerId], district)
    }
  }

  function construct(b: Base, owner: Faction, quotes?: ConstructionQuotes) {
    if (w.postwar) reconstruct(w, b)
    if (engine?.world) facilityBuild(engine.world, w, b, owner)
    else build(w, b, owner, quotes)
    buildFactory(w, b, owner, quotes)
  }

  function finishArea(
    sites: Base[],
    market: Base,
    owner: Faction,
    d?: District,
    lines?: ProductionLine[],
    tasks?: NonNullable<ReturnType<typeof manufacture>>['tasks'],
  ) {
    if (d) distributeProduction(d)
    let changed: Set<Base> | undefined
    const operating = tasks?.operating
    if (operating?.ports) publishPorts(ports!, sites, operating.ports)
    if (operating?.population)
      for (const site of sites) population!.set(site, operating.population)
    if (operating?.residents)
      for (const site of sites) residents!.set(site, operating.residents)
    const settleMaterials = operating ? applyUpkeep(operating.upkeep, sites, d) : d && reserveMaterials(d, owner)
    if (operating?.housing && !operating.work) applyHousing(operating.housing, sites)
    else {
      let cursor = firstHousehold(sites)
      for (let i = 0; i < sites.length; i++) {
        const b = sites[i]
        if (!operating) {
          if (d && !tasks) learnLocalProduction(b, undefined, lines)
          prepareInfrastructure(b)
          repairSites(b, owner, d?.repairs[i])
        }
        const before = b.lastInvestment, plants = b.factories?.length
        const home = !!b.homesite || b.construction?.target === -1 || b.construction?.target === -4
        // Bidding to open a materials factory reprices its output. The
        // warehouse reservation used the earlier quote, but households
        // decide how much to repair at the cost after that auction.
        const cost = b.plant!.productionCost?.[material]
        construct(b, owner, operating?.work)
        if (operating && (b.lastInvestment !== before || b.factories?.length !== plants))
          (changed ??= new Set()).add(b)
        if (b.kind === 'city') {
          const posted = !!operating?.housing && !home && cost === b.plant!.productionCost?.[material] &&
            applyHomeOrder(operating.housing, b, i, cursor)
          if (!posted) repairHomes(b)
          if (!b.blockade) cursor += 2 * (b.households?.groups.length ?? 0)
        }
      }
      settleMaterials?.(operating?.work?.warehouses)
    }
    for (let i = 0; i < sites.length; i++) {
      const b = sites[i]
      // Any intervening purchase invalidates the dependent energy meters.
      // Never overwrite a newer local stock with a projected balance.
      const built = !!operating && !changed?.has(b) && (!b.grid || !!operating.development?.post(b, i))
      if (!built) develop(w, b, owner)
      const recycled = built && (!b.households?.retiredGoods || !!operating.recycling?.post(b))
      if (!recycled) {
        if (operating) (changed ??= new Set()).add(b)
        reclaimDurables(b)
      }
      if (!recycled || !operating.academy?.post(b))
        settleAcademy(b, owner.knowledge?.count.automation)
    }
    reviewArea(sites, market, owner, d, operating, changed)
  }
  function reviewArea(
    sites: Base[], market: Base, owner: Faction, d?: District,
    tasks?: Operating, changed?: Set<Base>,
  ) {
    const review = changed ? undefined : tasks?.review
    const invoices = tasks?.invoices
    if (d) reviewRegionalFirms(w, market, sites, pending, review, invoices, changed, tasks?.branches, tasks?.review?.accounts.cargo)
    else {
      const bills = reviewFactories(
        w, market, owner, pending, undefined, engine?.world ? undefined : factoryCharges,
        undefined, review, changed ? undefined : invoices, tasks?.review?.accounts.cargo,
      )
      reviewYard(w, market, owner, pending, bills)
      reviewBasics(w, market, owner, true, bills, changed ? undefined : invoices?.basics)
    }
    employers.push(market)
  }
  // Every bill of the month is in, so the ground can change for the next one.
  if (engine?.world) closeProductionFinance(engine.world, w, employers)
  else {
    if (!environment?.post()) {
      wearDeposits(w)
      climateMonth(w)
    }
    // Compare applications across all ports before any cash is disbursed.
    allocateSubsidies(w, employers, payments?.subsidies())
    const bridges = payments?.payroll()
    for (const b of employers) coverInventoryPayroll(b, w.factions[b.ownerId], bridges)
  }
  // Processing shares have been issued. The next recovery issue is in
  // creditMonth, after every port has settled its investors.
  if (engine?.world) settleProduction()
  else withDividendClearing(settleProduction)
  function settleProduction() {
    if (engine?.world) finishGoods(pending, employers, active.filter(b => !joint.has(b)))
    else {
      for (const finish of pending) finish()
      for (const b of active)
        if (!joint.has(b)) settleBasics(b, w.factions[b.ownerId], false)
    }
    if (engine?.world)
      networkServices(active, w, reserveMarkets(engine.world, w, active))
    else {
      const books: ReturnType<typeof reserveMonthlyClients>[] = []
      for (const b of active)
        books.push(reserveMonthlyClients(b, businessDebt(w.factions[b.ownerId].bank, b.id)))
      networkServices(active, w, () => {
        for (let index = 0; index < books.length; index++) {
          const book = books[index]
          if (book) settleClients(active[index], book, true)
        }
      }, population)
    }
    if (w.orbitalDepots) closeOrbitOrders(w)
    const fields = researchLandscape(w.seed, sectors, rehearsal)
    const live = engine?.world
    if (live) settlePorts(live, w, active, b => reviewOreLots(w, b), group => settleServices(live, group, fields))
    else for (const b of active) {
      reviewServices(b, true, fields)
      reviewOreLots(w, b)
      settleMerchants(b, w.factions[b.ownerId], w)
      payFunds(w, b)
      remit(w, b)
    }
  }
  closeExternal(w)
  if (engine?.world) {
    closeResidents(engine.world, w, active, joint)
    return
  }
  for (const b of active) {
    const owner = w.factions[b.ownerId]
    const p = b.plant!
    const district = joint.get(b)
    const plan = residents?.get(b)
    if (!district) settleHouseholds(b, undefined, undefined, plan)
    else if (district.sites[0] === b)
      settleRegionalHouseholds(district.market, district.sites, plan)
    settleHousing(b, owner, quarterly, plan)
    refresh(b, owner, undefined, true, population?.get(b))
    b.welfare = p.welfare
  }
  if (ports) return { ports, finance, population, tariffs, agreements }
}
// Provider-side units keep remote communications at the producing base.
function benchmarkServices(w: World) {
  return sectors.map((name, i) => {
    let units = 0,
      value = 0
    for (const id in w.bases) {
      const b = w.bases[id],
        m = b.serviceMarket?.[name]
      if (!m || b.bodyId !== 'earth' || b.status === 'abandoned') continue
      units += (m.served - m.remoteIn + m.remoteOut) * (m.quality ?? 1)
      value += m.price * (m.served - m.remoteIn) + m.remoteIncome
      if (m.clients) {
        units += m.clients.supplied
        value += m.clients.sales
      }
    }
    return units > 0 ? value / units : standardServicePrices[i]
  })
}
export function serviceVolume(
  b: Base,
  prices: number[],
  research = 1,
  index = consumerIndex(b),
) {
  const market = b.serviceMarket
  let volume = 0
  if (market)
    for (let i = 0; i < sectors.length; i++) {
      const m = market[sectors[i]]
      if (m.clients)
        volume += (m.clients.supplied - m.clients.received) * prices[i]
      volume +=
        (m.served - m.remoteIn + m.remoteOut) * (m.quality ?? 1) * prices[i]
    }
  return (
    volume +
    (research * (b.academy?.spent ?? 0) * 100) / (index || 100)
  )
}
// Receipts post to three accounts in order (site, nation, body).
// Avoid building a list of accounts for each side of every invoice.
function postOutgoing(a: Accounts, item: number, value: number) {
  a.exports += value
  a.outgoing[item] += value
}

function postImport(a: Accounts, item: number, value: number, duty: number) {
  a.customs += duty
  a.imports += value
  a.incoming[item] += value
}

function addOutput(aggregate: Accounts, a: Accounts) {
  aggregate.exports += a.exports
  aggregate.imports += a.imports
  aggregate.household! += a.household!
  aggregate.real += a.real
  aggregate.gross += a.gross
  aggregate.intermediate += a.intermediate
  aggregate.gdp += a.gdp
}

export function closeAccounts(w: World, bilateral?: BilateralEntry, ports?: PortPlans) {
  const servicePrices = (w.serviceBasePrices ??= w.basePrices
    ? standardServicePrices.slice()
    : benchmarkServices(w))
  // Use a common opening basket. Legacy series retain their catalogue basis.
  if (!w.basePrices) {
    const price = products.map((p) => p.price)
    if (w.accountsDay === undefined) {
      const quantity = line(),
        value = line(),
        net = line()
      let nominal = 0,
        serviceDifference = 0
      for (const b of Object.values(w.bases)) {
        const p = b.plant
        if (!p || b.bodyId !== 'earth' || b.status === 'abandoned') continue
        serviceDifference +=
          serviceOutput(b) -
          inputs(b) +
          housingOutput(b) -
          (b.housing?.units ?? 0) * baseRent +
          (b.academy?.spent ?? 0) -
          serviceVolume(b, servicePrices) +
          (b.infrastructure?.publicCost ?? 0) -
          (b.infrastructure?.publicUnits ?? 0) * infrastructurePrice
        for (let i = 0; i < price.length; i++) {
          const units = realUnits(p, i)
          net[i] += units
          nominal += (p.made[i] - p.inputs[i]) * p.price[i]
          quantity[i] += p.made[i]
          value[i] += p.made[i] * p.price[i]
        }
      }
      // Weight prices by gross output (net output can be zero or negative).
      // Normalize once so the opening Earth deflator is exactly 100.
      for (let i = 0; i < price.length; i++)
        if (quantity[i] > 0) price[i] = value[i] / quantity[i]
      const real = net.reduce((sum, n, i) => sum + n * price[i], 0)
      if (real > 0 && nominal > 0)
        for (let i = 0; i < price.length; i++)
          price[i] *= (nominal + serviceDifference) / real
    }
    w.basePrices = price
  }
  w.accountsDay = w.day
  w.bodyAccounts = {}
  const prices = realPrices(w)
  const chain = chainOf(w)
  const live = engine?.world
  const sites: Base[] = []
  // Production and deliveries have finished. Prices and quality remain
  // fixed through this posting, including all trade and research entries.
  const indices = new Map<Base, number>()
  const owners = Object.values(w.factions)
  for (const f of owners) if (!f.mergedInto) f.accounts = blank()
  const period = live ? undefined : openTradePeriod(w, owners)
  for (const b of baseIndex(w).all) {
    const body = (w.bodyAccounts[b.bodyId] ??= blank())
    const a = (b.accounts = blank()),
      p = b.plant
    if (b.status === 'abandoned') continue
    const f = w.factions[b.ownerId].accounts!
    a.residents = b.unmanned ? 0 : b.population
    if (live) sites.push(b)
    else {
      f.residents! += a.residents
      body.residents! += a.residents
    }
    if (!p) continue
    // The commercial ledger has settled. Only now add own-account goods to
    // the product rows used for GDP, chain volumes and household consumption.
    const home = b.meter?.homeFood
    if (home) {
      p.homeFood = home
      p.made[3] += home
      p.used[3] += home
      b.meter!.homeFood = 0
    }
    assignPlots(b)
    closeOccupations(b)
    if ((w.day - START_DAY) % 360 === 0) schoolYear(b)
    if (live) continue
    const plan = ports?.get(b)?.data
    const index = (plan && portIndex(b, plan)) ?? consumerIndex(b)
    indices.set(b, index)
    // Chain volumes, value added and inventory changes share the same
    // catalogue pass. Trade margins still post after all domestic entries.
    postDomestic(w, b, prices, chain, index, period?.rows[b.ownerId], plan)
    const office = b.businessOffice,
      infra = b.infrastructure
    if (office) {
      a.gross += office.sales * annual
      a.intermediate += office.purchases * annual
      a.real +=
        (office.outputVolume - office.inputVolume) * prices.trade * annual
      a.exports += office.exports * annual
      a.imports += office.imports * annual
    }
    if (infra) {
      a.gross += (infra.publicCost + infra.privateCost) * annual
      a.intermediate += infra.privateCost * annual
      a.real += infra.publicUnits * prices.infrastructure * annual
    }
    a.gdp = a.gross - a.intermediate
    addOutput(f, a)
    addOutput(body, a)
  }
  if (live) {
    volumes(live, w, prices, sites, indices)
    live.postReceipts(w, w.bodyAccounts, w.unposted ?? [])
  }
  finishReconciliation(w, prices, indices)
  const origins = live ? undefined : originJournal()
  if (live) postMargins(live, w, prices.trade, indices)
  else bookMargins(w, prices, indices, postReceipt, origins!.post, bilateral,
    posting?.world === w ? posting : undefined, period?.post)
  linkYear(w)
  if (live) collectTradePeriod(w)
  else {
    postCpi(w, indices)
    period?.finish()
  }
  if (origins) origins.finish(w)
  else traceOrigins(w)
  w.unposted = []
}

// The mix of trading bodies changes as ports open. Keep these dynamic
// lookups separate from the production and consumption totals above.
function postReceipt(
  d: Deal, from: Base, to: Base, seller: Accounts, buyer: Accounts,
  origin: Accounts, destination: Accounts, carrier: Accounts | undefined, foreign: boolean,
) {
  const value = d.value * annual
  if (d.haulage) {
    const fee = d.haulage.amount * annual
    carrier!.profit += fee
    to.accounts!.profit += fee
    destination.profit += fee
  }
  const profit = d.profit * annual
  const site = from.accounts!
  site.profit += profit
  seller.profit += profit
  origin.profit += profit
  if (foreign) {
    postOutgoing(site, d.item, value)
    postOutgoing(seller, d.item, value)
    postOutgoing(origin, d.item, value)
    const duty = d.tariff * annual
    postImport(to.accounts!, d.item, value, duty)
    postImport(buyer, d.item, value, duty)
    postImport(destination, d.item, value, duty)
  }
}

export function gdpSnapshot(w: World, key: 'gdp' | 'real' = 'gdp') {
  if (w.accountsDay === undefined) return
  const nation: Record<string, number> = {},
    body: Record<string, number> = {},
    base: Record<string, number> = {}
  for (const [k, v] of Object.entries(w.factions))
    if (v.accounts) nation[k] = v.accounts[key]
  for (const [k, v] of Object.entries(w.bases))
    if (v.accounts) base[k] = v.accounts[key]
  for (const [k, v] of Object.entries(w.bodyAccounts ?? {})) body[k] = v[key]
  return { nation, body, base }
}

// Preserve the counterparties of the closing period even after a transfer.
// Do not create a synthetic zero when loading an older unrecorded period.
export function tradeSnapshot(w: World) {
  if (w.accountsDay == null) return
  const totals: Record<string, [number, number]> = {}
  const add = (id: string, a?: Accounts) => {
    if (a) totals[id] = [a.exports, a.imports]
  }
  for (const id in w.factions)
    if (!w.factions[id].mergedInto) add(id, w.factions[id].accounts)
  for (const id in w.bases) add(id, w.bases[id].accounts)
  for (const id in w.bodyAccounts) add(id, w.bodyAccounts[id])
  return totals
}
