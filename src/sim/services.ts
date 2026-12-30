import { careWidth, person, populationSite, type PopulationPlan } from './monthlyPopulation'
import { withServiceRoutes } from './serviceRoutes'
import { remoteMarkets } from './clientServicesWasm'
import { engine } from '../wasm/engine'
import { allocateNetwork } from './serviceNetwork'
import { invalidateWorkplaces, operatingSites, type Workplace } from './workplaces'
import { retainContract } from './contractWork'
import {
  type Landscape,
  learnProcedures,
  specialistScope,
  throughput,
} from './serviceMethods'
import { systemScope, operatorPremium, toolsAt } from './workstations'
import { serviceProductivity } from './serviceProductivity'
import { localClients, remoteClients, type ClientFlow } from './clientServices'
import { clearOffices, remoteRate } from './businessOffice'
import { efficiencyGrade } from '../data/efficiency'
import { payLocals } from './invoices'
import { settleCash } from './business'
import { staffingRatio } from './automation'
import { medicalEfficiency } from './healthTech'
import { methodAutomation, equipmentRate } from './methods'
import { insuredShare } from './insurance'
import { payServiceEmployers, serviceStaff } from './servicePlots'
import { consumerIndex } from './cpi'
import { marketAccess } from './tradeAccess'
import type { Base, Business, World } from './types'

export const services = [
  '医療',
  '介護',
  '保育',
  '教育・職業訓練',
  '情報通信',
  '商業・生活支援',
  '旅客・観光',
  '金融・保険',
] as const
export type Service = (typeof services)[number]
export type ServiceMarket = Record<
  Service,
  {
    clients?: ClientFlow
    basic?: number
    quality?: number
    importedTraining?: number
    need: number
    orders: number
    capacity: number
    served: number
    waiting: number
    price: number
    remoteIn: number
    remoteOut: number
    remoteIncome: number
    exports?: number
    imports?: number
    remoteExpense?: number
  }
