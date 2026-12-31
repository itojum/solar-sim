import { bindProduction, productionTable } from './productionTable'
import { regionalBooks } from './regionalBooks'
import { aggregateDistricts } from './regionalOpening'
import { engine } from '../wasm/engine'
import { distributeDistrict } from './regionalWasm'
import { factoryFor } from './factories'
import { powerRatio } from './operatorMode'
import { clearRow, numericRow } from './numericRows'
import { empty, resources } from './core'
import { baseIndex, regionKey } from './baseIndex'
import type { Plant } from './accounts'
import { installed } from './industry'
import { layOutBase, layOutPlant } from './shapes'
import { materialOrders } from './facilities'
import { rations as preservedFood } from './materialId'
import type { Base, World } from './types'

// The ledger is derived from the cities. Retain the working book, never
// another source of inventory or cash in the saved world.
export type District = {
  sites: Base[]
  market: Base
  weight: Float64Array
  installed: Float64Array
  largest: Float64Array
  repairs: number[]
  homes: number[]
  materialLots?: Float64Array
  openingStock: number[]
  exposed: number[]
  oxygen: number
  powerRatio: Float64Array
  capacity: Float64Array
  rates: Float64Array
  production?: ReturnType<typeof productionTable>
  output: Float64Array[]
  works: number[]
  worksTotal: number
}

export const minimumStock = 0.45
const row = () => numericRow(40)

// Membership arrays belong to a world's base index. A new index on load,
// transfer or founding also retires its ledgers. Check eligibility again
// each month since a blockade need not change ownership.
const books = new WeakMap<Base[], District>()

// Owned by the district or reset unconditionally below. Copying these
// from the first city would only replace them again in the same opening.
const districtFields = new Set<keyof Base>([
  'plant', 'supplyOrders', 'equipment', 'facilities', 'stock', 'reserves',
  'balance', 'industrialInputs', 'maintenance', 'industry', 'growth',
  'visitors', 'damage', 'maintenancePaid', 'normalEnergy', 'capacity',
  'merchants', 'dividends', 'households', 'insurance', 'businesses',
  'capital', 'labor', 'dockParts', 'enterpriseStock',
])

function newDistrict(sites: Base[], soa: boolean): District {
  const production = soa ? productionTable(sites.length) : undefined
  const total = production?.rows[sites.length]
  const market = layOutBase(sites[0])
  inherited ??= (Object.keys(market) as (keyof Base)[]).filter(
    (k) => !districtFields.has(k),
  )
  market.supplyOrders = row()
  market.plant = layOutPlant({
    price: total?.price ?? row(),
    stock: total?.stock ?? row(),
    made: total?.made ?? row(),
    used: total?.used ?? row(),
    inputs: total?.inputs ?? row(),
    target: total?.target ?? row(),
    useTrend: total?.useTrend ?? row(),
    unitCost: total?.unitCost ?? row(),
    productionCost: total?.productionCost ?? row(),
    productionFreight: total?.productionFreight ?? row(),
    embeddedFreight: total?.embeddedFreight ?? row(),
    stockFreight: total?.stockFreight ?? row(),
    freight: total?.freight ?? row(),
    inquiries: total?.inquiries ?? row(),
    netback: total?.netback ?? row(),
    spoiled: total?.spoiled ?? row(),
    halted: Array(40).fill(false),
    consumerBase: sites[0].plant!.consumerBase,
    digging: sites[0].plant!.digging?.slice() ?? Array<number>(15).fill(1),
    plan: total?.plan ?? row(),
    available: total?.available ?? row(),
    forecast: total?.forecast ?? row(),
    salePrice: total?.salePrice ?? row(),
    unpaid: Array(5).fill(0),
    inputLots: [],
    welfare: 0,
    rations: 0,
  })
  return {
    sites: sites.slice(),
    market,
    openingStock: row(),
    exposed: [0, 0, 0, 0, 0],
    oxygen: 0,
    weight: new Float64Array(40),
    installed: new Float64Array(40),
    largest: new Float64Array(40),
    powerRatio: new Float64Array(40),
    production,
    capacity: production?.capacity ?? new Float64Array(40),
    rates: new Float64Array(40),
    output: production?.output ?? sites.map(() => new Float64Array(40)),
    works: Array(sites.length).fill(0),
    repairs: Array(sites.length).fill(0),
    homes: Array(sites.length).fill(0),
    worksTotal: 0,
  }
}

