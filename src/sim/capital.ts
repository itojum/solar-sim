import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { workplaceRange, workplaces, workplaceStateAt } from './workplaces'
import { pitShare, plantLines } from './pitLines'
import { netYield } from './housing'
import { wearRobots } from './robots'
import { extension } from './basicCatalog'
import type { Base, Business, Faction } from './types'
import { material } from './materialId'
import { dwelling, takeMaterial } from './building'
import { housingExpansion, usableCapacity } from './habitat'

export type Capital = {
  legacyStock?: number
  legacyWear?: number
  pending: number
  lastInvestment: number
  stock: number
  depreciation: number
  housing: number
  damage: number
}
export type EquipmentStock = {
  structure: number
  machines: number
  digital: number
  transport: number
}

function ledger(b: Base) {
  return (b.capital ??= {
    pending: 0,
    lastInvestment: 0,
    stock: 0,
    depreciation: 0,
    housing: 0,
    damage: b.damage,
  })
}

// This subledger covers added capacity. Existing facilities are separately
// maintained in kind. Working cash and saleable inventory remain liquid assets.
// Extensions still in service. Wear takes them away again.
export const extensions = (x?: Business) => {
  const e = x?.expansion ?? 0
  return Math.round(e / extension)
}
export function install(
  b: Base,
  x: Business,
  amount: number,
  increment: number,
  service = false,
) {
  poolLegacyPit(b, x)
  const a = ledger(b)
  addEquipment(x, amount, increment, service)
  a.stock += amount
  a.pending += amount
}

function addEquipment(
  x: Business,
  amount: number,
  lines: number,
  service = false,
) {
  const c = (x.capital ??= {
    structure: 0,
    machines: 0,
    digital: 0,
    transport: 0,
  })
  c.structure += amount * 0.3
  c.machines += amount * (service ? 0.2 : 0.45)
  c.digital += amount * (service ? 0.4 : 0.1)
  c.transport += amount * (service ? 0.1 : 0.15)
  x.expansion = (x.expansion ?? 0) + lines
}

// This is a transfer of opening balances, never a second investment.
function poolLegacyPit(b: Base, x: Business) {
  if (!x.pit || x.pit.pooled) return
  addEquipment(x, x.pit.value, pitShare(b, x))
  x.pit.pooled = true
}

// Opening structures and machines are valued once at 18 periods of activity.
// These are noncash opening balances, not purchases or GDP.
function seedBook(x: Business) {
  if (x.originalBase !== undefined) return
  const value =
    18 *
    Math.max(
      jobFields.payroll(x) ?? 0,
      branchFacts.revenue(x) ?? 0,
      branchFacts.cost(x) ?? 0,
    )
  if (value > 0) x.originalBase = x.capitalBase = value
}

