import { purchases, takeHome, type ResidentPlan } from './monthlyResidents'
import { engine as wasm } from '../wasm/engine'
import { groupFields, householdFields } from './shapes'
import {
  settleAmenities,
  livingFactors,
  livingScore,
  purchasingPower,
  regularHours,
} from './living'
export { regularHours } from './living'
import { openingEarnings } from './workstations'
import { livingServices } from './services'
import { efficiencyGrade } from '../data/efficiency'
import { consumerIndex, retail } from './cpi'
import { rations } from './materialId'
import { consumptionRate } from './tax'
import type { Base, Faction } from './types'
import { openInsurance } from './insurance'
import { techs } from './core'

// Aggregate cohorts. Cash is transferred with a change of occupation rather
// than destroyed and recreated each month. Deposits exclude outstanding bonds.
export const strata = [
  '一般就業者',
  '高所得就業者',
  '失業者',
  '非労働人口',
] as const
export type Household = {
  companyTransfer?: number
  fundUnits?: Record<string, number>
  capitalIncome?: number
  bonds?: number
  incomeRecord?: import('./incomeAssets').IncomeRecord
  population: number
  savings: number
  wages: number
  support: number
  dividends: number
  benefits: number
  spent: number
  standard: number
  essential: number
  optional: number
  reserveTarget?: number
  durables?: number
  durableOrder?: number
  durableBought?: number
  serviceOrder?: number
  leisure?: number
}
export type Households = {
  mortgage?: number
  spillover?: number
  clothingOrder?: number
  preparedOrder?: number
  aspirations?: { technology: number; urban: number; factor: number }
  amenities?: ReturnType<typeof settleAmenities>
  serviceCoverage?: number
  leisure?: number
  durableOrder?: number
  durableBought?: number
  // Worn-out local goods awaiting this closing’s recycling.
  retiredGoods?: number
  // Metal actually returned to this site during the latest 30-day closing.
  secondary?: {copper:number;resin:number;shifts:number;cost:number;value:number}
  recoveredMetal?: number
  groups: Household[]
  poverty: number
  inequality: number
  duration: number
  hardship: number
  basics: number
  essentials: number
  extra: number
  basicScale: number
  realized: number
  income: number
  // Monthly transfers and pensions paid out, then average income and social
  // benefits per resident as multiples of the poverty line.
  aid?: number
  means?: number
  support?: number
}
const group = (): Household => ({
  population: 0,
  savings: 0,
  wages: 0,
  support: 0,
  dividends: 0,
  benefits: 0,
  spent: 0,
  standard: 0,
  essential: 0,
  optional: 0,
  ...groupFields,
})
const tax = 1 + consumptionRate
// Metered base use includes common infrastructure, process water and
// nonresidential transport. Only the retail portion is charged to residents.
export { retail }
export const basket = [5, 27, 28, 30, 31, 32]
// Backorder a limited quantity of unavailable goods. Cash that could
// not plausibly be spent remains available for other purchases.
export function attainable(b: Base, i: number) {
  const p = b.plant!
  if (i === 5 || !p.target[i]) return 1
  return 0.25 + 0.75 * Math.min(1, ((p.stock[i] + p.made[i]) * 2) / p.target[i])
}
export const priority = (i: number) => i === 5 || i === 27 || i === 28
const unit = (x: number) => Math.max(0, Math.min(x, 1))
// Discretionary quantities grow with mean technology and the scale of the
// settlement, while food, oxygen, health supplies and CPI weights remain fixed.
export function aspirations(b: Base, owner: Faction) {
  const technology =
    0.32 *
    unit(
      techs.reduce((sum, k) => sum + (owner.tech[k] - 1), 0) /
        (4 * techs.length),
    )
  // Population and completed housing projects proxy urbanisation. The
  // logarithm lets a small outpost gradually converge toward an Earth city.
  const urban =
    0.18 *
    unit(
      0.8 * unit((Math.log10(Math.max(1, b.population)) - 3) / 5) +
        0.2 * unit((b.housingProjects ?? 0) / 8),
    )
  return { technology, urban, factor: 1 + technology + urban }
}
const servicePerResident = 0.028
const usefulLife = 96 // 30-day periods
const initialStock = [7, 12, 4, 6]
const initialSavings = [0.18, 0.46, 0.075, 0.11]
const initialWages = [0.085, 0.19, 0.028, 0.046]
const assetWeights = [1, 3, 0.2, 0.6]
const propensity = [0.88, 0.76, 0.95, 0.9]
const months = [1.8, 3, 0.5, 1.25]