// Use the same record shapes for the market and for a city. Refresh even
// absent optional properties (e.g. a dock removed since the last closing).
function copyFields<T>(target: T, source: T, keys: readonly (keyof T)[]) {
  for (const key of keys) target[key] = source[key]
}
let inherited: (keyof Base)[] | undefined

// Opening quantities and quotes always come from today's individual lots.
// Monthly arrays belong exclusively to this ledger. In particular never
// clear a city's digging, prospects, warrant or quality arrays in place.
function resetPlant(p: Plant, first: Plant) {
  // The Wasm opening ledger overwrites every cell in these columns.
  if (!engine?.world) {
    clearRow(p.stock)
    clearRow(p.price)
    clearRow(p.made)
    clearRow(p.used)
    clearRow(p.inputs)
    clearRow(p.target)
    clearRow(p.useTrend!)
    clearRow(p.unitCost!)
    clearRow(p.productionCost!)
    clearRow(p.productionFreight!)
    clearRow(p.embeddedFreight!)
    clearRow(p.stockFreight!)
    clearRow(p.freight!)
    clearRow(p.inquiries!)
    clearRow(p.netback!)
    clearRow(p.spoiled!)
  }
  p.halted!.fill(false)
  p.welfare = p.rations = 0
  p.consumerBase = first.consumerBase
  for (let i = 0; i < 15; i++) p.digging![i] = first.digging?.[i] ?? 1
  p.warrant = p.prospects = undefined
  p.quality = p.outputGrade = p.inputGrade = undefined
  p.household = p.essentialPaid = p.robotBid = undefined
  p.nutrientBill = p.privateOrders = p.publicOrders = p.buildGrant = undefined
  p.ownSales = p.afloat = p.origins = p.openingStock = undefined
  p.periodGross = p.periodInputs = undefined
  if (p.inputLots) p.inputLots.length = 0
  if (p.plan) clearRow(p.plan)
  if (p.available) clearRow(p.available)
  if (p.unpaid) clearRow(p.unpaid)
  if (p.forecast) clearRow(p.forecast)
  if (p.salePrice) clearRow(p.salePrice)
}

// An omitted optional series contributes zero. Resolve it once per site;
// absent series must stay absent on the plant for the next opening.
const noGoods = new Float64Array(40)
function opening(
  sites: Base[],
  population: number,
  p: Plant,
  weight: Float64Array,
  production: District['production'],
) {
  p.glassBoards = sites[0].plant!.glassBoards
  p.resinDays = undefined
  const total = production?.rows[sites.length] ?? p
  const { made, used, inputs, target, stock, price } = total
  const trend = total.useTrend!, spoilage = total.spoiled!, freight = total.freight!
  const cost = total.productionCost!, shipping = total.productionFreight!
  const inquiries = total.inquiries!, netback = total.netback!
  const unit = total.unitCost!, embedded = total.embeddedFreight!, direct = total.stockFreight!
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j],
      q = b.plant!,
      share = b.population / population
    const local = production?.rows[j]
    if (local) bindProduction(q, local)
    const book = local ?? q
    const spoiled = q.spoiled ?? noGoods, bids = q.inquiries ?? noGoods
    const proceeds = q.netback ?? noGoods, useTrend = q.useTrend ?? noGoods
    const transport = q.freight ?? noGoods, stockFreight = q.stockFreight ?? noGoods
    if (q.resinDays != null)
      p.resinDays = Math.min(p.resinDays ?? Infinity, q.resinDays)
    p.welfare += q.welfare * share
    p.rations! += q.rations ?? 0
    if (q.warrant && q.warrant.owner === b.ownerId) {
      const grant = (p.warrant ??= { owner: b.ownerId, works: 0, arms: 0 })
      grant.works += q.warrant.works
      grant.arms += q.warrant.arms
    }
    // Walk the bound site columns in product order just once. Totals follow
    // site order for each product, including fractional trade flows.
    const quality = q.quality
    for (let i = 0; i < 40; i++) {
      const amount = book.stock[i]
      stock[i] += amount
      made[i] += book.made[i]
      used[i] += book.used[i]
      inputs[i] += book.inputs[i]
      target[i] += book.target[i]
      trend[i] += useTrend[i] ?? 0
      spoilage[i] += spoiled[i] ?? 0
      price[i] += book.price[i] * share
      cost[i] += book.productionCost![i] * share
      shipping[i] += book.productionFreight![i] * share
      freight[i] += (transport[i] ?? 0) * share
      const interest = bids[i] ?? 0
      inquiries[i] += interest
      netback[i] += interest * (proceeds[i] ?? 0)
      // Only fall back to population weights when no lot exists.
      const part = amount > 0 ? amount : share
      if (amount <= 0 && stock[i] > 0) continue
      if (amount > 0 && stock[i] === amount) weight[i] = 0
      weight[i] += part
      const k = part / weight[i]
      unit[i] += (book.unitCost![i] - unit[i]) * k
      embedded[i] += (book.embeddedFreight![i] - embedded[i]) * k
      direct[i] += ((stockFreight[i] ?? 0) - direct[i]) * k
      if (quality || p.quality) {
        const average = (p.quality ??= production?.rows[sites.length].quality.fill(1) ?? Array(40).fill(1))
        average[i] += ((quality?.[i] ?? 1) - average[i]) * k
      }
    }
    for (const key in q.prospects) {
      const i = Number(key),
        bid = q.prospects[i]
      const offers = (p.prospects ??= {})
      if (!offers[i] || offers[i].price < bid.price) offers[i] = bid
    }
  }
  for (let i = 0; i < 40; i++)
    if (inquiries[i]) netback[i] /= inquiries[i]
}

