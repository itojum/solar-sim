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
function schedule(x: Business, infrastructure: boolean, opportunity: boolean) {
  const net = x.profit + (x.subsidy ?? 0)
  x.losses = net < 0 ? x.losses + 1 : 0
  if (x.grant && x.grant.rate === 1 && !x.arrears) {
    // Governments can order shifts but cannot conjure labour or feedstock.
    const requirement = x.utility?.requirement ?? 0
    if (x.grant.reason === '臨時公営' && requirement > 0) x.rate = 1
    else if (x.grant.reason === '待機') x.rate = Math.max(x.rate, 0.2)
    else
      x.rate = Math.min(1, Math.max(x.rate + 0.15, x.utility?.minimumRate ?? 0))
    x.reason = '期限付き公共サービス・' + x.grant.reason
  } else if (infrastructure) {
    x.rate = 1
    x.reason = '共用インフラの維持'
  } else if (!x.rate) {
    if (opportunity && !x.arrears) {
      x.rate = 0.35
      x.reason = '採算の見込みで試験操業'
    }
  } else if (net >= 0) {
    x.rate = Math.min(1, x.rate + 0.15)
    x.reason = '採算確保'
  } else if (x.losses >= 3) {
    x.rate = x.losses >= 9 && x.reserves <= 0 ? 0 : Math.max(0.2, x.rate - 0.15)
    x.reason = x.rate ? '継続赤字で減産' : '運転資金不足で休止'
  } else x.reason = '内部留保で操業継続'
  x.state = x.rate === 1 ? '稼働' : x.rate ? '減産' : '休止'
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
    const allocated = perUnit * equipmentUpkeep(b, j)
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
    if (x.state === '閉鎖') continue
    recordSales(x, sales)
    x.cost =
      cost +
      settleInvoices(b, bills[name], cost, sales.stockChange, x.payroll ?? 0)
    x.profit = revenue - x.cost
    if (x.newHire) {
      x.reserves = unit * 12 + 3 * (x.payroll ?? 0)
      x.newHire = undefined
    }
    x.capacity = 36 * unit + 3 * (x.payroll ?? 0)
    x.subsidy = 0
  }
  if (!deferred) {
    allocateSubsidies(w, [b])
    settleBasics(b, f)
  }
}

export function settleBasics(b: Base, f: Faction, updateSite = true) {
  let changed = false
  for (let j = 0; j < b.facilities.length; j++) {
    const site = b.facilities[j]
    if (!site?.level || j === 5) continue
    const x = b.businesses?.[site.type]
    if (!x || x.state === '閉鎖') continue
    const before = x.rate
    const infrastructure = !basicItems(site.type).length
    settleGoods(b, site.type, x)
    const p = b.plant
    const trial = j === 3 && !x.rate ? farmTrial(b) : undefined
    const opportunity =
      (trial ?? 0) > 0 ||
      (!!p &&
        p.target[j] > p.stock[j] &&
        p.price[j] > (p.unitCost?.[j] ?? p.price[j]) * 1.1)
    schedule(x, infrastructure, opportunity)
    if (before !== x.rate) changed = true
  }
  if (changed && updateSite) refresh(b, f)
}
