import type { Region } from '../wasm/engine'
import { numericRow } from './numericRows'
import { throughputAt, type ToolLevel } from './workstations'
import { efficiencyGrade } from '../data/efficiency'
import { plantLines } from './pitLines'
import { diggingAt } from './ore'
import { localTech } from './localTech'
import type { ProductionLine } from './products'
import { facilityName, factoryItems } from './factories'
import { installed } from './industry'
import data from '../data/economy.json'
import type { Plant } from './accounts'
import { clamp, resources, bodies } from './core'
import { normal, products, processRecipe } from './products'
import { recordFreight, diluteFreight } from './landed'
import type { Base, Business, Faction } from './types'

// Prices and inventory cost are independent. Quote changes never revalue
// existing lots. Old saves have current prices and, sometimes, direct freight.
export function initializeCosts(p: Plant) {
  const n = products.length
  if (
    p.unitCost &&
    p.embeddedFreight &&
    p.productionCost &&
    p.productionFreight &&
    p.halted
  )
    return
  // Keep cost rows in the same dense numeric layout as the other
  // ledgers. Optimized Array.map can produce holey rows on later worlds.
  if (!p.unitCost) {
    const cost = (p.unitCost = numericRow(n))
    for (let i = 0; i < n; i++) {
      const price = p.price[i]
      cost[i] = Number.isFinite(price) && price > 0 ? price : products[i].price
    }
  }
  if (!p.embeddedFreight) {
    const freight = (p.embeddedFreight = numericRow(n))
    for (let i = 0; i < n; i++)
      freight[i] = Math.min(p.unitCost[i], p.stockFreight?.[i] ?? 0)
  }
  // Store an explicit zero direct leg for domestic goods with upstream freight.
  p.stockFreight ??= numericRow(n)
  if (!p.productionCost) {
    const cost = (p.productionCost = numericRow(n))
    for (let i = 0; i < n; i++) cost[i] = products[i].price
  }
  p.productionFreight ??= numericRow(n)
  p.halted ??= Array(n).fill(false)
}

// Called after physical acceptance. Both direct and upstream transport are
// components of the buyer's total invoice, never additional debits.
export function receiveCost(
  b: Base,
  i: number,
  received: number,
  totalCr: number,
  freightCr: number,
  upstreamFreightCr = 0,
  delivered = true,
) {
  const p = b.plant
  if (
    !p ||
    !products[i] ||
    !(received > 0) ||
    !Number.isFinite(received) ||
    !Number.isFinite(totalCr) ||
    totalCr < 0
  )
    return
  const inventory = i < 5 ? b.stock[resources[i]] : p.stock[i]
  const previous = Math.max(0, inventory - received)
  const volume = previous + received
  const cost = totalCr / received
  if (!Number.isFinite(cost)) return
  initializeCosts(p)
  const direct = Number.isFinite(freightCr) ? clamp(freightCr, totalCr) : 0
  const upstream = Number.isFinite(upstreamFreightCr)
    ? clamp(upstreamFreightCr, totalCr - direct)
    : 0
  const share = received / volume
  if (i < 5 && (delivered || p.deliveries?.[i])) {
    const rows = (p.deliveries ??= Array(5).fill(null))
    const row = (rows[i] ??= { share: 0, net: 0 })
    row.share = row.share * (1 - share) + (delivered ? share : 0)
    row.net =
      row.net * (1 - share) + (delivered ? (totalCr - direct) / volume : 0)
  }
  p.unitCost![i] = p.unitCost![i] * (1 - share) + cost * share
  p.embeddedFreight![i] =
    p.embeddedFreight![i] * (1 - share) + (direct + upstream) / volume
  recordFreight(b, i, received, direct)
}

// Direct freight is diluted by domestic output. The ingredients' freight,
// already in production cost, travels on through the transformed goods.
export function mixProduction(
  p: Plant,
  i: number,
  stock: number,
  made: number,
) {
  if (!(made > 0)) return
  const imported = p.deliveries?.[i]
  if (imported || p.stockFreight?.[i])
    diluteFreight(p.stockFreight, i, stock, made, imported)
  if (
    !p.unitCost ||
    !p.productionCost ||
    !p.embeddedFreight ||
    !p.productionFreight
  )
    return
  const weight = made / (stock + made)
  p.unitCost[i] += (p.productionCost[i] - p.unitCost[i]) * weight
  p.embeddedFreight[i] +=
    (p.productionFreight[i] - p.embeddedFreight[i]) * weight
}

// Allocate a common workshop's wages by the catalogue value of a normal
// month of work. A constant reference basket avoids a feedback loop between
// the wages in a quote and the scarcity premium in the posted selling price.
// No top-level read of products: the recipes are initialized by products.ts.
const payrollBases: Record<string, number> = {}
export function payrollBase(name: string) {
  let value = payrollBases[name]
  if (value !== undefined) return value
  value = 0
  for (const i of factoryItems(name)) {
    const quantity =
      i < 5 ? 30 * data.resources[resources[i]].demand : normal[i]
    value += quantity * products[i].price
  }
  payrollBases[name] = value
  return value
}