export function regionalLabor(m: Base, sites: Base[]) {
  const first = sites.find((b) => b.labor)?.labor
  if (!first) return
  const l = (m.labor = {
    ...first,
    force: 0,
    employed: 0,
    unemployed: 0,
    payroll: 0,
    incomeTax: 0,
    reference: 0,
  })
  for (const b of sites) {
    const t = b.labor
    if (!t) continue
    l.force += t.force
    l.employed += t.employed
    l.unemployed += t.unemployed
    l.payroll += t.payroll
    l.incomeTax += t.incomeTax
    l.reference += (t.reference * b.population) / m.population
  }
  l.unemployment = l.force ? l.unemployed / l.force : 0
}

function districtBook(sites: Base[], world?: World): District {
  const first = sites[0]
  const region =
    world &&
    baseIndex(world).byRegion.get(regionKey(first.ownerId, first.bodyId))
  const soa = !!regionalBooks && !engine?.world
  let d = region && books.get(region)
  if (
    !d ||
    !!d.production !== soa ||
    sites.length !== d.sites.length ||
    sites.some((b, i) => b !== d!.sites[i])
  ) {
    d = newDistrict(sites, soa)
    if (region) books.set(region, d)
  } else {
    const m = d.market
    copyFields(m, first, inherited!)
    resetPlant(m.plant!, first.plant!)
    if (!engine?.world) {
      clearRow(m.supplyOrders!)
      d.weight.fill(0)
      d.exposed.fill(0)
    }
    d.rates.fill(0)
    if (d.production) d.production.columns.capacity.fill(0)
    else {
      d.capacity.fill(0)
      for (const share of d.output) share.fill(0)
    }
  }
  const m = d.market
  m.equipment = {}
  m.facilities = []
  for (const x of first.facilities)
    m.facilities.push({ type: x.type, level: 0 })
  m.stock = empty()
  m.reserves = empty()
  m.balance = empty()
  m.industrialInputs = empty()
  m.maintenance = empty()
  m.industry = m.growth = m.visitors = m.damage = m.maintenancePaid = 0
  m.normalEnergy = m.capacity = m.merchants = m.dividends = 0
  m.households = m.insurance = m.businesses = m.capital = m.labor = undefined
  m.dockParts = m.enterpriseStock = undefined
  if (first.cycles)
    m.cycles = { ...first.cycles, oxygenReserve: 0, oxygenUsed: 0 }
  if (first.grid) m.grid = { ...first.grid }
  return d
}

// Open all connected markets before obtaining any production views. The
// opening book only reads the individual cities, before regional funding.
export function openDistricts(areas: Base[][], world: World) {
  const districts = new Map<Base[], District>()
  if (engine?.world) {
    for (const sites of areas)
      if (sites.length > 1) districts.set(sites, districtBook(sites, world))
    aggregateDistricts(engine.world, [...districts.values()], minimumStock)
  }
  return districts
}

