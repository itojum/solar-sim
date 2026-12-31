import * as jobFields from './workplaceColumns'
import { decisionRow } from './firmDecisions'
import { firmDecisions } from './firmBranches'
import * as branchFacts from './branchFacts'
import { residentialCoverage } from './housing'
import { invalidateWorkplaces } from './workplaces'
import { surveyBuildings, upkeepFactor } from './vintage'
import { efficiencyGrade, matchingEfficiency } from '../data/efficiency'
import { plantLines } from './pitLines'
import { foodCover } from './spoilage'
import data from '../data/economy.json'
import { localTech } from './localTech'
import { installedTech } from './methods'
import { installment, maintainWorks } from './construction'
import {
  buyMaterial,
  isDone,
  jobUnits,
  materialUnits,
  siteUnits,
  type Client,
} from './building'
import { shouldRebuildYard } from './yardBusiness'
import { developFactories } from './industrialPolicy'
import { kiln, plantSize } from './factories'
import { clamp, empty, record, resources } from './core'
import {
  automatedYard,
  installed,
  industrialExpansion,
  shipyardRequirement,
  slipTonnes,
} from './industry'
import { conditions } from './environment'
import { material } from './materialId'
import { basicRate, publicLevel } from './basicCatalog'
import { landWait } from './projects'
import { supportLimits } from './support'
import {
  cityShare,
  habitatLimit,
  housingExpansion,
  usableCapacity,
} from './habitat'
import type { Base, Faction, Goods, World } from './types'

type Investment = NonNullable<Base['construction']>

// The founding expedition carries prefab accommodation sized to its crew.
// An anchor and gravity system consumes much of the payload on small bodies.
export function starterCapacity(bodyId: string, population: number) {
  return Math.ceil(
    population * (1 + 0.32 * conditions[bodyId].capacityRatio ** 0.6),
  )
}

// Use days of ordinary local demand as a scale for industrial projects.
// Storage is 270 days in a city, 960 on an outpost. The quoted amounts are
// fixed when work starts, so migration cannot reduce a committed bill.
function bill(
  b: Base,
  scale: number,
  metal: number,
  energy: number,
  fuel: number,
  water: number,
): Goods {
  const k = scale / (b.kind === 'city' ? 270 : 960)
  return {
    metal: b.reserves.metal * k * metal,
    energy: b.reserves.energy * k * energy,
    fuel: b.reserves.fuel * k * fuel,
    water: b.reserves.water * k * water,
    food: 0,
  }
}

function automation(b: Base, f: Faction) {
  return (
    1 /
    (1 + (efficiencyGrade(jobFields.automation(installedTech(b, 1, f)) ?? 1) - 1) * 0.085)
  )
}

function yardDesign(b: Base, effort: number) {
  return b.unmanned
    ? bill(b, effort, 480, 285, 142, 65)
    : bill(b, effort, 210, 110, 68, 35)
}

// Expected net value of a single unfilled order. Forecast only: actual
// construction must still pay for material and hire a crew at completion.
export function rebuildSurplus(
  b: Base,
  f: Faction,
  asset: number,
  months: number,
) {
  const p = b.plant
  if (
    !p ||
    b.damage > 0.25 ||
    b.unrest >= 65 ||
    (b.maintenancePaid ?? 1) < 1 ||
    shipyardRequirement(b, f) ||
    b.construction?.target === 5
  )
    return 0
  const rebuilding =
    materialUnits(yardDesign(b, automation(b, f))) *
    (p.salePrice?.[material] || p.price[material])
  // At one slip, a new crew hires for two permanent and eight project posts.
  const payroll = b.unmanned ? 0 : 10 * (b.labor?.reference ?? 0.15)
  const operating = months * (0.55 * (1 + b.damage) + payroll)
  // Assume the customer has an even chance of waiting out construction.
  // The full building bill is at risk even if the customer goes elsewhere.
  const expected =
    0.5 * (1 - b.damage) * (0.08 * asset - operating) - rebuilding
  return Number.isFinite(expected) ? Math.max(0, expected) : 0
}

function factoryUnits(name: string, lines: number, rate: number) {
  return 0.15 * plantSize(name) * lines * (0.3 + 0.7 * rate)
}