export function usage(b: Base, i: number) {
  return retail[i] * (b.households?.basicScale ?? 1)
}
// A group with no remaining members cannot own liquid assets. Divide them
// locally without changing the issuer of bank units or retitling contracts.
export function redistributeEmptyGroups(h: Households, closing: boolean) {
  for (const src of h.groups) {
    if (src.population > 0) continue
    let people = 0
    for (const g of h.groups) people += g.population
    if (!(people > 0)) return
    // Each recipient gets a share of the same opening portfolio.
    const holdings = src.fundUnits && Object.entries(src.fundUnits)
    for (const dst of h.groups) {
      if (!(dst.population > 0)) continue
      const share = dst.population / people
      dst.savings += src.savings * share
      if (holdings?.length) {
        const units = (dst.fundUnits ??= {})
        for (const [id, balance] of holdings)
          units[id] = (units[id] ?? 0) + balance * share
      }
      // Regional deliveries and contract payments can post after ordering.
      if (closing) {
        dst.capitalIncome =
          (dst.capitalIncome ?? 0) + (src.capitalIncome ?? 0) * share
        dst.dividends += src.dividends * share
        dst.wages += src.wages * share
        dst.support += src.support * share
        dst.spent += src.spent * share
        dst.essential += src.essential * share
        dst.optional += src.optional * share
        dst.serviceOrder =
          (dst.serviceOrder ?? 0) + (src.serviceOrder ?? 0) * share
      }
    }
    src.savings = 0
    src.fundUnits = undefined
    if (closing) {
      src.capitalIncome = src.dividends = src.wages = src.support = 0
      src.spent = src.essential = src.optional = src.serviceOrder = 0
    }
  }
}

function cohorts(b: Base, h: Households) {
  const force = Math.min(
    b.population,
    b.labor?.force ?? Math.floor(b.population * 0.48),
  )
  const working = Math.min(force, b.labor?.employed ?? force)
  const top = Math.floor(working * 0.2)
  const sizes = [working - top, top, force - working, b.population - force]
  h.retiredGoods = 0
  h.recoveredMetal = 0
  h.secondary=undefined
  let freed = 0,
    usedGoods = 0,
    entrants = 0
  for (let i = 0; i < 4; i++) {
    const g = h.groups[i]
    if (g.population > sizes[i]) {
      const leaving = 1 - sizes[i] / g.population
      const transfer = g.savings * leaving
      const goods = (g.durables ?? 0) * leaving
      usedGoods += goods
      g.durables = (g.durables ?? 0) - goods
      freed += transfer
      g.savings -= transfer
    } else entrants += sizes[i] - g.population
  }
  for (let i = 0; i < 4; i++) {
    const g = h.groups[i]
    const share =
      entrants > 0
        ? Math.max(0, sizes[i] - g.population) / entrants
        : sizes[i] / b.population
    g.savings += freed * share
    g.durables ??= b.kind === 'city' ? (sizes[i] * initialStock[i]) / 1000 : 0
    // Staggered obsolescence of the installed household stock. A change of
    // labour status transfers the item without a second sale.
    const installed = g.durables + usedGoods * share
    g.durables = installed * (1 - 1 / usefulLife)
    h.retiredGoods += installed - g.durables
    g.population = sizes[i]
  }
}
// Accumulated local know-how diffuses only through operating equipment
// and real training and communication. It fades if the network is lost.
export function diffuse(b: Base, h: Households) {
  const education = b.serviceMarket?.['教育・職業訓練']
  const ict = b.serviceMarket?.情報通信
  const taught = education?.need ? unit(education.served / education.need) : 0
  const connected = ict?.need ? unit(ict.served / ict.need) : 0
  let knowledge = 0,
    workers = 0
  // Either bottleneck alone forces the frontier to zero.
  if (taught && connected) {
    for (const name in b.equipment) {
      const jobs = b.businesses?.[name]?.workers ?? 0
      if (!jobs) continue
      knowledge +=
        jobs * (efficiencyGrade(b.equipment[name].levels.automation) - 1)
      workers += jobs
    }
  }
  const frontier =
    unit(knowledge / Math.max(1, 4 * workers)) * Math.sqrt(taught * connected)
  const current = h.spillover ?? 0
  h.spillover =
    current + (frontier - current) * (frontier > current ? 0.012 : 0.004)
}