>
// Relative usefulness of one more equipment generation for each specialty.
// Quality costs staff time even if it raises the value of the appointment.
const qualityGain = [0.24, 0.12, 0.09, 0.28, 0.58, 0.19, 0.25, 0.29]
const weights = [0.22, 0.09, 0.05, 0.16, 0.11, 0.22, 0.09, 0.06]
export const standardServicePrices = weights.map((w) => 0.028 * w)
const unitPrice = Object.fromEntries(
  services.map((name, i) => [name, standardServicePrices[i]]),
)
const group = new Set<string>(services)
// Business order can differ from the order in which patients, trainees
// and other clients spend their budgets. Retain only the links, never the
// previous service offers, staffing or quality.
type Providers = (Workplace | undefined)[]
const providers = new WeakMap<readonly Workplace[], Providers>()
function serviceSites(b: Base) {
  const rows = operatingSites(b)
  let result = providers.get(rows)
  if (result) return result
  result = Array<Workplace | undefined>(services.length).fill(undefined)
  for (const row of rows)
    if (isService(row.name)) result[services.indexOf(row.name)] = row
  providers.set(rows, result)
  return result
}
// Opening pay per worker, before the first closing has set a wage.
const baseWage = 0.15
const visitsPerShift = Object.fromEntries(
  services.map((name) => [name, (baseWage / unitPrice[name]) * 1.29]),
)
// Local scratch for the three synchronous passes over household orders.
// A quote never retains its temporary weights or the prior market rows.
const bases = new Float64Array(services.length)
const scopes = new Float64Array(services.length)
const quotes: ServiceMarket[Service][] = []
// Share of revenue spent on supplies, and the margin that pays for renewal.
export const supplies = 0.12
const markup = 0.03
export function isService(name: string): name is Service {
  return group.has(name)
}
export function serviceAccess(b: Base, name: Service) {
  const x = b.serviceMarket?.[name]
  return x?.need ? Math.min(1, x.served / x.need) : 1
}
// Quantity coverage. Access to medicine and nursing is scored separately.
export function livingServices(b: Base) {
  if (!b.serviceMarket) return
  let need = 0,
    served = 0
  for (const name of services) {
    const m = b.serviceMarket[name]
    if (!m || !m.need) continue
    need += m.need
    served += Math.min(m.need, m.served)
  }
  if (!need) return
  return served / need
}
// Legacy service firms remain intact under their primary successor. New
// specialties bid for existing labor and cannot clone cash or equipment.
function migrate(b: Base, old: string, name: Service) {
  const shops = b.businesses,
    gear = b.equipment
  if (shops?.[old] && !shops[name]) {
    invalidateWorkplaces(shops)
    shops[name] = shops[old]
    delete shops[old]
  }
  if (gear?.[old] && !gear[name]) {
    if (shops) invalidateWorkplaces(shops)
    gear[name] = gear[old]
    delete gear[old]
  }
  const loan = b.institutions?.loan
  if (loan?.borrower === old) loan.borrower = name
  if (loan?.lender === old) loan.lender = name
}
export function prepareServices(b: Base) {
  if (!b.population || b.unmanned || b.status === 'abandoned') {
    b.serviceMarket = undefined
    return
  }
  if (!b.serviceMarket) {
    migrate(b, '医療・介護', '医療')
    migrate(b, '教育・情報通信', '教育・職業訓練')
  }
  const market = (b.serviceMarket ??= {} as ServiceMarket)
  const sites = serviceSites(b)
  const young = b.demography?.young ?? 0.31,
    elder = b.demography?.elder ?? 0.12
  const hardship = b.households?.hardship ?? 0
  const aspiration = b.households?.aspirations?.factor ?? 1
  const pop = b.population
  const cpi = consumerIndex(b) / 100
  bases[0] = 0.58 + elder * 3.5 + hardship * 0.3
  bases[1] = elder / 0.12
  bases[2] = young / 0.31
  bases[3] = bases[2] + (b.labor?.unemployment ?? 0) * 0.5
  bases[4] = aspiration * (1 + 0.22 * (methodAutomation(b, '情報通信', 1) - 1))
  bases[5] = aspiration
  bases[6] =
    (1 - hardship * 0.75) * aspiration * (b.households?.leisure ?? 1) +
    ((b.visitors ?? 0) * 8) / pop
  bases[7] = 1 + (b.institutions?.risk ?? 0)
  // Paid premium tiers compete for the same resources as ordinary orders.
  // Use a smooth willingness to pay beyond the basic service basket.
  const disposable = Math.max(
    0,
    (b.serviceDemand ?? 0) / Math.max(1e-9, pop * cpi * 0.022),
  )
  const takeUp = disposable / (disposable + 0.65)
  const diffusion = b.households?.spillover ?? 0
  const guarantee = insuredShare(b)
  const operating =
    (1 - b.damage) * (b.maintenancePaid ?? 1) * (b.stock.energy > 0 ? 1 : 0)
  const access = takeUp * operating
  const diffusionFactor = 0.55 + 0.45 * diffusion
  let total = 0,
    essential = 0
  for (let i = 0; i < services.length; i++) {
    const name = services[i]
    let m = market[name]
    if (!m) {
      m = market[name] = {
        need: 0,
        orders: 0,
        served: 0,
        capacity: NaN,
        waiting: 0,
        price: 0,
        remoteIn: NaN,
        remoteOut: NaN,
        remoteIncome: NaN,
        quality: undefined,
        basic: undefined,
        exports: undefined,
        imports: undefined,
        remoteExpense: undefined,
        importedTraining: undefined,
        clients: undefined,
      }
      m.capacity = m.remoteIn = m.remoteOut = m.remoteIncome = 0
    }
    quotes[i] = m
    const backlog = m.orders ? Math.max(0, 1 - m.served / m.orders) : 0
    const site = sites[i]
    const shop = site?.shop
    const wage = shop?.wage
    const gear = site ? site.gear : b.equipment?.[name]
    const automation = efficiencyGrade(gear?.levels.automation ?? 1)
    const field = i < 3 ? 'medicine' : 'navigation'
    const installed = gear?.levels
    const technique =
      i === 5 || i === 7 ? automation : (installed?.[field] ?? 1)
    const expansion = shop?.expansion ?? 0
    const proficiency =
      (0.6 * (technique - 1) + 0.4 * (automation - 1)) *
      diffusionFactor
    const upgrade =
      access *
      ((1 + qualityGain[i]) ** proficiency -
        1 +
        (0.35 * expansion) / (1 + expansion))
    // Above standard, networked systems support richer tasks. Older
    // systems need more staff time per ordinary visit (see visits).
    const tools = toolsAt(b, name, gear?.tools ?? null)
    // Qualification and equipment are fixed for all three demand passes.
    const capacity = throughput(b, name, tools, gear?.procedures ?? 1)
    const scopeGain = (scopes[i] = specialistScope(b, name, takeUp, capacity))
    m.quality =
      scopeGain * (1 + upgrade) * (1 + takeUp * (systemScope(tools) - 1))
    // Recover pay at normal staffing and the 12% spent on supplies. Goods
    // prices matter only through wages. Idle or missing staff do not count.
    // A site with no one of working age has no shifts to go by.
    const hours = shop?.hours || 40
    const seats = visits(b, name, m.quality, hours, gear, shop, tools, capacity)
    const scope = tools < 1 ? tools : m.quality
    const cost =
      (wage || baseWage * cpi * operatorPremium(b, name, scope, gear?.levels.automation ?? 1)) /
      seats /
      (1 - supplies)
    // Personal services cannot recruit remotely. A premium is only affordable
    // where there is disposable income and pay exceeds the indexed wage.
    const localPremium =
      name === '医療' ||
      name === '介護' ||
      name === '保育' ||
      name === '商業・生活支援' ||
      name === '旅客・観光'
        ? 0.1 *
          takeUp *
          Math.max(0, Math.min(2, (wage ?? 0) / (baseWage * cpi) - 1))
        : 0
    const price = cost * (1 + markup + 0.15 * backlog + localPremium)
    // Pay is known in advance, so nobody quotes below cost. Otherwise a
    // round of wage rises would leave every provider unable to pay it.
    m.price = m.price ? Math.max(cost, 0.8 * m.price + 0.2 * price) : price
    m.need = pop * bases[i]
    m.basic = m.need
    const residual = m.price * m.need * (i === 0 ? 1 - guarantee : 1)
    total += residual
    if (i < 3) essential += residual
  }
  // Protect basic appointments first, keeping part of the budget for education,
  // communication and other needs. Release surplus to the remaining basket.
  // Spend surplus on discretionary services only. Orders are constrained
  // by cash and by a finite appetite even when automated providers cut prices.
  if ((b.serviceDemand ?? 0) > total) {
    const surplus = (b.serviceDemand ?? 0) - total
    // Extra demand shifts toward affordable services with available places.
    // Baseline education, healthcare and child care are never substituted.
    let denominator = 0
    // Education expands into adult reskilling. Preserve the medical guarantee
    // and the baseline child and elder care caseloads.
    for (let i = 3; i < 8; i++) {
      const m = quotes[i]
      const availability = m.orders ? Math.min(1, m.served / m.orders) : 1
      const relative =
        (standardServicePrices[i] * cpi * (m.quality ?? 1)) / m.price
      // More specialised uses compete for the same discretionary balance.
      bases[i] =
        scopes[i] *
        weights[i] *
        bases[i] *
        Math.sqrt(relative) *
        (0.5 + 0.5 * availability)
      denominator += bases[i]
    }
    for (let i = 3; i < 8; i++) {
      const m = quotes[i]
      const requested =
        (surplus * bases[i]) / Math.max(1e-12, denominator * m.price)
      // Increasing marginal time cost: e + e² / scale = affordable units.
      // No fixed per-person quantity ceiling, even at high real incomes.
      const scale = pop * (i === 3 ? 1.4 : 3.8) * (m.quality ?? 1) * scopes[i]
      const extra =
        (2 * requested) / (1 + Math.sqrt(1 + (4 * requested) / scale))
      m.need += extra
      total += extra * m.price
    }
  }
  const budget = Math.min(total, Math.max(0, b.serviceDemand ?? 0))
  const priority = Math.min(essential, 0.68 * budget)
  const rest = total > priority ? (budget - priority) / (total - priority) : 0
  for (let i = 0; i < services.length; i++) {
    const m = quotes[i]
    const floor = i < 3 && essential ? priority / essential : 0
    const covered = i === 0 ? guarantee : 0
    m.orders = m.need * (covered + (1 - covered) * (floor + (1 - floor) * rest))
  }
}
// Standard visits one full-time worker delivers in a period.
function visits(
  b: Base,
  name: Service,
  quality: number,
  hours: number,
  gear = b.equipment?.[name],
  shop = b.businesses?.[name],
  tools = toolsAt(b, name, gear?.tools ?? null),
  capacity = throughput(b, name, tools, gear?.procedures ?? 1),
) {
  const labor = visitLabor(b, name, hours, gear, shop)
  return (
    (capacity *
      Math.min(1, tools) *
      serviceProductivity(shop?.serviceCoverage, gear?.tools) *
      (labor * (1 + (shop?.expansion ?? 0)) * (1 + 0.4 * (b.households?.spillover ?? 0)))) /
    Math.cbrt(quality)
  )
}
function visitLabor(
  b: Base, name: Service, hours: number, gear = b.equipment?.[name], shop = b.businesses?.[name],
) {
  const specialist =
    name === '医療' || name === '介護' ? 'medicine' : 'navigation'
  const skill = (gear?.levels[specialist] ?? 1) - 1
  const shift =
    (((visitsPerShift[name] * hours) / 40) *
      (name === '医療'
        ? 1 + 0.52 * medicalEfficiency(b)
        : 1 + 0.025 * skill)) /
    staffingRatio(name, gear?.levels.automation ?? 1)
  return shift * equipmentRate(gear) * (1 / (1 - (shop?.robots?.share ?? 0)))
}
// Retain paid foreign orders and staff for a limited share of new leads.
// Household remote income is tracked separately from corporate exports.
export function serviceOrders(
  m: ServiceMarket[Service],
  licenseLimit = Infinity,
) {
  // A purchase filled elsewhere is not another vacancy here. Keep local
  // and remote sales, plus only orders we could still fulfil ourselves.
  const c = m.clients
  const booked = m.orders * m.price + m.remoteIncome + (c?.sales ?? 0)
  if (!c) return booked
  const room = Math.max(0, licenseLimit - c.sales)
  const unfilled = Math.min(room, Math.max(0, c.budget - c.bought))
  const expected = booked + unfilled
  return (
    expected +
    Math.min(expected * 0.15, (c.inquiries ?? 0) * 0.25, room - unfilled)
  )
}
function licenseLimit(b: Base, name: Service) {
  if (name !== '教育・職業訓練') return Infinity
  return b.academy?.researchers ? (b.academy.spent ?? 0) : 0
}
export function serviceWork(
  b: Base,
  name: Service,
  reference: number,
  hours: number,
  site?: Workplace,
) {
  const m = b.serviceMarket?.[name]
  let demand = m ? serviceOrders(m, licenseLimit(b, name)) : 0
  if (
    m &&
    !b.openingContracts &&
    (name === '商業・生活支援' || name === '情報通信')
  ) {
    // Imported visits were filled elsewhere. Staff three quarters of outstanding
    // household orders per review, retaining paid exports and client work.
    demand = Math.max(
      0,
      demand - m.price * (m.remoteIn + 0.25 * Math.max(0, m.orders - m.served)),
    )
  }
  // Convert a physical caseload to local revenue using the same unit price
  // as orders. A change of prices alone cannot create capacity.
  const price = m?.price || (reference * unitPrice[name]) / baseWage
  const output = visitOutput(b, name, price, m?.quality ?? 1, hours, site)
  return { demand, output, wageBudget: output * (1 - supplies) }
}
function visitOutput(
  b: Base,
  name: Service,
  price: number,
  quality: number,
  hours: number,
  site?: Workplace,
) {
  return Math.max(
    1e-9,
    price * visits(b, name, quality, hours, site?.gear, site?.shop),
  )
}

