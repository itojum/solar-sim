import * as jobFields from './workplaceColumns'
import { Action, nextRate } from './firmDecisions'
import { firmDecisions } from './firmBranches'
import * as branchFacts from './branchFacts'
import { efficiencyGrade } from '../data/efficiency'
import { materialBills, settleInvoices } from './invoices'
import { investor, invest } from './investment'
import { hasParts, rebuildMass } from './dockParts'
import { methodTech } from './methods'
import { repayArrears, settleBusiness } from './business'
import { hullParts, shipParts, shipyardLevel, yardPotential } from './industry'
import type { Base, Faction, World } from './types'

// The assembly shop is distinct from component manufacturing. This memo
// ledger estimates operating income; it never debits a second set of goods
// or credits the national treasury for internal orders.
export type YardActivity = {
  sales: number
  cost: number
  quoted?: number
  // One unmet freight quotation, never pooled across repeated requests.
  prospect?: { day: number; asset: number; months: number }
  recruiting?: number
  financed?: number
  // Orders refused this month for want of a slip, and their running average
  refused?: number
  backlog?: number
  // Months in a row with a slip to spare
  idle?: number
}

function activity(b: Base) {
  return (b.yardActivity ??= { sales: 0, cost: 0 })
}

export function turnAway(b: Base) {
  const a = activity(b)
  a.refused = (a.refused ?? 0) + 1
}

export function shouldRebuildYard(b: Base) {
  const shop = b.businesses?.造船所
  // An inquiry cannot justify replacing the entire dry dock when even
  // a small ship has no credible component supply.
  if (
    !b.plant ||
    !shop || jobFields.state(shop) !== '閉鎖' ||
    b.yardActivity?.quoted === undefined
  )
    return false
  if (!hasParts(b, rebuildMass)) return false
  return b.yardActivity.quoted > (shop.closedDay ?? -Infinity)
}

// A concrete bid can restart a mothballed line, but cannot resurrect a
// dismantled dock, bypass a blockade or produce parts the port lacks.
export function quoteYard(w: World, b: Base) {
  const shop = b.businesses?.造船所
  if (jobFields.state(shop) === '閉鎖') {
    activity(b).quoted = w.day
    return 0
  }
  if (!yardPotential(b)) return 0
  activity(b).quoted = w.day
  // An unstaffed yard can still be listed as open. A genuine inquiry can
  // finance the first crew only after former workers have actually been paid.
  const frozen = shop && !jobFields.workers(shop) && (shop.delinquent ?? 0) >= 3
  if (shop && (jobFields.state(shop) === '休止' || frozen)) {
    const a = activity(b)
    if (frozen) repayArrears(b, shop)
    if (
      (frozen
        ? shop.arrears
        : branchFacts.losses(shop) >= 9 &&
          shop.reserves < (branchFacts.capacity(shop) ?? 0) * 0.18) &&
      w.day - (a.financed ?? -Infinity) >= 720 &&
      b.plant &&
      hasParts(b, 22)
    ) {
      const needed =
        (branchFacts.capacity(shop) ?? 0) * 0.65 + (shop.arrears ?? 0)
      const bid = investor(b, needed, '造船所')
      if (needed > 0 && bid) {
        invest(bid.x, needed)
        shop.reserves += needed
        shop.investor = bid.name
        repayArrears(b, shop)
        if (!frozen) branchFacts.setLosses(shop, 0)
        a.financed = w.day
      }
    }
    if (frozen && shop.arrears) return 0
    if (branchFacts.losses(shop) >= 24 && shop.reserves <= 0) return 0
    jobFields.setState(shop, '減産')
    shop.rate = 0.35
    shop.reason = '新規の建造見積により試験操業'
    if (b.labor && !b.unmanned && (frozen || !jobFields.openings(shop))) {
      activity(b).recruiting = w.day
      shop.reason = '新規の建造見積により要員を募集中'
    }
  }
  return shipyardLevel(b)
}

// Internal work is valued using the same 8% assembly premium as a new
// freighter sale. Repairs use the upkeep materials actually paid at launch.
export function yardWork(b: Base, cost: number, delivered = true) {
  if (!(cost > 0) || !Number.isFinite(cost) || !b.facilities[5]?.level) return
  const a = activity(b)
  a.cost += cost
  if (delivered) a.sales += cost * 1.08
}

// Special missions pay at commissioning. Exclude voyage fuel, provisions
// and passengers. Their measured metal bill includes the assembly discount.
export function missionWork(b: Base, metal: number) {
  yardWork(b, missionCost(b, metal))
}
// What a customer of the yard is charged, on the same terms as a freighter.
export const missionPrice = (b: Base, metal: number) =>
  1.08 * missionCost(b, metal)