export function factoryUpkeep(b: Base, name: string) {
  const x = b.businesses?.[name]
  // Only a cash account lacks an operating rate. A detached quote can
  // retain its own account even after the market has opened a new book.
  if (x && x.rate === undefined) {
    const row = decisionRow(x)
    if (row) return factoryUnits(name, 1 + row.columns.expansion[row.id], row.columns.rate[row.id])
  }
  return factoryUnits(name, plantLines(b, x), x?.rate ?? 1)
}
// The total adds factories first. Invoices apportion equipment first, so
// store the individual weights in invoice order without reordering the sum.
export function maintenanceUnits(b: Base, weights?: number[]) {
  const v = b.vintage
  let units = 0.35 * (b.industryProjects ?? 0) * upkeepFactor(v, v?.industry)
  let slot = b.facilities.length
  const plans = firmDecisions(b) ?? null
  const a = plans?.columns
  for (const name of b.factories ?? []) {
    const id = plans?.ids[name]
    const value = id === undefined
      ? factoryUpkeep(b, name)
      : factoryUnits(name, 1 + a!.expansion[id], a!.rate[id])
    if (weights) weights[slot++] = value
    units += value
  }
  for (let i = 0; i < b.facilities.length; i++) {
    const value = equipmentUpkeep(b, i, plans)
    if (weights) weights[i] = value
    units += value
  }
  if (!b.unmanned) {
    units += homeUpkeep * (b.habitat?.level ?? 0) * upkeepFactor(v, v?.dome)
    // Idle rooms still require heat, pressure checks and coolant. Bound the
    // ratio so legacy saves with very large nominal capacities remain usable.
    units +=
      Math.min(5, b.capacity / Math.max(1, b.population)) *
      upkeepFactor(v, v?.housing)
  }
  return units
}

function localRate(b: Base, name: string) {
  const shop = b.businesses?.[name]
  if (!shop) return 1
  if (shop.rate !== undefined) return shop.rate
  const row = decisionRow(shop)
  return row ? row.columns.rate[row.id] : 1
}

// Growing beds and homes were one structure in earlier versions. Each now
// needs half of its upkeep.
const homeUpkeep = 0.5
// Standing maintenance keeps idle facilities viable. A working dry dock
// requires more upkeep than a production line.
export function equipmentUpkeep(b: Base, i: number, plans = firmDecisions(b) ?? null) {
  const equipment = b.facilities[i]
  if (!equipment?.level) return 0
  const name = i === 5 ? '造船所' : equipment.type
  const id = plans?.ids[name]
  const rate = id === undefined ? localRate(b, name) : plans!.columns.rate[id]
  const scale =
    i === 5 ? (b.unmanned ? 6 : 3) : i === 3 && !b.unmanned ? 1 - homeUpkeep : 1
  // The other plants grow with the town and so does their upkeep. A slip is
  // kept up for the ships it can build.
  const size =
    i === 5
      ? Math.min(1, slipTonnes(b) / Math.max(1e-9, 250 * installed(b)))
      : 1
  return (
    equipment.level *
    upkeepFactor(b.vintage, b.vintage?.facilities[i]) *
    scale *
    size *
    (0.3 + 0.7 * rate)
  )
}