// Quote only the three local services that precede network sales. Shared
// operators synchronize cash and assign their actual workers only at close.
export function prepareCare(
  b: Base, data: Float64Array, at: number, expansion: (shop: Business) => number,
) {
  const sites = serviceSites(b)
  for (let i = 0; i < 3; i++, at += careWidth) {
    const name = services[i], site = sites[i], x = site?.shop
    const m = b.serviceMarket![name]
    data[at] = m.need
    data[at + 1] = m.orders
    data[at + 2] = m.price
    if (!x || x.state === '閉鎖') continue
    const p = site?.plot ?? b.plots?.[name]
    if (p?.item === -1 && p.lots.length > 1) {
      const workers = x.workers ?? 0
      let onDuty = 0
      for (const lot of p.lots) {
        const e = lot.employer
        if (!lot.stopped && e)
          onDuty += (e.workers ?? 0) * (1 - (e.strike ?? 0)) * ((lot.weight ?? lot.units) / lot.units)
      }
      data[at + 3] = workers ? (onDuty * Math.min(workers, x.trainedLimit ?? Infinity)) / workers : 0
    } else data[at + 3] = serviceStaff(b, name, x, p)
    // Repairs affect procedures and equipment orders affect service volume.
    // Send the independent factors and read both changes in closing order.
    const gear = site?.gear ?? b.equipment?.[name]
    data[at + 10] = Math.min(1, toolsAt(b, name, gear?.tools ?? null))
    data[at + 11] = b.stock.energy > 0 ? (gear?.procedures ?? 1) - 1 : 0
    data[at + 12] = b.maintenancePaid ?? 1
    data[at + 13] = serviceProductivity(x.serviceCoverage, gear?.tools)
    data[at + 14] = visitLabor(b, name, x.hours ?? 40, gear, x)
    data[at + 15] = 1 + 0.4 * (b.households?.spillover ?? 0)
    data[at + 16] = Math.cbrt(m.quality ?? 1)
    data[at + 17] = expansion(x)
    data[at + 18] = x.expansion ?? 0
  }
}