function missionCost(b: Base, metal: number) {
  const p = b.plant!
  const prices = p.unitCost ?? p.price
  const parts = hullParts(metal)
  let cost = metal * prices[1]
  for (let j = 0; j < shipParts.length; j++)
    cost += parts[j] * prices[shipParts[j]]
  return cost
}

// A distressed yard can release spare slips before the usual two years.
export function reviewSlips(b: Base, a: YardActivity, day: number) {
  const dock = b.facilities[5]
  a.backlog =
    0.85 * (a.backlog ?? 0) + 0.15 * Math.min(a.refused ?? 0, 3 * dock.level)
  delete a.refused
  if (a.backlog < 1e-3) delete a.backlog
  const busy = (b.shipOrders?.length ?? 0) + Number((b.buildUntil ?? 0) > day)
  const shop = b.businesses?.造船所
  const distressed =
    (shop?.delinquent ?? 0) >= 3 && (branchFacts.earningsTrend(shop) ?? 0) < 0
  const spare = dock.level > 1 && busy < dock.level - (distressed ? 0 : 1)
  if (!spare) delete a.idle
  else if ((a.idle = (a.idle ?? 0) + 1) >= (distressed ? 6 : 24)) {
    // Cancel only unused capacity, at most one expansion tranche at a time.
    dock.level -= distressed
      ? Math.min(
          dock.level - Math.max(1, busy),
          Math.max(1, Math.floor(dock.level / 4)),
        )
      : 1
    a.idle = distressed ? 0 : 12
  }
}

export function expireInquiry(a: YardActivity | undefined, day: number) {
  if (a?.quoted !== undefined && day - a.quoted > 90) delete a.quoted
  if (a?.prospect && day - a.prospect.day > 90) delete a.prospect
}

export function reviewYard(
  w: World,
  b: Base,
  f: Faction,
  pending?: Array<() => void>,
  bills?: Record<string, number>,
  inspected = false,
) {
  const dock = b.facilities[5]
  const a = b.yardActivity
  expireInquiry(a, w.day)
  if (!dock?.level || b.status === 'abandoned') return
  if (a && !inspected) reviewSlips(b, a, w.day)
  const shop = b.businesses?.造船所
  const committed = !!b.shipOrders?.length || (b.buildUntil ?? 0) > w.day
  const demand =
    a?.quoted !== undefined && w.day - a.quoted < 30 && yardPotential(b) > 0
  // A cold dock still consumes a fifth of standing overhead. Better
  // automation reduces staffing needs; damage raises idle maintenance.
  const overhead =
    (0.55 * dock.level * (1 + b.damage)) /
    (1 + 0.1 * (efficiencyGrade(jobFields.automation(methodTech(b, '造船所', f))) - 1))
  const plans = firmDecisions(b)
  const id = plans?.ids.造船所 ?? -1
  const aPlan = id >= 0 ? plans!.columns : undefined
  const fixed = overhead * (0.2 + 0.8 * (aPlan ? aPlan.rate[id] : (shop?.rate ?? 1)))
  const revenue = a?.sales ?? 0
  // Component invoices include suppliers' labor. Only the dock's own
  // assembly wages belong to this order ledger.
  const cost =
    (a?.cost ?? 0) +
    fixed +
    (aPlan ? aPlan.payroll[id] : (jobFields.payroll(shop) ?? 0)) +
    settleInvoices(b, (bills ?? materialBills(b)).造船所, fixed, 0, 0)
  const result = settleBusiness(
    w,
    b,
    '造船所',
    revenue - cost,
    overhead,
    demand,
    committed,
    undefined,
    pending,
  )
  branchFacts.setRevenue(result, revenue)
  branchFacts.setCost(result, cost)
  const finish = () => {
    // The first closing after a recall can precede the next launch decision.
    // Newly hired crews get one trial shift. No order, income or reserve is
    // fabricated, and a failed bid cannot repeatedly revive an insolvent yard.
    if (a?.recruiting !== undefined) {
      if (
        w.day - a.recruiting <= 30 &&
        (aPlan ? !aPlan.rate[id] : jobFields.state(result) === '休止') &&
        (aPlan ? aPlan.workers[id] : jobFields.workers(result)) &&
        ((aPlan ? aPlan.losses[id] : branchFacts.losses(result)) < 24 || result.reserves > 0) &&
        yardPotential(b) > 0
      ) {
        if (aPlan) {
          aPlan.rate[id] = nextRate(aPlan.rate[id], Action.recall)
          aPlan.action[id] = Action.recall
        } else {
          jobFields.setState(result, '減産')
          result.rate = 0.35
          result.reason = '要員採用後の試験操業'
        }
      }
      delete a.recruiting
    }
    if (a) a.cost = a.sales = 0
    if (jobFields.state(result) === '閉鎖') dock.level = 0
  }
  if (pending) pending.push(finish)
  else finish()
}