export function monthlyMaintenance(b: Base, f: Faction): Goods {
  if (b.status === 'abandoned') return empty()
  return bill(b, upkeepScale(b, f), 0, 0.078, 0.05, 0.018)
}
function upkeepScale(b: Base, f: Faction) {
  // At severe damage service a smaller section first. Keep dormant
  // sections out of production until the ordinary damage factor recovers.
  const section = b.damage > 0.75 ? 1 - 3 * (b.damage - 0.75) : 1
  return maintenanceUnits(b) * automation(b, f) * (1 + b.damage * 2) * section
}
// Buildings and machines are mended with finished material. Like a design, the
// list is drawn up in metal and converted on order.
export function repairUnits(b: Base, f: Faction) {
  return b.status === 'abandoned' ? 0 : monthlyRepairBill(b, f)
}
// Estimate work before a deserted site has reopened.
export function monthlyRepairBill(b: Base, f: Faction) {
  return materialUnits(bill(b, upkeepScale(b, f), 0.105, 0, 0, 0))
}
// A structure nobody mends lasts as long as one that stands empty.
const wearOut = 40 * 12
// Upkeep is bought once makers have delivered, ahead of new building work.
// Its cost reaches each owner through materialBills.
export function repairSites(b: Base, f: Faction, due = repairUnits(b, f)) {
  const p = b.plant
  if (!p || !(due > 0)) {
    b.repairs = undefined
    return
  }
  const used = Math.min(due, p.stock[material])
  p.stock[material] -= used
  p.used[material] += used
  b.repairs = { due, used }
  // When the maintenance crew used up the last electricity, the daily
  // repair pass cannot run. Credit only work actually paid for this month.
  if (
    b.damage > 0 && !b.blockade && b.stock.energy <= 0 &&
    (b.damage >= 0.75 || staffedAuxiliaryUnits(b) > 0) &&
    (b.unmanned || b.population >= 1) && ((b.maintenance?.energy ?? 0) > 0 || (b.maintenance?.fuel ?? 0) > 0) &&
    b.maintenancePaid && used > 0
  )
    b.damage = Math.max(0, b.damage - 0.03 * b.maintenancePaid * (used / due))
  if (used < due) b.damage = clamp(b.damage + (1 - used / due) / wearOut, 1)
}

const priorities = [2, 3, 1, 0, 4]
// Up to here a town builds ahead of need. Beyond it, only for a good that runs
// short and only where the land can still carry more.
const mature = 5
function hasRoom(b: Base, f: Faction, i: number) {
  const r = resources[i]
  if (r !== 'food' && r !== 'water' && r !== 'energy') return true
  const limit = supportLimits(b, f)[r] * basicRate(b, i) * (1 - b.damage)
  return (b.plant?.plan?.[i] ?? 0) / 30 < 0.99 * limit
}

function needsHomes(b: Base, f: Faction) {
  return (
    !b.unmanned &&
    b.population + (b.visitors ?? 0) + (b.waiting ?? 0) >=
      usableCapacity(b, f) * 0.85 &&
    foodCover(b) > 0.45 &&
    b.stock.water > b.reserves.water * 0.45 &&
    b.stock.energy > b.reserves.energy * 0.45 &&
    (b.kind !== 'colony' || b.status === 'stable') &&
    b.capacity + 1 <= habitatLimit(b, f)
  )
}
// One contract may cover up to four blocks when people are waiting for beds.
// Material and price rise in proportion, the time does not.
const blocks = 4
function homeProject(b: Base, f: Faction): Investment | undefined {
  const housing = housingExpansion(b, f)
  if (!housing) return
  const room = Math.floor(
    habitatLimit(b, f) -
      (b.works?.ringSeats ?? 0) -
      b.capacity -
      (b.housing?.pending ?? 0),
  )
  const added = Math.min(
    room,
    Math.ceil(clamp(b.waiting ?? 0, blocks * housing.added, housing.added)),
  )
  const scale = automation(b, f) * housing.costFactor * (added / housing.added)
  const cost = bill(b, scale, 165, 72, 40, 28)
  cost.metal = Math.max(
    cost.metal,
    data.resources.metal.demand *
      Math.max(0.02, b.population / 1000) *
      165 *
      scale,
  )
  return {
    name: b.kind === 'city' ? '住宅地区の拡張' : '居住区の増設',
    target: -1,
    cost,
    months: 18,
    spentMonths: 0,
    capacityAdded: added,
    industryAdded: 0,
  }
}

// Another slip is built for the ships it will hold: one unit of finished
// material for every six tonnes of hull. Growth is limited to a quarter at a
// time.
const slipUnits = (b: Base) => slipTonnes(b) / 6
export function nextSlip(b: Base): Investment | undefined {
  if (b.slipway) return b.slipway
  const dock = b.facilities[5],
    shop = b.businesses?.造船所
  if (
    !dock?.level ||
    b.unmanned ||
    !shop || jobFields.state(shop) !== '稼働' ||
    shop.arrears ||
    (branchFacts.earningsTrend(shop) ?? branchFacts.profit(shop)) <= 0 ||
    (b.yardActivity?.backlog ?? 0) < 0.6
  )
    return
  const slips = Math.max(1, Math.floor(dock.level / 4))
  return {
    name: '船台の増設',
    target: 5,
    cost: empty(),
    units: slips * slipUnits(b),
    slips,
    months: 12,
    spentMonths: 0,
    capacityAdded: 0,
    industryAdded: 0,
  }
}

