import { namedLedger } from './namedLedger'
import { aggregateDistricts } from './regionalOpening'
import { engine } from '../wasm/engine'
import { distributeDistrict } from './regionalWasm'
import { minimumStock, postSites } from './siteAllocation'
import { factoryFor, factoryLayout } from './factories'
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
  allocation?: Float64Array
  openingStock: number[]
  exposed: number[]
  oxygen: number
  powerRatio: Float64Array
  capacity: Float64Array
  rates: Float64Array
  output: Float64Array[]
  works: number[]
  worksTotal: number
}

export { minimumStock }
const row = () => numericRow(40)

// Membership arrays belong to a world's base index. A new index on load,
// transfer or founding also retires its ledgers. Check eligibility again
// each month since a blockade need not change ownership.
const books = new WeakMap<Base[], District>()

function newDistrict(sites: Base[]): District {
  const market = layOutBase(sites[0])
  if (!inherited) {
    // The district keeps its own inventory and immediately replaces these
    // other fields. Copying them from the first city would be wasted work.
    const replaced = new Set<keyof Base>([
      'plant', 'supplyOrders', 'equipment', 'facilities', 'stock', 'reserves',
      'balance', 'industrialInputs', 'maintenance', 'industry', 'growth',
      'visitors', 'damage', 'maintenancePaid', 'normalEnergy', 'capacity',
      'merchants', 'dividends', 'households', 'insurance', 'businesses',
      'capital', 'labor', 'dockParts', 'enterpriseStock',
    ])
    inherited = (Object.keys(market) as (keyof Base)[]).filter(
      (key) => !replaced.has(key),
    )
  }
  market.supplyOrders = row()
  market.plant = layOutPlant({
    price: row(),
    stock: row(),
    made: row(),
    used: row(),
    inputs: row(),
    target: row(),
    useTrend: row(),
    unitCost: row(),
    productionCost: row(),
    productionFreight: row(),
    embeddedFreight: row(),
    stockFreight: row(),
    freight: row(),
    inquiries: row(),
    netback: row(),
    spoiled: row(),
    halted: Array(40).fill(false),
    consumerBase: sites[0].plant!.consumerBase,
    digging: sites[0].plant!.digging?.slice() ?? Array<number>(15).fill(1),
    plan: row(),
    available: row(),
    forecast: row(),
    salePrice: row(),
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
    capacity: new Float64Array(40),
    rates: new Float64Array(40),
    output: sites.map(() => new Float64Array(40)),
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
  // Both opening paths replace every product cell, including empty lots.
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

// Opening claims and the highest bid retain their original site order.
function openClaims(b: Base, share: number, p: Plant) {
  const q = b.plant!
  if (q.resinDays != null)
    p.resinDays = Math.min(p.resinDays ?? Infinity, q.resinDays)
  p.welfare += q.welfare * share
  p.rations! += q.rations ?? 0
  if (q.warrant && q.warrant.owner === b.ownerId) {
    const grant = (p.warrant ??= { owner: b.ownerId, works: 0, arms: 0 })
    grant.works += q.warrant.works
    grant.arms += q.warrant.arms
  }
  for (const key in q.prospects) {
    const i = Number(key),
      bid = q.prospects[i]
    const offers = (p.prospects ??= {})
    if (!offers[i] || offers[i].price < bid.price) offers[i] = bid
  }
}

// A change of sites retires the district book. Each site's layout object
// changes when facilities are exchanged, reordered or decommissioned.
type Opening = {
  shares: Float64Array
  layouts: ReturnType<typeof factoryLayout>[]
  factories: string[]
}
const openings = new WeakMap<District, Opening>()
function openingBook(d: District) {
  let book = openings.get(d)
  if (!book) {
    book = { shares: new Float64Array(d.sites.length), layouts: [], factories: [] }
    openings.set(d, book)
  }
  let changed = false
  for (let j = 0; j < d.sites.length; j++) {
    const layout = factoryLayout(d.sites[j])
    if (book.layouts[j] !== layout) {
      changed = true
      book.layouts[j] = layout
    }
  }
  if (changed) {
    const names = new Set<string>()
    for (const layout of book.layouts)
      for (const name of layout.names) names.add(name)
    book.factories = [...names]
  }
  // Regional reviews may remove an idle firm from the pooled list.
  d.market.factories = book.factories.slice()
  return book
}

// Accumulate one commodity at a time. Keep the weighted moving average,
// including the transition from vacant stores to the first nonempty lot,
// in site order. No field in the pooled row depends on last month's row.
function openInventory(d: District, shares: Float64Array) {
  const { sites, market, openingStock } = d
  const p = market.plant!, orders = market.supplyOrders!
  for (let i = 0; i < 40; i++) {
    let stock = 0, made = 0, used = 0, inputs = 0, target = 0, trend = 0
    let incoming = 0, spoiled = 0, price = 0, cost = 0, transport = 0
    let freight = 0, inquiries = 0, netback = 0, weight = 0
    let unit = 0, embedded = 0, direct = 0, quality = 1
    for (let j = 0; j < sites.length; j++) {
      const b = sites[j], q = b.plant!, share = shares[j]
      const amount = q.stock[i]
      if (b.supplyOrders) incoming += b.supplyOrders[i] ?? 0
      stock += amount
      made += q.made[i]
      used += q.used[i]
      inputs += q.inputs[i]
      target += q.target[i]
      trend += q.useTrend?.[i] ?? 0
      spoiled += q.spoiled?.[i] ?? 0
      price += q.price[i] * share
      cost += q.productionCost![i] * share
      transport += q.productionFreight![i] * share
      freight += (q.freight?.[i] ?? 0) * share
      const interest = q.inquiries?.[i] ?? 0
      inquiries += interest
      netback += interest * (q.netback?.[i] ?? 0)
      if (amount <= 0 && stock > 0) continue
      if (amount > 0 && stock === amount) weight = 0
      const part = amount > 0 ? amount : share
      weight += part
      const k = part / weight
      unit += (q.unitCost![i] - unit) * k
      embedded += (q.embeddedFreight![i] - embedded) * k
      direct += ((q.stockFreight?.[i] ?? 0) - direct) * k
      if (q.quality || p.quality) {
        p.quality ??= Array(40).fill(1)
        quality += ((q.quality?.[i] ?? 1) - quality) * k
      }
    }
    orders[i] = incoming
    p.stock[i] = stock
    p.made[i] = made
    p.used[i] = used
    p.inputs[i] = inputs
    p.target[i] = target
    p.useTrend![i] = trend
    p.spoiled![i] = spoiled
    p.price[i] = price
    p.productionCost![i] = cost
    p.productionFreight![i] = transport
    p.freight![i] = freight
    p.inquiries![i] = inquiries
    p.netback![i] = inquiries ? netback / inquiries : netback
    p.unitCost![i] = unit
    p.embeddedFreight![i] = embedded
    p.stockFreight![i] = direct
    if (p.quality) p.quality[i] = quality
    d.weight[i] = weight
    openingStock[i] = i < 5 ? market.stock[resources[i]] : stock
  }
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
  let d = region && books.get(region)
  if (
    !d ||
    sites.length !== d.sites.length ||
    sites.some((b, i) => b !== d!.sites[i])
  ) {
    d = newDistrict(sites)
    if (region) books.set(region, d)
  } else {
    const m = d.market
    copyFields(m, first, inherited!)
    resetPlant(m.plant!, first.plant!)
    if (!engine?.world) d.exposed.fill(0)
    d.allocation = undefined
    d.capacity.fill(0)
    d.rates.fill(0)
    for (const share of d.output) share.fill(0)
  }
  const m = d.market
  m.equipment = namedLedger()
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
  const p = m.plant!
  p.glassBoards = sites[0].plant!.glassBoards
  p.resinDays = undefined
  d.worksTotal = 0
  const { exposed } = d
  const { shares } = openingBook(d)
  let oxygen = 0
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j]
    const share = (shares[j] = b.population / population)
    openClaims(b, share, p)
    d.works[j] = materialOrders(b)
    d.worksTotal += d.works[j]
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
    for (const name in b.equipment) m.equipment![name] ??= b.equipment[name]
  }
  openInventory(d, shares)
  d.oxygen = oxygen
  return d
}

// Common denominators are overwritten before each synchronous distribution.
// Never store a site's lot, quantity or fraction in another district's book.
const pools = new Float64Array(40)
const consumed = new Float64Array(40)
const ordinaryShare = new Float64Array(5)
const emergencyShare = new Float64Array(5)

// Standalone TS reference. The market engine performs the same split
// inside closeMarkets, using the recipe table before it leaves Wasm.
function splitLots(d: District) {
  const { sites, market: m, output } = d
  const p = m.plant!
  const count = sites.length
  const { openingStock, exposed: free } = d
  for (let i = 0; i < 5; i++) {
    const draw = Math.max(0, openingStock[i] - p.stock[i])
    ordinaryShare[i] = free[i] ? Math.min(1, draw / free[i]) : 0
    emergencyShare[i] =
      draw > free[i] && openingStock[i] > free[i]
        ? (draw - free[i]) / (openingStock[i] - free[i])
        : 0
  }
  for (let i = 5; i < 40; i++) {
    pools[i] = openingStock[i] + p.made[i]
    const rations = i === preservedFood ? (p.rations ?? 0) : 0
    consumed[i] = Math.max(0, p.used[i] - rations)
  }
  const inputs = p.inputLots!
  for (let j = 0; j < count; j++) {
    const b = sites[j],
      q = b.plant!,
      share = b.population / m.population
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
      const exposed = Math.max(0, b.stock[r] - b.reserves[r] * minimumStock)
      const drawn =
        ordinaryShare[i] * exposed + emergencyShare[i] * (b.stock[r] - exposed)
      q.stock[i] = b.stock[r] = Math.max(0, b.stock[r] - drawn)
      q.used[i] += drawn
    }
    q.inputs.fill(0, 5)
    // A recipe posts its ingredients consecutively. Compute the local
    // output fraction once per run and skip all lots with no local output.
    const fractions = output[j]
    let last = -1, part = 0
    for (let k = 0; k < inputs.length; k += 3) {
      const out = inputs[k]
      if (out !== last) {
        last = out
        part = out >= 5 && d.capacity[out] ? fractions[out] : share
      }
      if (!part) continue
      const item = inputs[k + 1]
      if (out === 1 && item < 5) continue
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
    const plan = (q.plan ??= row()),
      capacity = (q.available ??= row()),
      trend = (q.useTrend ??= row()),
      forecast = (q.forecast ??= row()),
      spoiled = (q.spoiled ??= row()),
      unpaid = (q.unpaid ??= row())
    for (let i = 0; i < 40; i++) {
      trend[i] = p.useTrend![i] * share
      forecast[i] = p.forecast![i] * share
      unpaid[i] = (p.unpaid?.[i] ?? 0) * share
      if (i < 5) continue
      const fraction = fractions[i]
      const n = p.made[i] * fraction
      const pool = pools[i]
      const lot = pool > 0 ? (q.stock[i] + n) / pool : share
      // Leave physical lots with their holders. A builder or shipyard must
      // have its materials locally before it can start construction.
      q.stock[i] = p.stock[i] * lot
      q.made[i] = n
      q.used[i] =
        consumed[i] * lot +
        (i === preservedFood ? (q.rations ?? 0) : 0)
      spoiled[i] = (p.spoiled?.[i] ?? 0) * lot
      q.target[i] = p.target[i] * share
      plan[i] = p.plan![i] * fraction
      capacity[i] = p.available![i] * fraction
    }
  }
}

// Leave the financial postings until this region's equipment, robot loans
// and dock losses have been settled. The two paths share this final step.
export function distributeProduction(d: District) {
  if (engine?.world) return distributeDistrict(engine.world, d, minimumStock)
  const allocation = d.allocation
  if (allocation) {
    d.allocation = undefined
    postSites(d, allocation)
  } else splitLots(d)

  const { market: m, sites, output, oxygen } = d
  const p = m.plant!
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j], q = b.plant!, share = b.population / m.population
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
    const sale = (q.salePrice ??= row()),
      direct = (q.stockFreight ??= row()),
      freight = (q.freight ??= row())
    if (p.quality) q.quality ??= Array(40).fill(1)
    if (p.outputGrade) q.outputGrade ??= Array(40).fill(1)
    const fractions = output[j]
    for (let i = 5; i < 40; i++) {
      q.price[i] = p.price[i]
      q.halted![i] = p.halted![i] || !fractions[i]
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
