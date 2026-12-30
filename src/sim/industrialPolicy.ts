import type { prepareReview } from './monthlyReview'
import type { prepareInvoices } from './monthlyInvoices'
import type { ConstructionQuotes } from './monthlyConstruction'
import { factoryBuild } from './factoryBuild'
import { engine } from '../wasm/engine'
import {
  candidate,
  factoryReview,
  investDistrict,
  projectOrder,
} from './industrialPolicyWasm'
import { invalidateWorkplaces, operatingSites, workplaces } from './workplaces'
import { openOfficeBook } from './businessOffice'
import { repayMerchants } from './prepayments'
import { regionalBranches, type Branch, type RegionalRow } from './firmBranches'
import { fullOverhead } from './processing'
import { plantLines } from './pitLines'
import type { CargoForecast } from './monthlyCargo'
import { advanceCargo, repayCargo } from './credit'
import { dismiss } from './employment'
import { installment } from './construction'
import { record, resources, START_DAY } from './core'
import { bookBusiness, finishBusiness, settleBusiness } from './business'
import { installed } from './industry'
import { updateProductionCost } from './costing'
import { forfeit, sellOutput } from './sales'
import { basicServices } from './stability'
import { material } from './materialId'
import {
  buyMaterial,
  isDone,
  isRuin,
  jobUnits,
  siteUnits,
  standing,
} from './building'
import { materialBills, settleInvoices } from './invoices'
import {
  acquire,
  commission,
  expandPlant,
  fundEntry,
  fundOrders,
} from './investment'
import {
  factoryItems,
  factorySlots,
  factoryLayout,
  factorySites,
  factoryFor,
  firstFactory,
  firstPlant,
  hasLand,
  landUsed,
  plantSize,
  registerFactories,
  kiln,
} from './factories'
import {
  normal,
  operatingAnchor,
  stockPressure,
  products,
  productionRestriction,
  processRecipe,
  siteRestriction,
  type ProductionLine,
} from './products'
import { materialOrders } from './facilities'
import type { Base, Business, Faction, FactoryProject, World } from './types'