function payrollRate(
  b: Base,
  name: string,
  shop: Business | undefined,
  tools?: ToolLevel | null,
) {
  if (shop?.payroll === undefined) return
  if (!shop.payroll) return 0
  const basis =
    payrollBase(name) *
    throughputAt(b, name, tools) *
    installed(b) *
    plantLines(b, shop) *
    Math.max(0.1, shop.rate)
  return basis > 0 ? shop.payroll / basis : 0
}

// Production cost already contains allocated labor. Settle only the difference
// so all goods combined carry exactly the gross payroll, even in an idle month.
// Labor at upstream suppliers is part of purchased inputs and remains untouched.
export function payrollVariance(
  b: Base,
  name: string,
  shop = b.businesses?.[name],
  items?: readonly number[],
  tools?: ToolLevel | null,
) {
  if (!shop?.payroll) return 0
  const rate = payrollRate(b, name, shop, tools) ?? 0
  let charged = 0
  if (rate && b.plant)
    for (const i of items ?? factoryItems(name))
      charged +=
        rate *
        products[i].price *
        b.plant.made[i] *
        (i < 15 ? diggingAt(b, i) : 1)
  return shop.payroll - charged
}

export const refining: [number, number][] = [
  [0, 0.012],
  [2, 0.05],
  [4, 0.008],
]
// Existing plants pay for maintenance in actual goods. Allocation here is
// analytical only. It must not remove the goods from inventory a second time.
export function costBreakdown(
  b: Base,
  f: Faction,
  i: number,
  line?: ProductionLine,
) {
  return calculateCost(b, f, i, line)!
}

// A prospective factory needs the unclamped total at local purchase
// prices. The embedded freight breakdown cannot change that total.
// Quote into the survey's own offer without touching the actual ledger.
export function quoteProductionCost(
  b: Base,
  f: Faction,
  i: number,
  line: ProductionLine,
  offer: { cost: number },
) {
  calculateCost(b, f, i, line, undefined, offer)
}

type InputCosts = { materials: number; energy: number; freight: number }