// The housing contract of a colony, under way or due next.
export function nextHomes(b: Base, f: Faction): Investment | undefined {
  if (b.homesite) return b.homesite
  if (b.kind === 'colony' && needsHomes(b, f)) return homeProject(b, f)
}

function plan(b: Base, f: Faction) {
  const levels = b.facilities
  if (
    levels[5]?.level === 0 &&
    shouldRebuildYard(b) &&
    !shipyardRequirement(b, f)
  )
    return 5
  // Ensure domestic foundries can cover recurring repairs before a city
  // expands its other industries or supplies off-world fleets.
  if (b.kind === 'city' && levels[1].level < 4) return 1
  for (const i of priorities) {
    if (i === 3 && b.unmanned) continue
    if (levels[i].level < 2) return i
    // Homes come right after the farm that feeds them.
    if (i === 3 && b.habitat && b.habitat.level < 2) return -4
  }
  // Add parallel habitat blocks as the previous ones fill up. Life support
  // and food for the new residents must be backed by stocks at the site.
  if (b.kind !== 'colony' && needsHomes(b, f)) return -1

  const additional = industrialExpansion(b, f)
  if (
    additional &&
    ((b.industry ?? 0) < b.population / 1000 ||
      (levels[1].level >= 3 && levels[2].level >= 3))
  )
    return -2

  // Invest first in the process with the lowest local supply coverage.
  let score = -Infinity,
    best: number | undefined
  for (const i of priorities) {
    const r = resources[i]
    if (b.unmanned && i === 3) continue
    const shortage =
      (-b.balance[r] / b.reserves[r]) * (b.kind === 'city' ? 270 : 960)
    if (levels[i].level >= mature && !(shortage > 0 && hasRoom(b, f, i)))
      continue
    const need = shortage + 0.38 * (mature - levels[i].level)
    if (need > score) {
      score = need
      best = i
    }
  }
  if (
    b.habitat &&
    (b.habitat.level < mature
      ? 0.38 * (mature - b.habitat.level) > score
      : best === undefined && b.works?.reason === landWait)
  )
    best = -4
  if (levels.length === 5 && !shipyardRequirement(b, f)) return 5
  return best
}

export function nextInvestment(b: Base, f: Faction): Investment | undefined {
  if (b.status === 'abandoned' || b.status === 'evacuating') return
  const waiting =
    b.facilities[5]?.level === 0 &&
    shouldRebuildYard(b) &&
    !shipyardRequirement(b, f)
  if (b.construction) {
    // Work on a dock with a customer waiting interrupts other projects.
    if (!waiting || b.suspended || b.construction.target === 5)
      return b.construction
  } else if (b.suspended && !waiting) return b.suspended
  const target = plan(b, f)
  if (target === undefined) return
  if (target === -1) return homeProject(b, f)
  const effort = automation(b, f)
  let name: string, cost: Goods, months: number
  let industryAdded = 0
  if (target === -2) {
    industryAdded = industrialExpansion(b, f)
    name =
      localTech(b, f).automation >= matchingEfficiency[3]
        ? '自動工場の増設'
        : '工業区の拡張'
    cost = bill(
      b,
      effort * (0.4 + (2 * industryAdded) / installed(b)),
      165,
      65,
      32,
      18,
    )
    months = 15
  } else if (target === -4) {
    const level = b.habitat!.level + 1
    name = b.habitat!.type + ' Lv.' + publicLevel(b, level)
    cost = bill(b, effort * 0.6 * level, 34, 15, 8, 4)
    months = Math.ceil(0.6 * level * 2.5)
  } else if (target === 5) {
    name = b.unmanned ? automatedYard : '造船所'
    cost = yardDesign(b, effort)
    months = b.unmanned ? 42 : 24
  } else {
    const level = b.facilities[target].level + 1
    const weight = [0.85, 1.1, 1, b.unmanned ? 1.2 : 0.6, 0.95][target]
    name = b.facilities[target].type + ' Lv.' + publicLevel(b, level)
    cost = bill(b, effort * weight * level, 34, 15, 8, 4)
    months = Math.ceil(weight * level * 2.5)
  }
  return {
    name,
    target,
    cost,
    months,
    spentMonths: 0,
    capacityAdded: 0,
    industryAdded,
  }
}

