import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { engine } from '../wasm/engine'
import { goodsJobs } from './goodsPayWasm'
import { invalidateWorkplaces } from './workplaces'
import { clearGoodsClaims } from './servicePlots'
import { settleGoods } from './goodsPayroll'
import { methodAutomation } from './methods'
import { robotOrder, robotWorth, robotLimit } from './robots'
import { expansionBudget, investmentPlan } from './investmentCash'
import { Action, decisionRow, decisionReason, nextRate, operatingAction, orderFlags } from './firmDecisions'
import { firmBranches, firmDecisions } from './firmBranches'
import { payOwners } from './equity'
import { dismiss } from './employment'
import { corporateTax, incomeRate } from './tax'
import { record } from './core'
import { factoryItems } from './factories'
import { forfeit, hasCargo, recordSales, type Sales } from './sales'
import { layOutBusiness } from './shapes'
import type { Base, Business, World } from './types'

// Accrue the full expense once. Cash wages come from current receipts after
// non-wage costs and opening reserves. Repayment never reduces profit twice.
export function settleCash(
  b: Base,
  x: Business,
  collected = 0,
  plan = 0,
  owners = x,
  dividendSite = b,
) {
  const row = decisionRow(x)
  const due = row ? row.columns.payroll[row.id] : (jobFields.payroll(x) ?? 0)
  const profit = branchFacts.updateTrends(x, row?.columns.profit[row.id])
  // Unsold inventory absorbs cash, sales of older lots release it. Grants
  // fund public obligations without being counted as additional sales.
  const cash =
    x.reserves -
    collected +
    profit -
    corporateTax(profit) -
    (x.stockChange ?? 0) +
    (x.subsidy ?? 0)
  const gap = Math.min(due, Math.max(0, -cash))
  const repayment = due > 0 ? Math.min(x.arrears ?? 0, Math.max(0, cash)) : 0
  let left = Math.max(0, cash - repayment)
  if (!due && x.arrears) {
    // Former workers are owed their wages even if nobody is on the payroll now.
    const paid = payWages(b, Math.min(x.arrears, left))
    left -= paid
    x.arrears -= paid
    if (x.arrears <= 1e-9) x.arrears = x.delinquent = 0
  }
  // Owners are paid after the cash that has to last until ships at sea land,
  // and never out of what the bank advanced on them.
  const spare =
    left -
    plan -
    (x.customerFunds ?? 0) -
    (x.merchantDue ?? 0) -
    Math.max(x.advanced ?? 0, x.float ?? 0)
  const capacity = branchFacts.capacity(x)!
  const dividend = Math.max(
    0,
    Math.min(
      spare - due - ((x.arrears ?? 0) - repayment),
      Math.max(
        spare - capacity,
        Math.min(
          spare - 0.65 * capacity,
          0.25 * Math.max(0, profit),
        ),
      ),
    ),
  )
  x.reserves = left - dividend
  if (dividend) payOwners(dividendSite, owners, dividend)
  if (!due) {
    if (x.arrears) x.delinquent = (x.delinquent ?? 0) + 1
    return
  }
  x.arrears = (x.arrears ?? 0) + gap - repayment
  x.delinquent = x.arrears > due * 0.001 ? (x.delinquent ?? 0) + 1 : 0
  jobFields.setPay(x, 'disbursed', due - gap + repayment)
  const l = b.labor
  if (l && gap !== repayment) {
    l.payroll = Math.max(0, l.payroll - gap + repayment)
    l.incomeTax = l.payroll * (b.incomeRate ?? incomeRate)
    if (!jobFields.disbursed(x))
      l.paidWorkers = Math.max(
        0,
        (l.paidWorkers ?? l.employed) - (row ? row.columns.workers[row.id] : (jobFields.workers(x) ?? 0)),
      )
  }
}