export function reviewRecovery(w: World, f: Faction, homes: Base[]) {
  const idle = w.day - (f.lastFreightDay ?? f.founded)
  const eligible =
    homes.some((b) => b.kind === 'colony' && b.status !== 'abandoned') &&
    homes.some((b) => b.facilities[5] && b.status !== 'abandoned')
  const active = eligible && (idle >= 180 || (!!f.recovering && idle >= 30))
  if (active !== !!f.recovering) {
    record(
      w,
      'development',
      f.name +
        (active
          ? 'が物流復旧のため造船部材の生産を優先'
          : 'が造船部材の優先配分を終了'),
      [f.id],
    )
  }
  f.recovering = active
  for (const b of homes) b.recovery = active
}
// Refit only the surviving share of the old line. Current demand still
// limits sales, whether the previous owner exported or sold locally.
function refitCapacity(b: Base, i: number, share: number) {
  const shop = b.businesses?.[factoryFor(i)!]
  return Math.max(installed(b) * normal[i], share * (shop?.recentOutput ?? 0))
}
// Use the same overhead as the operating accounts. A shortage can raise
// the quote without attracting enough monthly sales to keep a line open.
function coversOverhead(b: Base, i: number, cost: number, share: number) {
  const p = b.plant!
  const scale = installed(b)
  // Once local production refills the bins, the next unit replaces
  // locally made stock. Do not extrapolate the shortage or import freight.
  const normalPrice =
    operatingAnchor(products[i].price, cost, cost) * stockPressure(1, 0)
  const price = Math.min(p.price[i] - (p.freight?.[i] ?? 0), normalPrice)
  // Count actual use and orders first. Stock-outs hide some demand, so
  // test the unproven part at the pilot fraction used for input bids.
  const forecast = p.forecast?.[i] ?? 0
  const observed =
    (p.useTrend?.[i] ?? 0) +
    (b.supplyOrders?.[i] ?? 0) +
    (p.inquiries?.[i] ?? 0)
  const sales = Math.min(
    refitCapacity(b, i, share),
    forecast,
    observed + 0.15 * Math.max(0, forecast - observed),
  )
  return sales * (price - cost) >= fullOverhead(scale, i)
}
// While the sites already open wait for material, nobody starts a new building.
// Repairing an empty one takes far less and can still go ahead.
function choose(b: Base, f: Faction, day: number, repairs = false) {
  const planned = b.factoryProjects ?? []
  // A robotic mine first secures its power and starts to export.
  if (b.kit && b.unmanned && !basicServices(b)) return
  if (b.kit && !b.factories!.includes(kiln))
    return planned.length || repairs ? undefined : design(b, kiln)
  const p = b.plant!
  let best = 0,
    choice = ''
  // Mines use no plots. All later candidates need a free plot, and the
  // winner is added only after this pass, so the land test is shared.
  const live = engine?.world
  const rows = live && [Number(b.id.slice(1)), Number(!!b.recovery), -1]
  const plants = factoryLayout(b)
  const limit =
    landUsed(b, planned, plants.lots) < factorySlots(b, f) ? products.length : firstFactory
  for (let i = firstPlant; i < limit; i++) {
    const name = factoryFor(i)!
    if (
      plants.installed[i] ||
      planned.some((project) => project.name === name) ||
      siteRestriction(b, f, i) ||
      (repairs && !standing(b.businesses?.[name], day))
    )
      continue
    const recipe = processRecipe(b, i)
    let ready = 0
    for (const [j] of recipe)
      if (j < 5 ? b.stock[resources[j]] > 0 : p.stock[j] > 0) ready++
    const inputs = ready / recipe.length
    if (rows) {
      candidate(rows, b, f, day, i, recipe, inputs)
      continue
    }
    const scarcity = Math.max(0, 1 - p.stock[i] / Math.max(1e-6, p.target[i]))
    const demand = p.target[i] > 0 || p.used[i] > 0 ? 1 : 0.2
    const closed = b.businesses?.[name]?.closedDay
    // Quoting also posts the cost, so ask only when a decision needs it.
    let quoted: number | undefined
    const cost = () => (quoted ??= updateProductionCost(b, f, i))
    const prospect = p.prospects?.[i]
    const exportMargin = prospect
      ? prospect.volume * (prospect.price - cost()) -
        fullOverhead(installed(b), i)
      : 0
    const abroad = exportMargin > 0
    // A temporary shortage cannot shorten the twelve-period wait.
    if (
      closed !== undefined &&
      (day - closed < 360 ||
        (!scarcity && !abroad) ||
        inputs < 1 ||
        (!p.target[i] && !abroad) ||
        Math.max(p.price[i], abroad ? prospect!.price : 0) < cost() * 1.1 ||
        (!abroad &&
          !(b.recovery && i >= 34 && i <= 36) &&
          !coversOverhead(b, i, cost(), standing(b.businesses?.[name], day))))
    )
      continue
    // Import-only ingredients must have arrived at least once. Local
    // extraction or an existing supplier can back the first start-up order.
    if (
      inputs < 1 &&
      recipe.some(
        ([j]) =>
          j >= 5 &&
          !p.stock[j] &&
          !p.made[j] &&
          (j >= firstFactory || productionRestriction(b, f, j)),
      )
    )
      continue
    // Spread a small export opportunity over the whole line. A very high
    // price for a handful of units must not crowd out local production.
    const exportPrice = abroad
      ? cost() + exportMargin / (installed(b) * normal[i])
      : 0
    const expected = Math.max(p.price[i], exportPrice) / Math.max(0.001, cost())
    if (expected < 1.04 && !(b.recovery && i >= 34 && i <= 36)) continue
    if (!abroad && demand < 1 && expected < 1.2) continue
    const score =
      (1 + ((Number(b.id.slice(1)) * 17 + i * 13) % 23) / 50) *
        (abroad ? 1 : demand) *
        (0.3 + inputs) *
        (1 + scarcity) *
        Math.min(4, expected) +
      (b.recovery && i >= 34 && i <= 36 ? 6 : 0)
    if (score > best) {
      best = score
      choice = name
    }
  }
  if (live && rows && rows.length > 3) {
    const selected = live.ledger(146, rows.length, (data) => data.set(rows))[2]
    choice = factoryFor(selected) ?? ''
  }
  if (!choice) return
  const project: FactoryProject = design(b, choice)
  // Refitting an empty building takes a quarter of the time of a new one.
  const share = standing(b.businesses?.[choice], day)
  if (share) {
    project.standing = share
    project.months = Math.ceil(project.months * (1 - 0.75 * share))
  }
  return project
}
// Expected monthly margin on the sales open to a new plant.
function earnings(b: Base, f: Faction, project: FactoryProject) {
  const p = b.plant!,
    i = factoryItems(project.name)[0]
  const sales = Math.min(
    refitCapacity(b, i, project.standing ?? 0),
    p.forecast?.[i] ?? 0,
  )
  const cost = updateProductionCost(b, f, i)
  const local = sales * (p.price[i] - cost)
  const abroad = p.prospects?.[i]
  return abroad
    ? Math.max(
        local,
        abroad.volume * (abroad.price - cost) - fullOverhead(installed(b), i),
      )
    : local
}
// Banks want the building paid back out of the sales the plant can expect
// here, within the ten years for which they lend. Other plants depend on
// shareholders and public works.
function bankable(b: Base, f: Faction, project: FactoryProject) {
  if (engine?.world) return projectOrder(engine.world, b, f, [project]).bankable
  return (
    120 * earnings(b, f, project) >=
    siteUnits(project) * b.plant!.price[material]
  )
}
export function design(b: Base, name: string) {
  // A larger line costs more, and so does a site that is already built up.
  const scale = plantSize(name) * (1 + landUsed(b) * 0.12)
  const cost = {
    metal: b.reserves.metal * 0.12 * scale,
    energy: b.reserves.energy * 0.075 * scale,
    water: b.reserves.water * 0.02 * scale,
    fuel: b.reserves.fuel * 0.03 * scale,
    food: 0,
  }
  return { name, months: Math.ceil(12 * scale), progress: 0, cost }
}
export function factoryDelay(
  b: Base,
  f: Faction,
  project?: FactoryProject,
): string | undefined {
  if (b.status === 'abandoned') return '放棄された拠点'
  if (b.blockade) return '封鎖中'
  if ((b.maintenancePaid ?? 1) < 1) return '施設の維持費が不足'
  if (b.damage > 0.25) return '施設の修復を優先'
  if (
    b.unrest >= 65 ||
    b.status === 'declining' ||
    (!b.unmanned &&
      b.kind === 'colony' &&
      b.status !== 'stable' &&
      !(b.kit && !b.factories?.includes(kiln)))
  )
    return '拠点の安定化待ち'
  if (project && !hasLand(b, f, project.name)) return '工場の建設枠が不足'
  if (project && b.plant && !b.kit && !(b.plant.stock[material] > 0))
    return '建材の入荷待ち'
}
// Ruins are cleared away together with their books.
export function clearRuins(b: Base, day: number) {
  const books = b.businesses
  if (!books) return
  for (const { name, shop, items } of workplaces(books))
    if (
      isRuin(shop, day) &&
      items[0] >= firstPlant &&
      !b.factoryProjects?.some((project) => project.name === name)
    ) {
      // The port paid the customer at refund time. Only write down the
      // remaining claim here, even if the merchant office is now closed.
      const due = shop.merchantDue ?? 0
      if (due > 0) b.merchantRefundLoss = (b.merchantRefundLoss ?? 0) + due
      invalidateWorkplaces(books)
      delete books[name]
    }
}
export function developFactories(w: World, b: Base, f: Faction) {
  clearRuins(b, w.day)
  registerFactories(b, f)
  if (!b.plant || factoryDelay(b, f)) return
  const projects = (b.factoryProjects ??= [])
  // Investors sign up one new plant a month, as long as the port can supply
  // the sites already open.
  const short =
    projects.length > 0 && b.plant.stock[material] < materialOrders(b)
  const project: FactoryProject | undefined = choose(b, f, w.day, short)
  if (!project) return
  project.units = jobUnits(project)
  if (!bankable(b, f, project)) project.unbanked = true
  fundEntry(b, project)
  projects.push(project)
}
function projectQueue(b: Base, f: Faction, projects: FactoryProject[]) {
  const bid = new Map<FactoryProject, number>()
  for (const x of projects) {
    const left = siteUnits(x) * (1 - x.progress / x.months)
    bid.set(x, earnings(b, f, x) / Math.max(1e-9, left))
  }
  return projects.slice().sort((x, y) => bid.get(y)! - bid.get(x)!)
}
export function buildFactory(w: World, b: Base, f: Faction, quotes?: ConstructionQuotes) {
  const projects = b.factoryProjects
  if (!projects?.length || !b.plant) return
  // The site that earns most on the material it still needs outbids the others.
  if (engine?.world) return factoryBuild(engine.world, w, b, f, projects)
  const queue = projectQueue(b, f, projects)
  for (const project of queue) {
    if (factoryDelay(b, f, project)) continue
    const { name, months } = project
    const quote = quotes?.quote(project)
    const work = quote?.[0] ?? installment(b, months, project.progress)
    project.progress +=
      work *
      buyMaterial(
        w,
        b,
        f,
        { factory: name },
        quote?.[1] ?? (siteUnits(project) * work) / months,
        quotes?.contribute,
      )
    if (!isDone(project.progress, months)) continue
    b.factories!.push(name)
    commission(w, b, f, project)
    projects.splice(projects.indexOf(project), 1)
    record(
      w,
      'development',
      b.name +
        'で' +
        name +
        (project.standing ? 'が再開' : 'が完成') +
        (project.investor ? '（' + project.investor + 'が出資）' : ''),
      [f.id, b.id],
      b.bodyId,
    )
  }
}