// Reaching 75% damage does not mean the grid is back online.
function staffedAuxiliaryUnits(b: Base) {
  if (b.kind !== 'city' || !b.labor || b.labor.force < 1) return 0
  return Math.min(b.standbyIndustry ?? 0, b.labor.force)
}

// A stranded city can run maintenance tools on auxiliary engines from
// idle equipment. The fuel is a direct maintenance input. No electricity
// reaches the grid or the sales ledger. Return the fraction of work that
// the combined grid and auxiliary supply can support.
function maintenancePower(b: Base, due: Goods) {
  if (b.damage <= 0 || b.blockade || b.stock.energy >= due.energy) return 1
  const units = staffedAuxiliaryUnits(b)
  if (units <= 0) return 1
  const spare = b.stock.fuel - due.fuel - 0.1 * b.reserves.fuel
  if (spare <= 0) return 1
  // 10% of nominal electrical output for 30 days; one operator per
  // thousand-resident line. Same fuel conversion as dispatchGrid.
  const auxiliary = Math.min(
    due.energy - b.stock.energy,
    spare * 3.4,
    6 * units,
  )
  const power = b.stock.energy + auxiliary
  const coverage = Math.min(1, power / due.energy)
  due.fuel += auxiliary / coverage / 3.4
  due.energy = b.stock.energy / coverage
  return coverage
}

// Existing equipment takes priority over expansion. Pay each resource in
// proportion to the work possible with the scarcest input, once each month.
export function operateFacilities(
  w: World,
  b: Base,
  f: Faction,
  review = true,
) {
  if (b.status === 'abandoned') return
  if (!b.unmanned) {
    if (b.kind === 'city') {
      b.earthShare ??= cityShare(b)
      // Do not tear down contracted homes, transport reservations or a
      // city's last bed. Restoration follows the normal construction path.
      if (
        (b.maintenancePaid ?? 1) < 1 &&
        b.capacity > 2 * b.population &&
        !b.housing?.pending && !b.homesite && b.construction?.target !== -1
      ) {
        const occupied = b.population + (b.visitors ?? 0) + (b.waiting ?? 0)
        const keep = Math.max(1, Math.ceil((1.5 * occupied) / residentialCoverage(b)))
        if (b.capacity > keep)
          b.capacity = Math.max(keep, Math.floor(b.capacity * 0.9))
      }
    }
    const limit = habitatLimit(b, f)
    // Legacy cities and newly conquered ports may exceed their engineering
    // envelope. Mothball vacant rooms only. Occupants are never deleted here.
    if (b.capacity > limit) {
      const occupied = Math.ceil(b.population + (b.visitors ?? 0))
      b.capacity = Math.min(b.capacity, Math.max(limit, occupied))
    }
    // Revalidate existing quotes as well as new plans. Previously paid
    // installments stay spent, even if part of the site is unusable.
    for (const slot of ['construction', 'homesite'] as const) {
      const pending = b[slot]
      if (pending?.target !== -1) continue
      const room = Math.floor(limit - b.capacity - (b.housing?.pending ?? 0))
      if (room <= 0) b[slot] = undefined
      else pending.capacityAdded = Math.min(room, pending.capacityAdded)
    }
  }
  surveyBuildings(b, w.day)
  const due = (b.maintenance = monthlyMaintenance(b, f))
  let paid = maintenancePower(b, due)
  for (const r of resources) {
    if (due[r] > 0) paid = Math.min(paid, b.stock[r] / due[r])
  }
  b.maintenancePaid = paid
  maintainWorks(b)
  if (b.meter)
    for (let i = 0; i < resources.length; i++) {
      const used = paid * due[resources[i]]
      b.meter.inputs[i] += used
      b.meter.used[i] += used
    }
  for (const r of resources)
    b.stock[r] = Math.max(0, b.stock[r] - paid * due[r])
  if (paid < 1) {
    b.damage = clamp(b.damage + (1 - paid) * 0.034, 1)
    return
  }
  if (
    b.blockade ||
    b.damage > 0.25 ||
    b.unrest >= 65 ||
    b.status === 'declining'
  )
    return
  if (!review) return
  developFactories(w, b, f)
  const homes = nextHomes(b, f)
  if (homes) b.homesite = { ...homes, units: jobUnits(homes) }
  const slip = nextSlip(b)
  if (slip) b.slipway = slip
  const project = nextInvestment(b, f)
  if (!project) return
  project.units = jobUnits(project)
  if (project === b.suspended) b.suspended = undefined
  else if (b.construction && b.construction !== project)
    b.suspended = b.construction
  b.construction = project
}