// Retained earnings are a working-capital estimate, never a second source of
// treasury funds. Idle facilities still pay security and preservation costs.
export function settleBusiness(
  w: World,
  b: Base,
  name: string,
  profit: number,
  overhead: number,
  opportunity: boolean,
  protectedOrder: boolean,
  sales?: Sales,
  pending?: Array<() => void>,
  // Orders are waiting at a price that covers more than the materials.
  wanted = false,
): Business {
  const books = (b.businesses ??= {})
  const unit = Math.max(0.000001, overhead)
  if (!books[name]) invalidateWorkplaces(books)
  const x: Business = (books[name] ??= layOutBusiness({
    state: '稼働',
    rate: 1,
    profit: 0,
    reserves: unit * 12,
    losses: 0,
    reason: '',
  }))
  if (jobFields.state(x) === '閉鎖') return x
  if (x.newHire) {
    x.reserves = unit * 12
    x.newHire = undefined
  }
  x.subsidy = 0
  branchFacts.setCapacity(x, unit * 36)
  const plans = firmDecisions(b)
  const id = plans?.ids[name] ?? -1
  const a = id >= 0 ? plans!.columns : undefined
  if (a) a.profit[id] = profit
  else branchFacts.setProfit(x, profit)
  if (sales) recordSales(x, sales)
  const hearing = () => {
    let slot = (w.seed ^ Math.floor(w.day)) >>> 0
    for (const c of b.id + '|' + name)
      slot = Math.imul(slot ^ c.charCodeAt(0), 16777619) >>> 0
    const day = w.day + 1 + (slot % 29)
    const hearings = (w.hearings ??= {})
    const entries = (hearings[day] ??= [])
    const sites = firmBranches(b, name)
    if (sites) {
      for (const { site } of sites) entries.push({ baseId: site.id, name })
    } else entries.push({ baseId: b.id, name })
  }
  const flags = orderFlags(protectedOrder, opportunity, wanted)
  const quote = () => {
    if (!b.plant || x.subsidy || x.arrears || x.wageClaim) return 0
    const surplus = a ? a.profit[id] : branchFacts.profit(x)
    if (!(surplus > 0)) return 0
    const i = factoryItems(name)[0]
    if (!(i >= 5)) return 0
    const capacity = a ? unit * 36 : branchFacts.capacity(x)!
    const extension = a
      ? expansionBudget(b, i, capacity, a.expansion[id])
      : investmentPlan(b, x, i)
    // A mine with actual repeat sales can save against the next export
    // extension even while the local market is fully supplied.
    const agreement = b.mineAgreements?.[i]
    const repeat = !!(
      agreement &&
      agreement.seller === b.ownerId &&
      agreement.expires > w.day &&
      agreement.last !== undefined &&
      w.day - agreement.last <= 90 &&
      b.plant.inquiries?.[i] &&
      Math.min(agreement.price, b.plant.netback?.[i] ?? 0) >
        (b.plant.productionCost?.[i] ?? Infinity)
    )
    const price = b.plant.price[26]
    if (a) {
      // As in robotOrder, fully staffed firms only need replacement cells.
      const openings = a.openings[id]
      const workers = a.workers[id]
      const limit =
        price > 0 && openings && workers && (workers < openings || a.robotUnits[id])
          ? robotLimit(name, methodAutomation(b, name, 1))
          : 0
      return plans!.retain(id, capacity, extension, repeat, price, limit)
    }
    let plan = repeat ? Math.max(extension, Math.min(capacity, surplus)) : extension
    if (price > 0 && price <= robotWorth(x))
      plan += Math.min(robotOrder(b, name, x) * price, 0.1 * capacity)
    return plan
  }
  const finish = () => {
    const plan = quote()
    if (sales) settleGoods(b, name, x, sales.collected, plan)
    else settleCash(b, x, 0, plan)
    if (a) {
      if (plans!.operate(id, x.reserves, unit, flags) === Action.hearing)
        hearing()
      return
    }
    const losses = branchFacts.setLosses(x, profit < 0 ? branchFacts.losses(x) + 1 : 0)
    const action = operatingAction(x.rate, jobFields.state(x) === '休止', profit,
      losses, x.reserves, unit, flags)
    if (action === Action.hearing) {
      // A pending hearing can still be averted by a new contract or rescue.
      if (pending) {
        hearing()
        x.reason = decisionReason(action, x.reason)
      } else if (!deferred(w, x)) close(w, b, name, x)
      return
    }
    x.rate = nextRate(x.rate, action)
    x.reason = decisionReason(action, x.reason)
    jobFields.setState(x, x.rate === 0 ? '休止' : x.rate < 1 ? '減産' : '稼働')
  }
  if (pending && engine?.world)
    goodsJobs.set(finish, {
      b,
      x,
      name,
      collected: sales?.collected,
      factory: {
        overhead: unit,
        opportunity,
        protectedOrder,
        wanted,
        yard: !sales,
        hearing,
        quote,
      },
    })
  if (pending) pending.push(finish)
  else finish()
  return x
}