// These claims follow residents on migration or a change of sovereignty.
// Pool only after the new cohort sizes and local entitlements are known.
export function openResidents(b: Base, owner?: Faction) {
  b.serviceDemand = 0
  b.serviceSales = b.dividends = b.subsidy = 0
  if (b.unmanned || b.population <= 0 || !b.plant) {
    b.insurance = undefined
    b.households = undefined
    return
  }
  const fresh = !b.households
  const h = (b.households ??= newHouseholds())
  if (owner) openInsurance(b, owner)
  diffuse(b, h)
  cohorts(b, h)
  redistributeEmptyGroups(h, false)
  const opening = fresh ? (consumerIndex(b) / 100) * openingEarnings(b) : 1
  const staff = h.groups[0].population + h.groups[1].population
  const pensionSupport = Math.min(
    b.transfer ?? 0,
    b.demography?.pensionSupport ?? 0,
  )
  const retired = h.groups[3].population > 0 ? 3 : 0
  const recipients =
    b.population * 0.25 +
    4.75 * h.groups[2].population +
    1.75 * h.groups[3].population
  for (let i = 0; i < h.groups.length; i++) {
    const g = h.groups[i]
    g.capitalIncome = g.bonds = 0
    if (fresh) {
      // An old city holds deposits built up over decades; settlers bring
      // little more than a month's keep.
      g.savings =
        (b.kind === 'city' ? 10 : 1) *
        g.population *
        opening *
        initialSavings[i]
      // Mature cities carry the previous month's disposable income into order planning.
      if (b.kind === 'city') g.wages = g.population * opening * initialWages[i]
    }
    g.benefits =
      (((b.transfer ?? 0) - pensionSupport) *
        g.population *
        (i === 2 ? 5 : i === 3 ? 2 : 0.25)) /
      recipients
    // Public employees belong to the two working groups.
    if (i < 2 && staff)
      g.benefits += ((b.publicPay ?? 0) * g.population) / staff
    // Pensions go to those outside the labor force, if there are any.
    if (i === retired) g.benefits += (b.pension ?? 0) + pensionSupport
    g.savings += g.benefits
  }
  h.aid = (b.transfer ?? 0) + (b.pension ?? 0)
  b.transfer = b.publicPay = b.pension = 0
  return h
}

export function newHouseholds(): Households {
  const groups: Household[] = []
  for (let i = 0; i < strata.length; i++) groups.push(group())
  const h = {
    groups,
    poverty: 0,
    inequality: 0,
    duration: 0,
    hardship: 0,
    basics: 0,
    essentials: NaN,
    extra: 0,
    basicScale: 1,
    realized: 1,
    income: 0,
    ...householdFields,
  }
  h.essentials = 0
  return h
}

export function prepareHouseholds(
  b: Base,
  domestic: Float64Array,
  owner?: Faction,
  pooled?: { household: Households; hours: number },
) {
  const h = pooled?.household ?? openResidents(b, owner)
  if (!h) return
  if (pooled) {
    b.households = h
    if (owner) openInsurance(b, owner)
  }
  if (owner) h.aspirations = aspirations(b, owner)
  ordersFor(
    b,
    domestic,
    (b.population + (b.visitors ?? 0)) / 1000,
    pooled?.hours,
  )
}

