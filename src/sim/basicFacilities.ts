import { chargeHomes, materialBills, settleInvoices } from './invoices'
import { recordSales, sellOutput } from './sales'
import { basicItems } from './basicCatalog'
import { resources } from './core'
import { material } from './materialId'
import { refresh } from './economy'
import { equipmentUpkeep, maintenanceUnits } from './facilities'
import { settleCash } from './business'
import { allocateSubsidies } from './subsidies'
import { layOutBusiness } from './shapes'
import type { Base, Business, Faction, World } from './types'

// Basic utilities are also a strategic service. Keep installed capacity
// available for emergency use even after a long period of operating losses.
function schedule(
  x: Business,
  cover: number,
  essential: boolean,
  infrastructure: boolean,
) {
  if (infrastructure) {
    x.rate = 1
    x.reason = '共用インフラの維持'
  } else if (cover < (essential ? 0.88 : 0.76)) {
    x.rate = cover < 0.6 ? 1 : Math.min(1, x.rate + (essential ? 0.12 : 0.16))
    x.reason = essential ? '生活必需品の備蓄を回復' : '生産・補給用の備蓄を回復'
  } else if (x.losses >= 9 && x.reserves <= 0 && cover > 0.96 && !essential) {
    x.rate = Math.max(0, x.rate - 0.22)
    x.reason = x.rate
      ? '在庫過多で段階的に減産'
      : '在庫過多と運転資金不足で一時休止'
  } else if (x.losses >= 3) {
    // Preserve the current shift while stores are near their long-run
    // operating level. Rehiring an entire shift would overshoot the target.
    const target = essential ? 0.94 : 0.78
    x.rate =
      x.rate > target
        ? Math.max(target, x.rate - 0.055)
        : Math.min(target, x.rate + 0.09)
    x.reason = '在庫余裕と継続赤字で減産'
  } else {
    x.rate = Math.min(1, x.rate + 0.12)
    x.reason = x.profit < 0 ? '内部留保で操業継続' : '採算確保'
  }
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
      if (books[name]) delete books[name]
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
    settleCash(b, x)
    x.losses = x.profit < 0 ? x.losses + 1 : 0
    const r = resources[j]
    const cover = r ? b.stock[r] / Math.max(1, b.reserves[r]) : 1
    schedule(x, cover, j === 0 || j === 2 || j === 3, infrastructure)
    // The plan and available capacity already include last period's shifts.
    // Keep a fifth in reserve for unplanned deliveries. Scarcity and an
    // outright suspension still take precedence over this adjustment.
    if (
      j === 1 &&
      !b.unmanned &&
      x.rate &&
      before &&
      cover >= 0.76 &&
      (x.losses >= 3 || x.arrears) &&
      b.plant?.available?.[j] &&
      b.plant.plan
    ) {
      const target = (1.2 * before * b.plant.plan[j]) / b.plant.available[j]
      if (target < x.rate && x.rate > 0.2) {
        x.rate = Math.max(0.2, before - 0.22, target)
        x.state = '減産'
        x.reason = '金属の出荷見込みに合わせて減産'
      }
    }
    if (before !== x.rate) changed = true
  }
  if (changed && updateSite) refresh(b, f)
}