// Hand back wages to people who are no longer on the payroll.
export function payWages(b: Base, amount: number) {
  const groups = b.households?.groups
  if (!(amount > 0) || !groups?.length) return 0
  const recipient = groups[2]?.population ? groups[2] : groups[0]
  recipient.savings += amount
  return amount
}
// Capital raised outside the regular payroll can settle existing claims.
// Keep any unpaid balance and the age of the default until fully funded.
export function repayArrears(b: Base, x: Business) {
  if (!x.arrears) return
  const paid = payWages(b, Math.min(x.arrears, x.reserves))
  x.reserves -= paid
  x.arrears -= paid
  if (x.arrears <= 1e-9) x.arrears = x.delinquent = 0
}

// Liquidation proceeds are a priority claim, excluded from current production.
export function dischargeWages(b: Base, x: Business) {
  const owed = x.arrears ?? 0
  const paid = payWages(b, Math.min(owed, x.reserves))
  x.reserves -= paid
  x.writtenOffWages = (x.writtenOffWages ?? 0) + owed - paid
  x.arrears = x.delinquent = 0
}
export function close(
  w: World,
  b: Base,
  name: string,
  x: Business,
  reason = '赤字継続・内部留保の枯渇',
) {
  const before = x.writtenOffWages ?? 0
  if (x.arrears) clearGoodsClaims(b, name, x, true)
  // Its cargoes at sea are still to be paid for. The workers come first.
  const unpaid = (x.writtenOffWages ?? 0) - before
  if (unpaid > 0 && hasCargo(b, factoryItems(name))) x.wageClaim = unpaid
  const displaced = dismiss(b, x)
  x.closedDay = w.day
  x.recoveryShares = undefined
  jobFields.setState(x, '閉鎖')
  x.reason = reason
  record(
    w,
    'development',
    b.name +
      'の' +
      name +
      (reason.startsWith('赤字') ? 'が採算悪化で閉鎖（' : 'が閉鎖（') +
      reason +
      '）' +
      (displaced ? '。' + displaced + '人が失業' : ''),
    [b.ownerId, b.id],
    b.bodyId,
  )
}
function deferred(w: World, x: Business) {
  return (
    x.liquidationDeferred !== undefined && w.day - x.liquidationDeferred < 90
  )
}

export function reviewClosures(w: World) {
  const pending = w.hearings?.[w.day]
  if (!pending) return
  delete w.hearings![w.day]
  for (const { baseId, name } of pending) {
    const b = w.bases[baseId],
      x = b?.businesses?.[name]
    if (
      !x ||
      b.status === 'abandoned' ||
      jobFields.state(x) !== '休止' ||
      deferred(w, x) ||
      x.reserves > 0 ||
      branchFacts.losses(x) < 24
    )
      continue
    if (name === '造船所') {
      if (
        b.shipOrders?.length ||
        (b.buildUntil ?? 0) > w.day ||
        !b.facilities[5]?.level
      )
        continue
      b.facilities[5].level = 0
    } else {
      const k = b.factories?.indexOf(name) ?? -1
      if (k < 0) continue
      b.factories!.splice(k, 1)
      forfeit(b, factoryItems(name))
      x.inventory = 0
    }
    close(w, b, name, x)
  }
}