function allocate(b: Base, plan?: PopulationPlan) {
  b.serviceSales = 0
  if (b.insurance) b.insurance.payouts = 0
  if (
    !b.serviceMarket ||
    b.unmanned ||
    b.status === 'abandoned' ||
    !b.labor ||
    !b.businesses
  ) {
    b.serviceMarket = undefined
    return
  }
  const sites = serviceSites(b)
  const row = plan && populationSite(plan, b, 2)
  let care = row === undefined ? undefined : plan!.data
  if (care && ((b.serviceDemand ?? 0) !== care[row! + 1] ||
      insuredShare(b) !== care[row! + 2] || b.damage !== care[row! + person + 66])) care = undefined
  for (let i = 0; i < services.length; i++) {
    const name = services[i], site = sites[i]
    const x = site?.shop, m = b.serviceMarket[name]
    let staff = 0, output = 0
    // Closed providers can still have incoming orders and insurance claims.
    if (x && x.state !== '閉鎖') {
      const price = m.price || (b.labor.reference * unitPrice[name]) / baseWage
      output = visitOutput(b, name, price, m.quality ?? 1, x.hours ?? 40, site)
      staff = serviceStaff(b, name, x, site?.plot)
    }
    if (care && i < 3) {
      const k = row! + 16 + careWidth * i
      if (m.need === care[k] && m.orders === care[k + 1] && m.price > 0 &&
          m.price === care[k + 2] && staff === care[k + 3] && output === care[k + 4]) {
        m.capacity = care[k + 5]
        m.served = care[k + 6]
        m.waiting = care[k + 7]
        b.serviceSales = care[k + 8]
        if (b.insurance) b.insurance.payouts = care[k + 9]
        m.remoteIn = m.remoteOut = m.remoteIncome = 0
        m.remoteExpense = m.imports = m.exports = 0
        continue
      }
      // One changed appointment changes the budget for all later visits.
      care = undefined
    }
    m.capacity = x && x.state !== '閉鎖' ? (staff * output * (1 - b.damage)) / m.price : 0
    // The treasury guarantees basic appointments first. Bill only care delivered.
    if (
      name === '情報通信' ||
      name === '金融・保険' ||
      name === '教育・職業訓練'
    )
      localClients(b, name)
    const insured = name === '医療' ? m.need * insuredShare(b) : 0
    m.served = Math.min(
      m.orders,
      m.capacity,
      insured +
        Math.max(
          0,
          (b.serviceDemand ?? 0) - b.serviceSales + (b.insurance?.payouts ?? 0),
        ) /
          m.price,
    )
    m.waiting = Math.max(0, m.need - m.served)
    if (insured && b.insurance)
      b.insurance.payouts = Math.min(m.served, insured) * m.price
    m.remoteIn = m.remoteOut = m.remoteIncome = 0
    m.remoteExpense = m.imports = m.exports = 0
    if (name === '教育・職業訓練') m.importedTraining = 0
    b.serviceSales += m.served * m.price
  }
}
// Match domestic network capacity once, never selling a connection twice.
export function networkServices(
  bases: Base[],
  w?: World,
  beforeClosing?: () => void,
  population?: Map<Base, PopulationPlan>,
) {
  if (engine?.world && w)
    return withServiceRoutes(w, () => clearNetwork(bases, w, beforeClosing))
  clearNetwork(bases, w, beforeClosing, population)
}
function clearNetwork(
  bases: Base[],
  w?: World,
  beforeClosing?: () => void,
  population?: Map<Base, PopulationPlan>,
) {
  const live = engine?.world
  if (live) {
    allocateNetwork(live, bases, w, services, (b, name, shared) => {
      const m = b.serviceMarket![name],
        x = b.businesses![name]
      if (!x || x.state === '閉鎖') return [-1, 0]
      const price = m.price || (b.labor!.reference * unitPrice[name]) / baseWage
      const output = visitOutput(b, name, price, m.quality ?? 1, x.hours ?? 40)
      return [shared ? 0 : serviceStaff(b, name, x), output]
    })
  } else allocateTS(bases, w, population)
  if (w) {
    if (live) remoteMarkets(live, w, bases)
    else {
      remoteClients(w, bases, '情報通信')
      remoteClients(w, bases, '金融・保険')
      remoteClients(w, bases, '教育・職業訓練')
    }
    clearOffices(w, bases, supplies, beforeClosing)
  }
}
function allocateTS(bases: Base[], w?: World, population?: Map<Base, PopulationPlan>) {
  const suppliers = new Map<string, Base[]>()
  for (const b of bases) {
    allocate(b, population?.get(b))
    const m = b.serviceMarket?.情報通信
    if (!m || m.capacity <= m.orders || b.blockade || b.stock.energy <= 0)
      continue
    const a = suppliers.get(b.ownerId)
    if (a) a.push(b)
    else suppliers.set(b.ownerId, [b])
  }
  for (const b of bases) {
    const m = b.serviceMarket?.情報通信,
      hosts = suppliers.get(b.ownerId)
    if (!m || !hosts || b.blockade || b.stock.energy <= 0) continue
    while (hosts.length && m.orders - m.served > 1e-6) {
      const host = hosts[hosts.length - 1]
      const server = host.serviceMarket!.情報通信
      const rate = w ? remoteRate(host, b, w.day) : 1
      const extra =
        Math.max(0, server.capacity - server.served - server.remoteOut) * rate
      const n = Math.min(extra, m.orders - m.served)
      // Time spent waiting for a reply cannot be sold again to foreign clients.
      server.capacity -= n / rate - n
      const amount = n * m.price
      server.remoteOut += n
      server.remoteIncome += amount
      m.served += n
      m.remoteIn += n
      m.remoteExpense! += amount
      m.waiting = Math.max(0, m.need - m.served)
      b.serviceSales! += amount
      if (extra <= n) hosts.pop()
    }
  }
  if (w) {
    for (const name of tradable) matchForeign(w, bases, name)
  }
}
const tradable = ['情報通信', '教育・職業訓練', '金融・保険'] as const