// A closing stores only the total and freight. Avoid constructing the
// detailed report for every active line and every price review.
function calculateCost(
  b: Base,
  f: Faction,
  i: number,
  line?: ProductionLine,
  post?: Plant,
  offer?: { cost: number },
  inputs?: InputCosts,
) {
  const p = b.plant
  const item = products[i]
  const digging = i < 15 ? diggingAt(b, i) : 1
  let materials = 0, energy = 0, freight = 0
  if (inputs) {
    materials = inputs.materials
    energy = inputs.energy
    freight = inputs.freight
  } else {
    const recipe = i === 1 ? refining : (line?.recipe ?? processRecipe(b, i))
    const work = i === 1 ? digging : 1
    for (let k = 0; k < recipe.length; k++) {
      const r = recipe[k][0],
        qty = recipe[k][1] * work
      // A buyer pays the posted price, whatever the lot once cost its owner.
      const unit = p?.price[r] ?? products[r].price
      if (r === 2) energy += unit * qty
      else materials += unit * qty
      if (!offer) freight += (p?.embeddedFreight?.[r] ?? p?.stockFreight?.[r] ?? 0) * qty
    }
  }
  if (i === 2 && b.grid) {
    const g = b.grid
    const usable = g.solar + g.firm
    if (usable > 0) {
      const rods = g.feed > 0 ? 0 : g.reactor * 0.000018
      materials +=
        (g.fuel * (p?.unitCost?.[4] ?? 2.2) +
          g.feed * (p?.unitCost?.[0] ?? 1) +
          rods * (p?.unitCost?.[39] ?? 65)) /
        usable
      freight +=
        (g.fuel * (p?.embeddedFreight?.[4] ?? 0) +
          g.feed * (p?.embeddedFreight?.[0] ?? 0) +
          rods * (p?.embeddedFreight?.[39] ?? 0)) /
        usable
    }
  }
  // Farm nutrients, pumps and the electrolysis train use delivered input
  // costs. Charge their upstream freight once, just like ordinary recipes.
  const c = b.cycles
  if (c && (i === 0 || i === 3 || i === 4)) {
    const water = i === 0 ? 0 : i === 3 ? c.farmWater + 0.015 * (c.recoveredNutrients ?? 0) : c.fuelWater
    const power = i === 0 ? c.waterPower : i === 3 ? c.farmPower + 0.04 * (c.recoveredNutrients ?? 0) : c.fuelPower
    const nutrient =
      i === 3 ? (c.fertilizer * 0.065) / (30 * data.resources.food.output) : 0
    materials +=
      water * (p?.unitCost?.[0] ?? 1) + nutrient * (p?.unitCost?.[20] ?? 4)
    energy += power * (p?.unitCost?.[2] ?? 0.55)
    freight +=
      water * (p?.embeddedFreight?.[0] ?? 0) +
      power * (p?.embeddedFreight?.[2] ?? 0) +
      nutrient * (p?.embeddedFreight?.[20] ?? 0)
  }
  const level = b.facilities[i < 5 ? i : 1]?.level ?? 1
  const machinery = 1 + 0.055 * (level - 1)
  const name = facilityName(b, i)
  const gear = line ? line.gear : b.equipment?.[name ?? '']
  const automation = gear?.levels.automation ?? localTech(b, f).automation ?? 1
  const grade = efficiencyGrade(automation)
  const resource = i < 5 ? clamp(bodies[b.bodyId]?.yield[i] ?? 1, 2, 0.3) : 1
  // Each unit from poorer ground occupies the same crew and machines for longer.
  const factor =
    (item.price * (i < 5 ? 1.35 : 1) * digging) /
    (machinery * Math.sqrt(resource))
  const rate = name
    ? payrollRate(b, name, line ? line.shop : b.businesses?.[name], gear?.tools ?? null)
    : undefined
  const labor =
    rate === undefined
      ? (factor * (b.unmanned ? 0.012 : 0.069)) /
        (1 + 0.18 * (grade - 1))
      : rate * item.price * digging
  const maintenance =
    factor * 0.031 * (1 + 2 * b.damage + (1 - (b.maintenancePaid ?? 1)))
  const depreciation =
    factor * 0.034 * (1 + 0.05 * (grade - 1))
  const cluster = name && i >= 15 ? (gear?.cluster ?? 0) : 0
  const processing =
    factor * (item.hazard ? 0.041 : 0.027) * (1 - 0.35 * cluster)
  // Lost machine time and rejected batches burden each usable unit. Physical
  // recipes already include their material yield; do not charge it twice.
  const lossRate = clamp(
    (0.025 + 0.16 * b.damage + 0.5 * item.spoilage) / machinery,
    0.4,
  )
  const direct =
    materials + energy + labor + maintenance + depreciation + processing
  // Paid hours already include time lost to rejects and breakdowns.
  const exposed = rate === undefined ? direct : direct - labor
  const loss = (exposed * lossRate) / (1 - lossRate)
  if (offer) {
    offer.cost = direct + loss
    return
  }
  if (post) {
    const total = clamp(direct + loss, item.price * 1e6, 0.001)
    post.productionCost![i] = total
    post.productionFreight![i] = clamp(freight, total)
    return
  }
  return {
    materials,
    energy,
    labor,
    maintenance,
    depreciation,
    processing,
    loss,
    total: direct + loss,
    freight,
  }
}

export function updateProductionCost(
  b: Base,
  f: Faction,
  i: number,
  line?: ProductionLine,
  inputs?: InputCosts,
) {
  const p = b.plant!
  calculateCost(b, f, i, line, p, undefined, inputs)
  return p.productionCost![i]
}

// Batch only the parts fixed by the posted prices and this month's payroll.
// Do not read freight until earlier lines have mixed their actual output.
export function prepareCosts(
  c: Region['costs'],
  b: Base,
  f: Faction,
  lines: ProductionLine[],
  running: number[],
  priceRecipe: boolean,
) {
  const p = b.plant!
  c.enabled.fill(0)
  for (const i of running) {
    const item = products[i]
    const { recipe, shop, gear } = lines[i]
    // Stage 2 replay has no market block. Only it needs pre-priced inputs.
    if (priceRecipe) {
      let materials = 0, energy = 0
      for (const [r, qty] of recipe) {
        const unit = p.price[r] ?? products[r].price
        if (r === 2) energy += unit * qty
        else materials += unit * qty
      }
      c.materials[i] = materials
      c.energy[i] = energy
    }
    const name = facilityName(b, i)
    const rate = name ? payrollRate(b, name, shop, gear?.tools ?? null) : undefined
    const automation =
      gear?.levels.automation ?? localTech(b, f).automation ?? 1
    c.enabled[i] = 1
    c.price[i] = item.price
    c.digging[i] = i < 15 ? diggingAt(b, i) : 1
    c.level[i] = b.facilities[1]?.level ?? 1
    c.grade[i] = efficiencyGrade(automation)
    c.payrollRate[i] = rate ?? 0
    c.paid[i] = rate === undefined ? 0 : 1
    c.unmanned[i] = b.unmanned ? 1 : 0
    c.damage[i] = b.damage
    c.maintenancePaid[i] = b.maintenancePaid ?? 1
    c.hazard[i] = item.hazard ? 1 : 0
    c.cluster[i] = name && i >= 15 ? (gear?.cluster ?? 0) : 0
    c.spoilage[i] = item.spoilage
  }
}