type Sales = ReturnType<typeof sellOutput>
export type Review = {
  name: string
  business: Business
  branches: Branch[] | undefined
  regional: RegionalRow | undefined
  sales: Sales
  unit: number
  profit: number
  opportunity: boolean
  critical: boolean
  wanted: boolean
  active: boolean
}

// A base reviews its factories back to front. Defer the same sequence
// as one unit, retaining each sales record until its cargo is repaid.
// Never share an array between two reviews that are still pending.
const completed = new WeakMap<Base, Review[]>()

function finishFactory(
  b: Base,
  f: Faction,
  names: string[],
  k: number,
  name: string,
  business: Business,
  branches: Branch[] | undefined,
  sales: Sales,
  cargo?: CargoForecast,
) {
  if (branches) {
    for (let j = 0; j < branches.length; j++) {
      const { site, shop } = branches[j]
      if (shop.merchantDue) repayMerchants(site, shop, business)
    }
  } else repayMerchants(b, business, business)
  if (sales.receipts)
    for (const [site, received] of sales.receipts)
      repayCargo(site, f, name, business, received, cargo?.repay)
  if (business.state === '閉鎖') {
    names.splice(k, 1)
    forfeit(b, factoryItems(name))
    business.inventory = 0
  }
}

function finishReviews(
  w: World,
  b: Base,
  f: Faction,
  names: string[],
  rows: Review[],
  plan?: ReturnType<typeof prepareReview>,
  cargo?: CargoForecast,
) {
  for (let k = rows.length - 1; k >= 0; k--) {
    const r = rows[k]
    if (r.active && !plan?.accounts.settle(w, k, r))
      finishBusiness(
        w,
        b,
        r.name,
        r.business,
        r.profit,
        r.unit,
        r.opportunity,
        r.critical,
        r.sales,
        true,
        r.wanted,
        r.regional,
      )
    finishFactory(b, f, names, k, r.name, r.business, r.branches, r.sales, cargo)
  }
  completed.set(b, rows)
}