// Households spend only cleared deposits. Wages and dividends earned at the
// close are available on the next order cycle, avoiding circular financing.
export function ordersFor(
  b: Base,
  domestic: Float64Array,
  people: number,
  hours = regularHours(b),
) {
  const h = b.households,
    p = b.plant
  if (!h || !p) return
  const target = h.aspirations?.factor ?? 1
  const unpaid = (p.unpaid ??= Array(5).fill(0))
  let bill = 0,
    required = 0,
    optional = 0
  for (let i = 0; i < 5; i++) {
    const fraction = retail[i]
    const consumption = Math.max(
      0,
      p.used[i] - p.inputs[i] - (p.spoiled?.[i] ?? 0),
    )
    unpaid[i] = fraction ? consumption : 0
    bill += unpaid[i] * p.price[i]
  }
  // Preserved food eaten in an emergency is billed like the other basics.
  if (p.rations || unpaid[rations]) {
    while (unpaid.length <= rations) unpaid.push(0)
    unpaid[rations] = p.rations ?? 0
    bill += unpaid[rations] * p.price[rations]
  }
  for (const i of basket) {
    const amount = domestic[i] * people * p.price[i]
    if (priority(i)) required += amount * attainable(b, i)
    else if (i !== 32) optional += amount * target
  }
  const cpi = consumerIndex(b) / 100
  // Compare price per unit of utility to the standard basket. Substitutes
  // are discretionary purchases only. Clothing and food retain separate floors.
  const appeal = (id: number, benchmark: number) =>
    Math.min(
      1.4,
      Math.max(
        0.4,
        Math.sqrt(
          (benchmark * cpi * (p.quality?.[id] ?? 1)) /
            Math.max(1e-9, p.price[id]),
        ),
      ),
    )
  const apparel = appeal(30, 8),
    meals = appeal(31, 3.8),
    equipment = appeal(32, 9)
  const apparelBill = domestic[30] * people * p.price[30] * target
  const mealBill = domestic[31] * people * p.price[31] * target
  const apparelCost = apparelBill * (0.55 + 0.45 * apparel)
  const mealCost = mealBill * (0.5 + 0.5 * meals)
  const workerLeisure = 1 + Math.max(-0.04, Math.min(0.24, (40 - hours) * 0.03))
  const price = p.price[32]
  const stockScale = domestic[32] * people
  const knowledge = 1 + 0.35 * (h.spillover ?? 0)
  h.clothingOrder = h.preparedOrder = 0
  let basicPaid = 0,
    essentialPaid = 0,
    optionalPaid = 0,
    service = 0,
    durableOrder = 0,
    leisureOrders = 0
  const risk = unit((b.labor?.unemployment ?? 0) * 4 + h.duration / 48)
  const uninsured =
    1 - (b.insurance?.coverage ?? 0) * (b.insurance?.benefit ?? 0)
  for (let i = 0; i < 4; i++) {
    const g = h.groups[i]
    if (!g.population) {
      g.essential = g.optional = g.durableOrder = g.serviceOrder = 0
      g.reserveTarget = 0
      continue
    }
    const share = g.population / b.population
    const cash = g.savings / tax
    const basic = Math.min(cash, bill * share)
    const vital = Math.min(cash - basic, required * share)
    const free = Math.max(0, cash - basic - vital)
    const income = Math.max(0, g.wages + g.support + g.benefits + g.dividends)
    const needs = Math.max((bill + required) * share, g.population * cpi * 0.03)
    // Long-run discretionary budgets increase sublinearly with income.
    // Windfalls and liquid balances cannot raise physical food needs linearly.
    const resources = income / Math.max(1e-9, needs * 4)
    const wealth = resources / (1 + resources)
    const variety = Math.log1p(resources)
    const reserve = needs * (months[i] + risk * 2 + uninsured)
    g.reserveTarget = reserve * tax
    const gap = reserve > 0 ? unit(1 - free / reserve) : 0
    const budget = Math.min(
      free,
      Math.max(0, income / tax - basic - vital) *
        propensity[i] *
        (1 - 0.22 * gap) +
        Math.max(0, free - reserve) * 0.1 +
        Math.min(free, reserve) * 0.045,
    )
    // The installed stock grows with purchasing power; spend only a
    // fraction of the shortfall each period to avoid synchronised purchases.
    const stockTarget =
      stockScale *
      share *
      usefulLife *
      target *
      (0.62 + 1.1 * wealth + 0.55 * variety) *
      knowledge
    const request = Math.max(0, stockTarget - (g.durables ?? 0)) * 0.11
    const durable =
      price > 0 ? Math.min(request, (budget * 0.18 * equipment) / price) : 0
    g.durableOrder = durable
    durableOrder += durable
    const remaining = budget - durable * price
    const clothing = apparelCost * (1 + 0.3 * wealth + 0.5 * variety)
    const food = mealCost * (1 + 0.2 * (1 - wealth))
    const goods = Math.min(
      optional * share * (1.15 + 1.4 * wealth + 0.85 * variety),
      remaining * (0.43 - 0.11 * wealth) * (0.5 + 0.25 * (apparel + meals)),
    )
    const ratio = goods / Math.max(1e-9, clothing + food)
    h.clothingOrder += (ratio * clothing) / Math.max(1e-9, p.price[30])
    h.preparedOrder += (ratio * food) / Math.max(1e-9, p.price[31])
    g.leisure = i < 2 ? workerLeisure : 1
    const standardBill =
      g.population * cpi * servicePerResident * target * g.leisure
    // Spend part of uncommitted income on advanced workplace services
    // only when local providers have actually adopted them.
    const access = Math.min(
      1,
      Math.max(0, (b.equipment?.情報通信?.procedures ?? 1) - 1),
    )
    const services = Math.min(
      standardBill +
        (0.68 + 0.21 * wealth + 0.1 * wealth * access * (1 - gap)) *
          Math.max(0, remaining - goods - standardBill),
      remaining - goods,
    )
    g.serviceOrder = services
    leisureOrders += services * g.leisure
    basicPaid += basic
    essentialPaid += vital
    optionalPaid += goods
    service += services
    g.essential = basic + vital
    g.optional = goods + services + durable * price
  }
  const fill = bill > 0 ? unit(basicPaid / bill) : 1
  for (let i = 0; i < unpaid.length; i++) unpaid[i] *= 1 - fill
  h.basicScale = Math.max(
    0.65,
    Math.min(1, h.basicScale * (0.65 + 0.35 * fill) + (fill > 0.98 ? 0.06 : 0)),
  )
  h.basics = basicPaid
  h.essentials = required > 0 ? unit(essentialPaid / required) : 1
  h.extra = optional > 0 ? optionalPaid / optional : 0
  h.durableOrder = durableOrder
  h.durableBought = 0
  h.leisure = service > 0 ? leisureOrders / service : 1
  b.serviceDemand = service
}

