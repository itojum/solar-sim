import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { engine } from '../wasm/engine'
import { goodsJobs, settleBooks } from './goodsPayWasm'
import { Action, basicAction, decisionReason, nextRate } from './firmDecisions'
import { regionalBranches, firmDecisions } from './firmBranches'
import { farmTrial } from './farmTrial'
import { invalidateWorkplaces } from './workplaces'
import { chargeHomes, materialBills, settleInvoices } from './invoices'
import { recordSales, sellOutput } from './sales'
import { basicItems } from './basicCatalog'
import { resources } from './core'
import { material } from './materialId'
import { refresh } from './economy'
import { equipmentUpkeep, maintenanceUnits } from './facilities'
import { settleGoods } from './goodsPayroll'
import { allocateSubsidies } from './subsidies'
import { layOutBusiness } from './shapes'
import type { Base, Business, Faction, World } from './types'

// Compare receipts including actual grants with costs for every resource.
function mandateFor(x: Business) {
  if (x.grant?.rate !== 1) return Action.none
  if (x.grant.reason === '臨時公営' && (x.utility?.requirement ?? 0) > 0)
    return Action.public
  return x.grant.reason === '待機' ? Action.standby : Action.mandate
}

function schedule(x: Business, infrastructure: boolean, opportunity: boolean) {
  const net = branchFacts.profit(x) + (x.subsidy ?? 0)
  const losses = branchFacts.setLosses(x, net < 0 ? branchFacts.losses(x) + 1 : 0)
  const action = basicAction(x.rate, net, losses, x.reserves, infrastructure,
    opportunity, x.arrears ?? 0, mandateFor(x))
  x.rate = nextRate(x.rate, action, x.utility?.minimumRate)
  x.reason = decisionReason(action, x.reason, x.grant?.reason)
  jobFields.setState(x, x.rate === 1 ? '稼働' : x.rate ? '減産' : '休止')
}

// Public-service support is posted separately from revenue and capped by
// the cost of the service. Count it once in the national budget.
export function reviewBasics(
  w: World,
  b: Base,
  f: Faction,
  deferred = false,
  posted?: Record<string, number>,
) {
  b.subsidy = 0
  const p = b.plant
  if (!p || b.status === 'abandoned') return
  const books = (b.businesses ??= {})
  const plans = firmDecisions(b)
  const bills = posted ?? materialBills(b)
  chargeHomes(b, bills)
  let paid = 0
  if (b.maintenance)
    for (let i = 0; i < resources.length; i++)
      paid += b.maintenance[resources[i]] * (p.unitCost?.[i] ?? p.price[i])
  const perUnit =
    (paid * (b.maintenancePaid ?? 1) +
      (b.repairs?.used ?? 0) * p.price[material]) /
    Math.max(1e-6, maintenanceUnits(b))
  for (let j = 0; j < b.facilities.length; j++) {
    const site = b.facilities[j]
    if (j === 5 || !site) continue // Dry docks have their own order ledger.
    const name = site.type
    if (!site.level) {
      if (books[name]) {
        invalidateWorkplaces(books)
        delete books[name]
      }
      continue
    }
    const inputs = basicItems(name)
    const infrastructure = inputs.length === 0
    const allocated = perUnit * equipmentUpkeep(b, j, plans ?? null)
    const sales = sellOutput(b, name, inputs)
    const revenue = sales.revenue
    const cost =
      sales.cost +
      allocated * (infrastructure ? 1 : 0.3) +
      (j === 3 ? (p.nutrientBill ?? 0) : 0)
    const unit = Math.max(0.000001, allocated + cost * 0.025)
    if (!books[name]) invalidateWorkplaces(books)
    const x: Business = (books[name] ??= layOutBusiness({
      state: '稼働',
      rate: 1,
      profit: 0,
      reserves: 12 * unit,
      losses: 0,
      reason: '',
    }))
    // An explicit decommissioning is not an economic pause.
    if (jobFields.state(x) === '閉鎖') continue
    const id = plans?.ids[name]
    const payroll = id === undefined ? (jobFields.payroll(x) ?? 0) : plans!.columns.payroll[id]
    recordSales(x, sales)
    const totalCost = branchFacts.setCost(
      x,
      cost +
        settleInvoices(b, bills[name], cost, sales.stockChange, payroll),
    )
    const profit = revenue - totalCost
    if (id !== undefined) plans!.columns.profit[id] = profit
    else branchFacts.setProfit(x, profit)
    if (x.newHire) {
      x.reserves = unit * 12 + 3 * payroll
      x.newHire = undefined
    }
    branchFacts.setCapacity(x, 36 * unit + 3 * payroll)
    x.subsidy = 0
  }
  if (!deferred) {
    allocateSubsidies(w, [b])
    settleBasics(b, f)
  }
}