// Export only unused capacity. A provider with a lower relative unit cost
// wins first. Enough bandwidth for remote learning and cross-border insurance
// must already have been purchased by both endpoints.
function matchForeign(
  w: World,
  bases: Base[],
  name: (typeof tradable)[number],
) {
  const hosts: {
    base: Base
    ask: number
    valueCost: number
    available: number
  }[] = []
  const share = name === '情報通信' ? 0.8 : name === '金融・保険' ? 0.55 : 0.3
  for (const base of bases) {
    const m = base.serviceMarket?.[name]
    if (!m || base.blockade || base.stock.energy <= 0) continue
    const available = m.capacity - m.served - m.remoteOut
    if (available <= 1e-6) continue
    const network = name === '情報通信' ? 1 : serviceAccess(base, '情報通信')
    const payroll = base.businesses?.[name]?.payroll ?? 0
    const ask = Math.max(0.8 * m.price, payroll / m.capacity / 0.88)
    hosts.push({
      base,
      ask,
      valueCost: ask / (m.quality ?? 1),
      available: available * network,
    })
  }
  if (!hosts.length) return
  hosts.sort((a, b) => a.valueCost - b.valueCost)
  for (const b of bases) {
    const m = b.serviceMarket?.[name]
    if (!m || m.served >= m.orders || b.blockade || b.stock.energy <= 0)
      continue
    const network = name === '情報通信' ? 1 : serviceAccess(b, '情報通信')
    let need = Math.min(m.orders - m.served, m.orders * share * network)
    for (const host of hosts) {
      if (need <= 1e-6 || host.valueCost > m.price / (m.quality ?? 1)) break
      const x = host.base.serviceMarket![name]
      // A higher grade can cover more of the buyer's task, but contact
      // time cannot be compressed indefinitely. Pay only the reserved bill.
      const ratio = (x.quality ?? 1) / (m.quality ?? 1)
      const tasks = ratio <= 1 ? ratio : Math.min(1.5, Math.sqrt(ratio))
      if (host.ask > m.price * tasks) continue
      if (host.available <= 1e-6 || host.base.ownerId === b.ownerId) continue
      const access = marketAccess(w, host.base.ownerId, b.ownerId)
      if (access === '全面禁輸' || access === '経済制裁') continue
      const rate = remoteRate(host.base, b, w.day)
      const delivered = Math.min(host.available * rate * tasks, need)
      const n = delivered / tasks
      // Settle at the order price already reserved by the customer.
      const amount = delivered * m.price
      host.available -= n / rate
      x.capacity -= n / rate - n
      need -= delivered
      x.remoteOut += n
      x.remoteIncome += amount
      x.exports! += amount
      if (name === '教育・職業訓練') m.importedTraining! += n * (x.quality ?? 1)
      m.remoteIn += delivered
      m.served += delivered
      m.waiting = Math.max(0, m.need - m.served)
      m.remoteExpense! += amount
      m.imports! += amount
      b.serviceSales! += amount
    }
  }
}
export function serviceOutput(b: Base) {
  let revenue = b.serviceSales ?? 0
  if (b.serviceMarket)
    for (const name of tradable) {
      const m = b.serviceMarket[name]
      revenue +=
        (m.clients?.sales ?? 0) +
        m.remoteIncome -
        (m.remoteExpense ?? m.remoteIn * m.price)
    }
  return revenue
}
export function reviewServices(b: Base, planned = false, fields?: Landscape) {
  if (!planned) {
    prepareServices(b)
    allocate(b)
  }
  if (!b.serviceMarket || !b.businesses) return
  const sites = serviceSites(b)
  for (let i = 0; i < services.length; i++) {
    const name = services[i], site = sites[i], x = site?.shop
    if (!x || x.state === '閉鎖') continue
    const m = b.serviceMarket[name]
    const revenue =
      (m.served - m.remoteIn) * m.price +
      m.remoteIncome +
      (m.clients?.sales ?? 0)
    const demand = serviceOrders(m, licenseLimit(b, name))
    const cost =
      (x.payroll ?? 0) +
      supplies * revenue +
      (planned ? (x.clientCost ?? 0) : 0)
    x.capacity = Math.max(0.00001, Math.max(cost, demand) * 5)
    if (x.newHire) {
      x.reserves = 0
      x.newHire = undefined
    }
    x.revenue = revenue
    x.cost = cost
    // Technology transfer already has a funded supplier allowance. Only
    // licences sold to an actual customer can pay the research contractor.
    const research =
      name === '教育・職業訓練'
        ? retainContract(b, '受託研究', supplies * (m.clients?.sales ?? 0))
        : 0
    payLocals(b, supplies * revenue - research)
    x.profit = revenue - cost
    const plot = site.plot ?? b.plots?.[name]
    if (plot && plot.item === -1 && plot.lots.length > 1)
      payServiceEmployers(
        b,
        name,
        x,
        m.served - m.remoteIn + m.remoteOut + (m.clients?.supplied ?? 0),
        supplies,
        plot,
      )
    else settleCash(b, x)
    if (planned && m.capacity > 0)
      learnProcedures(
        b,
        name,
        (m.served - m.remoteIn + m.remoteOut) / m.capacity,
        fields?.[name],
        site,
      )
    x.losses = x.profit < 0 ? x.losses + 1 : 0
    x.rate = demand ? (x.losses >= 3 ? 0.8 : 1) : 0
    x.state = !demand ? '休止' : x.rate < 1 ? '減産' : '稼働'
    x.reason = !demand
      ? '家計の注文待ち'
      : x.losses >= 3
        ? '採算悪化でシフトを縮小'
        : revenue < 0.98 * demand
          ? '受注に対して人員不足'
          : '家計の注文に対応'
  }
}