// Material ordered for the projects under way this month.
export function materialOrders(b: Base) {
  let units = 0
  for (const c of [b.construction, b.homesite, b.slipway])
    if (c)
      units +=
        (jobUnits(c) * installment(b, c.months, c.spentMonths)) / c.months
  for (const n of b.factoryProjects ?? [])
    units += (siteUnits(n) * installment(b, n.months, n.progress)) / n.months
  return Math.max(0, units - (b.kit ?? 0))
}

// Runs after the monthly market, when makers have delivered to the port.
export function build(w: World, b: Base, f: Faction) {
  if (
    b.blockade ||
    b.damage > 0.25 ||
    b.unrest >= 65 ||
    b.status === 'declining' ||
    b.status === 'evacuating' ||
    (b.maintenancePaid ?? 1) < 1
  )
    return
  // Settlers put up their kiln first. It supplies every later project.
  if (b.kit && b.factoryProjects?.some((project) => project.name === kiln))
    return
  advance(w, b, f, 'homesite')
  advance(w, b, f, 'slipway')
  advance(w, b, f, 'construction')
}
function advance(
  w: World,
  b: Base,
  f: Faction,
  slot: 'construction' | 'homesite' | 'slipway',
) {
  const project = b[slot]
  if (!project) return
  if (slot === 'slipway' && !b.facilities[5]?.level) {
    b.slipway = undefined
    return
  }
  const { name, cost, target, capacityAdded, months } = project
  const work = installment(b, months, project.spentMonths)
  const client: Client =
    target === -1 || target === -4
      ? { homes: true }
      : target === -2
        ? { district: true }
        : {
            utility:
              slot === 'slipway'
                ? '造船所'
                : (b.facilities[target]?.type ?? name),
          }
  project.spentMonths +=
    work * buyMaterial(w, b, f, client, (jobUnits(project) * work) / months)
  if (!isDone(project.spentMonths, months)) return
  b[slot] = undefined
  b.lastInvestment = {
    day: w.day,
    name,
    cost,
    units: jobUnits(project),
    capacityAdded,
    industryAdded: project.industryAdded,
  }
  if (target === -2) {
    b.industry = installed(b) + (project.industryAdded ?? 0)
    b.industryProjects = (b.industryProjects ?? 0) + 1
  } else if (target === -1) {
    b.capacity += capacityAdded
    b.housingProjects = (b.housingProjects ?? 0) + 1
  } else if (target === -4) {
    b.habitat!.level++
    return
  } else if (project.slips) {
    b.facilities[5].level += project.slips
    return
  } else if (target < 5) {
    // A dismantler can only claim the material of a recorded addition.
    const scrap = (b.salvageable ??= [])
    scrap[target] = (scrap[target] ?? 0) + 0.1 * siteUnits(project)
    b.facilities[target].level++
    return
  } else if (target === 5) {
    b.facilities[5] = { type: name, level: 1 }
    if (b.businesses) {
      invalidateWorkplaces(b.businesses)
      delete b.businesses.造船所
    }
    b.yardActivity = undefined
  } else b.facilities.push({ type: name, level: 1 })
  record(
    w,
    'development',
    b.name +
      'で' +
      name +
      (capacityAdded
        ? 'が完了（収容力 +' + capacityAdded + '人）'
        : 'が稼働を開始'),
    [f.id, b.id],
    b.bodyId,
  )
}