// Incomes inside a stratum are assumed lognormal. A log deviation of 0.5 gives
// a Gini of 0.28 within a stratum; with the gaps between strata, a country
// comes near the 0.3 usual in rich countries. It is an assumption about
// spread, not a target for the poverty rate.
const spread = 0.5
// Zelen and Severo's approximation of the normal distribution, within 1e-7.
function normal(x: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x))
  const tail =
    ((((1.330274429 * t - 1.821255978) * t + 1.781477937) * t - 0.356563782) *
      t +
      0.31938153) *
    t *
    Math.exp((-x * x) / 2) *
    0.3989422804
  return x < 0 ? tail : 1 - tail
}
// Weighting a lognormal by income shifts its log-mean by spread squared.
export function poorShare(mean: number, floor: number, byIncome = false) {
  if (!(floor > 0)) return 0
  if (!(mean > 0)) return 1
  return normal(
    Math.log(floor / mean) / spread + (byIncome ? -spread : spread) / 2,
  )
}

export function privateServiceBill(b: Base) {
  return Math.max(
    0,
    Math.min(
      b.serviceDemand ?? 0,
      (b.serviceSales ?? 0) - (b.insurance?.payouts ?? 0),
    ),
  )
}

export function netPayroll(b: Base) {
  const l = b.labor!
  const afterTax = Math.max(0, l.payroll - l.incomeTax)
  if (!b.insurance) return afterTax
  b.insurance.premiums = Math.min(afterTax, b.insurance.rate * l.payroll)
  return afterTax - b.insurance.premiums
}