export function openDistrict(sites: Base[], world?: World): District {
  const d = districtBook(sites, world)
  if (engine?.world) {
    aggregateDistricts(engine.world, [d], minimumStock)
    return d
  }
  const m = d.market
  const population = sites.reduce((n, b) => n + b.population, 0)
  m.population = population
  opening(sites, population, m.plant!, d.weight, d.production)
  // Save the holders' opening balances before manufacture draws any
  // material. The five basic stores are kept directly on the city.
  const { openingStock, exposed } = d
  for (let i = 5; i < 40; i++) openingStock[i] = m.plant!.stock[i]
  let oxygen = 0
  const names = new Set<string>()
  d.worksTotal = 0
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j]
    d.works[j] = materialOrders(b)
    d.worksTotal += d.works[j]
    const share = b.population / population
    m.industry! += installed(b)
    m.capacity += b.capacity
    m.growth += b.growth
    m.visitors! += b.visitors ?? 0
    m.damage += b.damage * share
    m.maintenancePaid! += (b.maintenancePaid ?? 1) * share
    m.normalEnergy += b.normalEnergy
    m.merchants! += b.merchants ?? 0
    oxygen += b.cycles?.oxygenReserve ?? 0
    if (m.cycles && b.cycles) {
      m.cycles.oxygenUsed += b.cycles.oxygenUsed
      m.cycles.oxygenReserve += b.cycles.oxygenReserve
    }
    for (let i = 0; i < resources.length; i++) {
      const r = resources[i]
      m.stock[r] += b.stock[r]
      exposed[i] += Math.max(0, b.stock[r] - b.reserves[r] * minimumStock)
      m.reserves[r] += b.reserves[r]
      m.balance[r] += b.balance[r]
      m.maintenance![r] += b.maintenance?.[r] ?? 0
      m.industrialInputs![r] += b.industrialInputs?.[r] ?? 0
    }
    for (let i = 0; i < b.facilities.length; i++) {
      const x = b.facilities[i]
      if (!x) continue
      if (!m.facilities[i]) m.facilities[i] = { type: x.type, level: 0 }
      m.facilities[i].level += x.level
    }
    for (const name of b.factories ?? []) names.add(name)
    for (const name in b.equipment) m.equipment![name] ??= b.equipment[name]
    if (b.supplyOrders)
      for (let i = 0; i < 40; i++) m.supplyOrders![i] += b.supplyOrders[i] ?? 0
  }
  for (let i = 0; i < 5; i++) openingStock[i] = m.stock[resources[i]]
  m.factories = [...names]
  d.oxygen = oxygen
  return d
}