// The resident auction still settles its own jobs in one Wasm batch.
function scheduleRepayment(
  pending: Array<() => void>,
  b: Base,
  f: Faction,
  names: string[],
  k: number,
  name: string,
  business: Business,
  branches: Branch[] | undefined,
  sales: Sales,
) {
  pending.push(() =>
    finishFactory(b, f, names, k, name, business, branches, sales),
  )
}

function allowedSite(branches: Branch[], f: Faction, i: number) {
  for (let j = 0; j < branches.length; j++)
    if (!siteRestriction(branches[j].site, f, i)) return true
  return false
}

// Returns the material bills as they stand after the review, for the closings
// that follow in the same month. A buyout changes one plant's share of upkeep.
export function reviewFactories(
  w: World,
  b: Base,
  f: Faction,
  pending?: Array<() => void>,
  regionalBills?: Record<string, number>,
  byItem?: Float64Array,
  factories?: (RegionalRow | undefined)[],
  plan?: ReturnType<typeof prepareReview>,
  invoices?: ReturnType<typeof prepareInvoices>,
  cargo = plan?.accounts.cargo,
) {
  const p = b.plant!,
    names = b.factories!
  if (pending && !regionalBills) openOfficeBook(b)
  const layout = factoryLayout(b)
  const bills = regionalBills ?? (byItem && invoices?.bills(b, byItem)) ?? materialBills(b, byItem, layout)
  const reports = engine?.world && factoryReview(engine.world, b, f, names)
  let resold = false
  const rows =
    pending && !engine?.world && names.length
      ? (completed.get(b) ?? [])
      : undefined
  if (rows) {
    completed.delete(b)
    rows.length = names.length
    pending!.push(() => finishReviews(w, b, f, names, rows, plan, cargo))
  }
  // Factory order decides which shop can be bought out first. Resolve its
  // live account once and carry it through payroll, sales and settlement.
  const scaleAtSite = installed(b)
  const register = regionalBranches(b)
  const producers = factorySites(operatingSites(b))
  let idle: ProductionLine | undefined
  for (let k = names.length - 1; k >= 0; k--) {
    const name = names[k]
    const item = layout.items[k]
    const regional = item >= firstPlant ? factories?.[item] : undefined
    const workplace = regional ?? (item >= firstPlant ? producers[item] : undefined)
    const branches = regional?.branches ?? register?.[name]
    const live = reports?.[k]
    let scale = regional?.scale ?? scaleAtSite
    if (branches && !live && !regional) {
      scale = 0
      for (let j = 0; j < branches.length; j++)
        scale += installed(branches[j].site)
    }
    const shop = workplace?.shop ?? b.businesses?.[name]
    const rate = shop?.rate ?? 1
    const items = workplace?.items ?? factoryItems(name)
    const sales =
      plan?.accounts.sell(k, name, item, branches, shop, rows?.[k]?.sales) ??
      sellOutput(
        b, name, items, branches ?? null, rows?.[k]?.sales, workplace, regional?.split,
      )
    const report = live ?? plan?.report(k, item, scale, shop, workplace, branches)
    const lines = report ? 0 : plantLines(b, shop)
    let fixed = 0,
      materials = 0,
      batch = 0,
      wanted = false,
      opportunity = false,
      critical = false
    if (report) {
      fixed = report.fixed
      materials = report.materials
      batch = report.batch
      wanted = report.wanted
      critical = report.critical
      // Refresh idle costs after liquidating this plant's inventory.
      if (!rate && report.allowed) {
        if (!live) {
          const recipe = processRecipe(b, item, workplace)
          idle ??= { shop, gear: undefined, recipe }
          idle.shop = shop
          idle.gear = workplace ? workplace.gear : b.equipment?.[name]
          idle.recipe = recipe
        }
        const cost = updateProductionCost(b, f, items[0], live ? undefined : idle)
        opportunity = report.opportunity && p.price[items[0]] > cost * 1.1
      }
    } else
      for (let j = 0; j < items.length; j++) {
        const i = items[j]
        fixed += fullOverhead(scale, i, lines)
        const stock = p.stock[i],
          target = p.target[i]
        // No new order or batch can require financing here. An idle
        // line must still post its cost if its site remains eligible.
        if (rate && target <= stock && p.made[i] === 0) continue
        if (branches
          ? !allowedSite(branches, f, i)
          : siteRestriction(b, f, i, workplace?.gear?.levels))
          continue
        // An idle line needs a fresh quote even with a full store. Reuse
        // the same recipe for its restart check and its order for inputs.
        const recipe = processRecipe(b, i, workplace)
        let cost: number
        if (rate) cost = p.productionCost![i]
        else {
          idle ??= { shop, gear: undefined, recipe }
          idle.shop = shop
          idle.gear = workplace ? workplace.gear : b.equipment?.[name]
          idle.recipe = recipe
          cost = updateProductionCost(b, f, i, idle)
          if (target <= stock) continue
        }
        let inputs = 0
        let supplied = true
        for (let r = 0; r < recipe.length; r++) {
          const part = recipe[r]
          inputs += part[1] * p.price[part[0]]
          if (!rate && !(p.stock[part[0]] > 0)) supplied = false
        }
        if (target > stock && p.price[i] > inputs * 1.05) {
          wanted = true
          materials +=
            inputs * Math.min(scale * lines * normal[i], target - stock)
          // Automated lines take in more than the size of the town suggests.
          batch +=
            inputs *
            Math.min(
              Math.max(scale * normal[i], p.available?.[i] ?? 0),
              target - stock,
            )
        }
        // The bill for what this month's output took in is still to be paid.
        batch += inputs * p.made[i]
        if (
          !rate &&
          target > stock &&
          p.price[i] > cost * 1.1 &&
          b.stock.energy > 0 &&
          b.damage < 0.65 &&
          supplied
        )
          opportunity = true
        if (b.recovery && i >= 34 && i <= 36 && target > stock) critical = true
      }
    if (opportunity && shop && acquire(w, b, name, shop)) resold = true
    if (shop && branches) {
      // Banks take collateral against the cargo of the actual shipping port.
      let advanced = 0
      for (let j = 0; j < branches.length; j++) {
        const { site, shop: branch, weight } = branches[j]
        const before = branch.reserves
        if (!sales.receipts?.has(site)) {
          const bill = rate ? batch * weight : 0
          if (!cargo?.(site, f, name, branch, item, bill))
            advanceCargo(site, f, name, branch, bill, 1, undefined, items)
        }
        shop.reserves += branch.reserves - before
        advanced += branch.advanced ?? 0
      }
      shop.advanced = advanced || undefined
    } else if (shop && !sales.receipts) {
      const bill = rate ? batch : 0
      if (!cargo?.(b, f, name, shop, item, bill))
        advanceCargo(b, f, name, shop, bill, 1, workplace)
    }
    if (shop && shop.state !== '閉鎖' && (rate ? wanted : opportunity))
      fundOrders(w, b, f, name, shop, materials)
    const overhead = report?.overhead ?? fixed * (0.3 + 0.7 * rate)
    const booked = sales.cost + overhead
    const product = items[0]
    const manufacturing =
      product >= firstFactory && product !== 17 && product !== material
    const goods = byItem && item >= firstPlant ? byItem[item] : bills[name]
    const profit = plan?.accounts.profit(
      k, item, shop, goods, overhead, sales, branches, name, !!pending,
    ) ?? (
      sales.revenue -
      booked -
      (shop && shop.state !== '閉鎖'
        ? settleInvoices(
            b,
            goods,
            booked,
            sales.stockChange,
            shop.payroll ?? 0,
            pending && manufacturing && !b.unmanned ? overhead : 0,
            branches,
            name,
          )
        : 0)
    )
    if (rows) {
      const unit = Math.max(0.000001, fixed)
      const business = bookBusiness(b, name, profit, unit, sales, shop)
      business.cost = sales.revenue - profit
      const active = business.state !== '閉鎖'
      const previous = rows[k]
      if (previous) {
        previous.name = name
        previous.business = business
        previous.branches = branches
        previous.regional = regional
        previous.unit = unit
        previous.profit = profit
        previous.opportunity = opportunity
        previous.critical = critical
        previous.wanted = wanted
        previous.active = active
      } else {
        rows[k] = {
          name,
          business,
          branches,
          regional,
          sales,
          unit,
          profit,
          opportunity,
          critical,
          wanted,
          active,
        }
      }
    } else {
      const business = settleBusiness(
        w,
        b,
        name,
        profit,
        fixed,
        opportunity,
        critical,
        sales,
        pending,
        wanted,
      )
      business.cost = sales.revenue - profit
      if (pending)
        scheduleRepayment(
          pending,
          b,
          f,
          names,
          k,
          name,
          business,
          branches,
          sales,
        )
      else finishFactory(b, f, names, k, name, business, branches, sales)
    }
  }
  if (!pending) {
    reinvest(w, b, f)
    return
  }
  if (regionalBills) return bills
  pending.push(() => reinvest(w, b, f))
  return resold ? materialBills(b, byItem) : bills
}
export function reinvestRegion(w: World, sites: Base[], f: Faction) {
  if ((w.day - START_DAY) % 90 !== 0) return
  if (engine?.world) {
    for (const { b, idle } of investDistrict(engine.world, sites))
      convertPlant(w, b, f, idle)
  } else for (const b of sites) reinvestSite(w, b, f)
}