export function settleHouseholds(
  b: Base,
  regionalPay?: number,
  sites?: Base[],
  plan?: ResidentPlan,
) {
  const h = b.households,
    l = b.labor,
    p = b.plant
  if (!h || !p || !l || !(b.population > 0)) return
  const groups = h.groups
  const terms = plan && purchases(plan, b)
  const service = privateServiceBill(b)
  p.household = (p.household ?? 0) + service
  const net = regionalPay ?? (plan && takeHome(plan, b, 0)) ?? netPayroll(b)
  const price = p.salePrice?.[32] ?? p.price[32]
  const cpi = consumerIndex(b) / 100
  const floor = 0.03 * cpi
  const target = h.aspirations?.factor ?? 1
  const desiredIncome = floor * (1 + 0.65 * target)
  let coverage = livingServices(b)
  if (sites) {
    let covered = 0,
      residents = 0
    for (const site of sites) {
      const local = livingServices(site)
      site.households!.serviceCoverage = local
      if (local != null) {
        covered += local * site.population
        residents += site.population
      }
    }
    if (residents) coverage = covered / residents
  }
  // Keep the spending proxy only for settlements without visit records.
  h.serviceCoverage =
    coverage ??
    unit(
      (service + (b.insurance?.payouts ?? 0)) /
        (b.population * cpi * servicePerResident * target),
    )
  if (sites)
    for (const site of sites)
      site.households!.serviceCoverage ??= h.serviceCoverage
  h.amenities = settleAmenities(b)
  if (sites)
    for (const site of sites) site.households!.amenities = settleAmenities(site)
  const shared = livingFactors(b)
  const local = sites?.map(livingFactors)
  function score(i: number, realized: number, purchasing: number) {
    groups[i].standard = livingScore(shared, realized, purchasing)
    // Purchasing power is pooled. Amenities and shortages remain local.
    if (sites && local)
      for (let j = 0; j < sites.length; j++)
        sites[j].households!.groups[i].standard = livingScore(
          local[j],
          realized,
          purchasing,
        )
  }
  if (wasm?.world) {
    const rows = [
      b.population,
      p.household,
      p.essentialPaid ?? 0,
      h.durableBought ?? 0,
      h.durableOrder ?? 0,
      price,
      tax,
      service,
      b.serviceDemand ?? 0,
      net,
      b.dividends ?? 0,
    ]
    for (const g of groups)
      rows.push(
        g.population,
        g.essential,
        g.optional,
        g.durableOrder ?? 0,
        g.serviceOrder ?? 0,
        g.savings,
      )
    for (const g of groups) rows.push(g.benefits)
    rows.push(
      floor,
      target,
      (h.aid ?? 0) + (b.insurance?.payouts ?? 0),
      l.unemployment,
      h.duration,
      h.hardship,
    )
    const header = rows.length
    const count = sites?.length ?? 0
    const limit = Math.floor((4096 - 39) / 24)
    const shares = count ? new Float64Array(24 * count) : undefined
    let out: Float64Array
    let start = 0
    do {
      rows.length = header
      const end = Math.min(count, start + limit)
      for (let j = start; j < end; j++) {
        const city = sites![j],
          jobs = city.labor!
        rows.push(
          city.population,
          jobs.payroll - jobs.incomeTax - city.insurance!.premiums,
          city.dividends ?? 0,
          city.plant!.household ?? 0,
        )
        for (const g of city.households!.groups) rows.push(g.population)
        for (const g of city.households!.groups) rows.push(g.savings)
      }
      out = wasm.world.run(31, rows, 39 + (end - start) * 24)
      shares?.set(out.subarray(39), start * 24)
      start = end
    } while (start < count)
    for (let i = 0; i < 4; i++) {
      const g = groups[i],
        offset = i * 8
      g.durableBought = out[offset]
      g.durables = (g.durables ?? 0) + g.durableBought
      g.spent = out[offset + 1]
      g.wages = out[offset + 2]
      g.support = out[offset + 3]
      g.dividends = out[offset + 4]
      g.savings = out[offset + 5]
      score(i, out[offset + 6], out[offset + 7])
    }
    h.realized = out[32]
    h.income = out[33]
    h.poverty = out[34]
    h.means = out[35]
    h.support = out[36]
    h.inequality = out[37]
    h.duration = out[38]
    h.hardship = l.unemployment
    return shares
  }
  let essential = terms?.[12] ?? 0,
    optional = terms?.[13] ?? 0,
    assets = terms?.[14] ?? 0
  if (!terms) {
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i]
      essential += g.essential
      optional += g.optional
      assets += g.population * assetWeights[i]
    }
  }
  // Deposits, dividends and partial service invoices are only known after
  // local businesses close. Cap the quoted bill against actual funds here.
  const charge = service === 0 ? 9 : service === b.serviceDemand ? 10 : 0
  const vitalPaid = Math.min(essential, p.essentialPaid ?? 0)
  const optionalPaid = Math.min(optional, Math.max(0, p.household - vitalPaid))
  const durables = Math.min(h.durableBought ?? 0, h.durableOrder ?? 0)
  const regular = Math.max(
    0,
    optional - (h.durableOrder ?? 0) * price - (b.serviceDemand ?? 0),
  )
  const regularPaid = Math.max(0, optionalPaid - durables * price - service)
  // Transfers within a family support dependants and unemployed members.
  const pool = net * 0.41
  const unemployed = groups[2].population
  const dependants = unemployed + groups[3].population
  const salaried = groups[0].population + groups[1].population
  let poverty = 0,
    variance = 0,
    mean = 0,
    power = 0
  h.realized = 0
  const received: number[] = []
  for (let i = 0; i < 4; i++) {
    const g = groups[i]
    const at = 18 + i * 11
    g.durableBought = terms ? terms[at + 6] : h.durableOrder
      ? (durables * (g.durableOrder ?? 0)) / h.durableOrder
      : 0
    g.durables = (g.durables ?? 0) + g.durableBought
    if (charge && terms) g.spent = Math.min(g.savings, terms[at + charge])
    else {
      const recurring = Math.max(
        0,
        g.optional - (g.durableOrder ?? 0) * price - (g.serviceOrder ?? 0),
      )
      const spent =
        tax *
        ((essential ? (g.essential * vitalPaid) / essential : 0) +
          (regular ? (recurring * regularPaid) / regular : 0) +
          (b.serviceDemand
            ? ((g.serviceOrder ?? 0) * service) / b.serviceDemand
            : 0) +
          g.durableBought * price)
      g.spent = Math.min(g.savings, spent)
    }
    if (terms && net === terms[11]) {
      g.wages = terms[at + 7]
      g.support = terms[at + 8]
    } else {
      g.wages =
        net *
        (salaried
          ? i === 0
            ? groups[1].population
              ? 0.62
              : 1
            : i === 1 && groups[1].population
              ? 0.38
              : 0
          : g.population / b.population)
      g.support =
        dependants && salaried
          ? i < 2
            ? -g.wages * 0.41
            : (pool * g.population) / dependants
          : 0
    }
    g.dividends = assets
      ? ((b.dividends ?? 0) * assetWeights[i] * g.population) / assets
      : 0
    const added = g.wages + g.support + g.dividends
    g.savings = Math.max(0, g.savings - g.spent + added)
    const income = g.population ? (added + g.benefits) / g.population : 0
    received.push(income)
    const share = g.population / b.population
    mean += share * income
    poverty += share * poorShare(income, floor)
    const purchasing = purchasingPower(income / desiredIncome)
    power += share * purchasing
    const realized = g.population
      ? unit(g.spent / (g.population * floor * tax))
      : 0
    h.realized += share * realized
    score(i, realized, purchasing)
  }
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < i; j++)
      variance +=
        Math.abs(received[i] - received[j]) *
        (groups[i].population / b.population) *
        (groups[j].population / b.population)
  h.income = power
  h.means = mean / floor
  h.support =
    ((h.aid ?? 0) + (b.insurance?.payouts ?? 0)) /
    Math.max(1, b.population) /
    floor
  h.inequality = mean ? unit(variance / mean) : 0
  h.poverty = poverty
  h.duration = terms && terms[5] === h.duration && terms[6] === h.hardship &&
    terms[15] === l.unemployment ? terms[16] : l.unemployment > 0
      ? Math.min(
          36,
          1 +
            h.duration *
              Math.min(0.95, l.unemployment / Math.max(0.001, h.hardship)),
        )
      : 0
  h.hardship = l.unemployment
}