function basicJobs(b: Base) {
  const bills = []
  for (const [item, facility] of b.facilities.entries()) {
    if (!facility?.level || item === 5) continue
    const name = facility.type,
      x = b.businesses?.[name]
    if (!x || jobFields.state(x) === '閉鎖') continue
    const trial = item === 3 && !x.rate ? (farmTrial(b) ?? 0) : 0
    bills.push({
      b,
      name,
      x,
      basic: { item, infrastructure: !basicItems(name).length, trial },
    })
  }
  return bills
}

// A regional close posts the same firms to their local registers after
// factory proceeds and basic services have both been settled.
const settled = new WeakSet<Base>()
export function finishGoods(
  pending: Array<() => void>,
  markets: Base[],
  singles: Base[],
) {
  const live = engine!.world!
  const orders = []
  for (const finish of pending) {
    const job = goodsJobs.get(finish)
    if (job) orders.push(job)
  }
  const regions = markets.filter((b) => regionalBranches(b))
  for (const market of regions) orders.push(...basicJobs(market))
  settleBooks(live, orders)
  for (const b of regions) settled.add(b)
  try {
    for (const finish of pending) if (!goodsJobs.has(finish)) finish()
  } finally {
    for (const b of regions) settled.delete(b)
  }
  settleBooks(live, singles.flatMap(basicJobs))
}

export function settleBasics(b: Base, f: Faction, updateSite = true) {
  if (settled.delete(b)) return
  if (engine?.world) {
    const jobs = basicJobs(b)
    const rates = jobs.map((j) => j.x.rate)
    settleBooks(engine.world, jobs)
    if (updateSite && jobs.some((j, i) => j.x.rate !== rates[i])) refresh(b, f)
    return
  }
  const plans = firmDecisions(b)
  let changed = false
  for (let j = 0; j < b.facilities.length; j++) {
    const site = b.facilities[j]
    if (!site?.level || j === 5) continue
    const x = b.businesses?.[site.type]
    if (!x || jobFields.state(x) === '閉鎖') continue
    const id = plans?.ids[site.type] ?? -1
    const before = id >= 0 ? plans!.columns.rate[id] : x.rate
    const infrastructure = !basicItems(site.type).length
    settleGoods(b, site.type, x)
    const p = b.plant
    const trial = j === 3 && !before ? farmTrial(b) : undefined
    const opportunity =
      (trial ?? 0) > 0 ||
      (!!p &&
        p.target[j] > p.stock[j] &&
        p.price[j] > (p.unitCost?.[j] ?? p.price[j]) * 1.1)
    if (id >= 0) {
      plans!.basic(id, x.subsidy ?? 0, x.reserves, x.arrears ?? 0,
        infrastructure, opportunity, mandateFor(x), x.utility?.minimumRate ?? 0)
    } else {
      schedule(x, infrastructure, opportunity)
      if (before !== x.rate) changed = true
    }
  }
  if (changed && updateSite) refresh(b, f)
}