export function reinvest(w: World, b: Base, f: Faction) {
  if ((w.day - START_DAY) % 90 !== 0) return
  if (engine?.world) return reinvestRegion(w, [b], f)
  reinvestSite(w, b, f)
}

function reinvestSite(w: World, b: Base, f: Faction) {
  expandPlant(b)
  const names = b.factories!
  if (!names.length || b.blockade || b.damage > 0.25) return
  const idle = names.find((name) => {
    const x = b.businesses![name]
    return x.state === '休止' && x.losses >= 12 && !x.arrears && x.reserves > 0
  })
  if (idle) convertPlant(w, b, f, idle)
}

// Convert a persistently idle private plant to a viable alternative.
// Its floor space is reused, but conversion still consumes installments.
function convertPlant(w: World, b: Base, f: Faction, idle: string) {
  const names = b.factories!
  const project: FactoryProject | undefined = choose(b, f, w.day)
  if (!project) return
  const old = b.businesses![idle]
  names.splice(names.indexOf(idle), 1)
  dismiss(b, old)
  old.state = '閉鎖'
  old.closedDay = w.day
  old.converted = true
  old.reason = project.name + 'へ業種転換'
  project.investor = idle
  project.investment = old.reserves
  old.reserves = 0
  project.months = Math.ceil(project.months * 0.65)
  for (const r of resources) project.cost[r] *= 0.65
  ;(b.factoryProjects ??= []).push(project)
  record(
    w,
    'development',
    b.name + 'の' + idle + 'が' + old.reason,
    [b.ownerId, b.id],
    b.bodyId,
  )
}