// A delivered replacement is booked by the procurement ledger, never again
// in private pending. First restore worn plant, then equip additional lines.
export function replacement(b: Base, x: Business, amount: number) {
  if (!(amount > 0) || jobFields.stateCode(x) === jobFields.closedState) return
  seedBook(x)
  const a = ledger(b)
  const repair = Math.min(
    amount,
    Math.max(0, (x.originalBase ?? 0) - (x.capitalBase ?? 0)),
  )
  x.capitalBase = (x.capitalBase ?? 0) + repair
  a.legacyStock = (a.legacyStock ?? 0) + repair
  const net = amount - repair
  if (net <= 0) return
  const pending = a.pending
  install(
    b,
    x,
    net,
    // A replacement budget covers the entire installed plant. Adding a fixed
    // fraction of the original works on every order rewards oversized sites.
    Math.min(extension, net / Math.max(1, x.originalBase ?? 0)) /
      plantLines(b, x),
  )
  a.pending = pending
}
// Pits are private investment like an extension, but the land around a town does
// not limit them.
export function bookPit(b: Base, x: Business, units: number, value: number) {
  const scale = Math.max(
    0.02,
    b.industry ?? (b.unmanned ? 100 : b.population / 1000),
  )
  install(b, x, value, units / scale)
  const pit = (x.pit ??= { units: 0, value: 0, pooled: true })
  pit.units += units
  pit.value += value
}
// Robots are booked at the price paid, beside the other replacements.
export function bookRobots(b: Base, value: number) {
  const a = ledger(b)
  a.legacyStock = (a.legacyStock ?? 0) + value
}
export function depreciate(b: Base) {
  const a = ledger(b)
  const shock = Math.max(0, b.damage - a.damage)
  a.damage = b.damage
  const wear = 1 + Math.max(0, 1 - (b.maintenancePaid ?? 1)) * 2
  const loss = a.housing * (0.005 * wear + (1 - 0.005 * wear) * shock)
  a.stock = a.housing -= loss
  a.depreciation = loss
  a.legacyStock = a.legacyWear = 0
  const rows = workplaces(b.businesses)
  const range = workplaceRange(rows)
  for (let i = 0; i < rows.length; i++) {
    const { name: key, shop: x } = rows[i]
    poolLegacyPit(b, x)
    const c = x.capital
    const closed = workplaceStateAt(rows, i, range) === jobFields.closedState
    if (!closed) seedBook(x)
    const aged = wearRobots(x, wear, shock)
    a.legacyWear += aged
    a.legacyStock += x.robots?.value ?? 0
    const base = x.capitalBase ?? 0
    if (base) {
      const left =
        closed ? 0 : base * (1 - shock) * (1 - 0.015 * wear)
      x.capitalBase = left
      a.legacyStock += left
      a.legacyWear += base - left
    }
    if (!c) {
      if (x.expansion) x.expansion *= 0.985
      continue
    }
    const before = c.structure + c.machines + c.digital + c.transport
    const survival = closed ? 0 : 1 - shock
    c.structure *= survival * (1 - 0.005 * wear)
    c.machines *= survival * (1 - 0.02 * wear)
    c.digital *= survival * (1 - 0.04 * wear)
    c.transport *= survival * (1 - 0.025 * wear)
    const left = c.structure + c.machines + c.digital + c.transport
    // Closing output was produced before depreciation. Capacity weights are
    // updated by the subsequent company close, for the next production run.
    const plots = b.plots?.[key]
    if (plots?.installed)
      for (const l of plots.lots) {
        if (!l.equipment) continue
        const survival = before && left > 1e-10 ? left / before : 0
        l.equipment.lines *= survival
        l.equipment.value *= survival
      }
    a.stock += left
    a.depreciation += before - left
    x.expansion =
      before && left > 1e-10 ? ((x.expansion ?? 0) * left) / before : 0
    if (x.pit) {
      const fraction = before ? left / before : 0
      x.pit.units *= fraction
      x.pit.value *= fraction
      if (x.pit.units <= 1e-6) x.pit = undefined
    }
    if (!x.expansion) x.capital = undefined
  }
}

// Residents pay from surplus savings and borrow what is missing, up to four
// times their own payment. Returns the amount the bank must pay out.
export function buildHomes(b: Base, f: Faction, credit = 0) {
  const available = usableCapacity(b, f)
  if (
    !b.households ||
    !b.plant ||
    b.housing?.pending ||
    b.construction?.capacityAdded ||
    b.homesite?.capacityAdded ||
    (b.population < 0.84 * available &&
      (!b.housing ||
        b.population < 0.65 * available ||
        netYield(b.housing) + b.housing.expectation <=
          (f.bank?.rate ?? 0.045))) ||
    !b.population ||
    b.damage > 0.1 ||
    b.blockade ||
    (b.maintenancePaid ?? 1) < 1 ||
    b.status === 'evacuating' ||
    b.status === 'declining'
  )
    return
  const plan = housingExpansion(b, f)
  if (!plan) return
  const groups = b.households.groups
  const free = (g: (typeof groups)[number]) =>
    Math.max(0, g.savings - 3 * g.spent)
  let surplus = 0
  for (const g of groups) surplus += free(g)
  const cost =
    plan.costFactor *
    (b.kind === 'city' ? dwelling : 10 * dwelling) *
    b.plant.price[material]
  const own = surplus * 0.025
  const seats = Math.min(
    plan.added,
    Math.floor((own + Math.min(credit, own * 4)) / cost),
    Math.floor((b.plant.stock[material] * b.plant.price[material]) / cost),
  )
  if (!seats) return
  const paid = seats * cost
  if (!takeMaterial(b, paid / b.plant.price[material])) return
  const cash = Math.min(own, paid)
  for (const g of groups) g.savings -= (free(g) * cash) / surplus
  if (b.housing) {
    b.housing.pending = seats
    b.housing.months = b.kind === 'city' ? 6 : 9
  } else b.capacity += seats
  b.housingProjects = (b.housingProjects ?? 0) + seats / plan.added
  const a = ledger(b)
  a.housing += paid
  a.stock += paid
  a.pending += paid
  return paid - cash
}