// Attribute output and charges to the workshops that ran, withdrawals to
// the holders of the lots. Moving an interest never creates another sale.
export function distributeProduction(d: District) {
  if (engine?.world) return distributeDistrict(engine.world, d, minimumStock)
  const { sites, market: m, output } = d
  const p = m.plant!
  const count = sites.length
  const { openingStock, exposed: free, oxygen } = d
  const inputs = p.inputLots!
  for (let j = 0; j < count; j++) {
    const b = sites[j],
      q = b.plant!,
      share = b.population / m.population,
      fractions = output[j]
    const pilot = p.pilotOrder
    q.pilotOrder = pilot
      ? {
          product: pilot.product,
          margin: pilot.margin * share,
          inputs: pilot.inputs.map(([i, n]) => [i, n * share]),
          since:
            q.pilotOrder?.product === pilot.product
              ? q.pilotOrder.since
              : undefined,
        }
      : undefined
    const lots = (q.inputLots ??= [])
    // Overwrite last month's triples before trimming. Clearing to length
    // zero would discard storage and regrow the array on each delivery.
    let countLots = 0
    // Daily meters already belong to a real site and stay there.
    for (let i = 0; i < 5; i++) {
      if (q.inputs[i] > 0) {
        lots[countLots++] = 1
        lots[countLots++] = i
        lots[countLots++] = q.inputs[i]
      }
      const r = resources[i]
      // Spend the unprotected lots first. Only emergency life support can
      // take any of the protected remainder.
      const draw = Math.max(0, openingStock[i] - p.stock[i])
      const exposed = Math.max(0, b.stock[r] - b.reserves[r] * minimumStock)
      const ordinary = free[i] ? Math.min(1, draw / free[i]) * exposed : 0
      const emergency =
        draw > free[i] && openingStock[i] > free[i]
          ? ((draw - free[i]) / (openingStock[i] - free[i])) *
            (b.stock[r] - exposed)
          : 0
      const drawn = ordinary + emergency
      q.stock[i] = b.stock[r] = Math.max(0, b.stock[r] - drawn)
      q.used[i] += drawn
    }
    q.inputs.fill(0, 5)
    for (let k = 0; k < inputs.length; k += 3) {
      const out = inputs[k],
        item = inputs[k + 1]
      if (out === 1 && item < 5) continue
      const part = out >= 5 && d.capacity[out] ? fractions[out] : share
      if (part === 0) continue
      const ratio = item === 2 && out >= 15 && d.powerRatio[out]
        ? powerRatio(b.plots?.[factoryFor(out)!]) / d.powerRatio[out] : 1
      const volume = inputs[k + 2] * part * ratio
      if (volume > 0) {
        lots[countLots++] = out
        lots[countLots++] = item
        lots[countLots++] = volume
        q.inputs[item] += volume
      }
    }
    lots.length = countLots
    const local = d.production?.rows[j]
    const plan = (q.plan ??= local?.plan ?? row()),
      capacity = (q.available ??= local?.available ?? row()),
      trend = (q.useTrend ??= local?.useTrend ?? row()),
      forecast = (q.forecast ??= local?.forecast ?? row()),
      spoiled = (q.spoiled ??= local?.spoiled ?? row()),
      sale = (q.salePrice ??= local?.salePrice ?? row()),
      unpaid = (q.unpaid ??= row()),
      direct = (q.stockFreight ??= local?.stockFreight ?? row()),
      freight = (q.freight ??= local?.freight ?? row())
    if (p.quality) q.quality ??= local?.quality.fill(1) ?? Array(40).fill(1)
    if (p.outputGrade) q.outputGrade ??= local?.outputGrade.fill(1) ?? Array(40).fill(1)
    for (let i = 0; i < 40; i++) {
      if (i >= 5) q.price[i] = p.price[i]
      trend[i] = p.useTrend![i] * share
      forecast[i] = p.forecast![i] * share
      unpaid[i] = (p.unpaid?.[i] ?? 0) * share
      if (i < 5) continue
      const fraction = fractions[i]
      const n = p.made[i] * fraction
      const pool = openingStock[i] + p.made[i]
      const lot = pool > 0 ? (q.stock[i] + n) / pool : share
      // Leave physical lots with their holders. A builder or shipyard must
      // have its materials locally before it can start construction.
      q.stock[i] = p.stock[i] * lot
      q.made[i] = n
      const rations = i === preservedFood ? (p.rations ?? 0) : 0
      q.used[i] =
        Math.max(0, p.used[i] - rations) * lot +
        (i === preservedFood ? (q.rations ?? 0) : 0)
      spoiled[i] = (p.spoiled?.[i] ?? 0) * lot
      q.target[i] = p.target[i] * share
      plan[i] = p.plan![i] * fraction
      capacity[i] = p.available![i] * fraction
      q.halted![i] = p.halted![i] || !fraction
      sale[i] = p.salePrice![i]
      q.unitCost![i] = p.unitCost![i]
      q.productionCost![i] = p.productionCost![i]
      q.productionFreight![i] = p.productionFreight![i]
      q.embeddedFreight![i] = p.embeddedFreight![i]
      direct[i] = p.stockFreight![i]
      freight[i] = p.freight![i]
      if (p.quality) q.quality![i] = p.quality[i]
      if (p.outputGrade) q.outputGrade![i] = p.outputGrade[i]
    }
    q.welfare = p.welfare
    q.robotBid = p.robotBid
    q.household = (p.household ?? 0) * share
    q.essentialPaid = (p.essentialPaid ?? 0) * share
    q.nutrientBill = (p.nutrientBill ?? 0) * share
    q.privateOrders = (p.privateOrders ?? 0) * share
    q.publicOrders = 0
    q.buildGrant = 0
    if (q.warrant && p.warrant && q.warrant.owner === p.warrant.owner) {
      const a = q.warrant,
        all = p.warrant
      a.delivered = all.arms ? ((all.delivered ?? 0) * a.arms) / all.arms : 0
      a.civil = all.works ? ((all.civil ?? 0) * a.works) / all.works : 0
      q.publicOrders = a.delivered + a.civil
      q.buildGrant = Math.min(
        a.works - a.civil,
        d.worksTotal ? ((p.buildGrant ?? 0) * d.works[j]) / d.worksTotal : 0,
      )
    }
    if (m.cycles && b.cycles) {
      b.cycles.oxygenReserve = oxygen
        ? (m.cycles.oxygenReserve * b.cycles.oxygenReserve) / oxygen
        : 0
      b.cycles.oxygenUsed = m.cycles.oxygenUsed * share
      b.cycles.oxygenReturned = m.cycles.oxygenReturned * share
      b.cycles.oxygenCoverage = m.cycles.oxygenCoverage
      b.cycles.fertilizer = m.cycles.fertilizer
    }
    b.buildMethod = m.buildMethod
    q.glassBoards=p.glassBoards
  }
}
