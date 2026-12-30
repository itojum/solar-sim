import { namedLedger } from './namedLedger'
import { engine } from '../wasm/engine'
import { goodsJobs } from './goodsPayWasm'
import { invalidateWorkplaces } from './workplaces'
import { clearGoodsClaims } from './servicePlots'
import { settleGoods } from './goodsPayroll'
import { robotOrder, robotWorth } from './robots'
import { investmentPlan } from './investmentCash'
import { firmBranches, type RegionalRow } from './firmBranches'
import { payOwners } from './equity'
import { dismiss } from './employment'
import { corporateTax, incomeRate } from './tax'
import { record } from './core'
import { factoryItems } from './factories'
import { forfeit, hasCargo, recordSales, type sellOutput } from './sales'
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
  const due = x.payroll ?? 0
  x.earningsTrend = (x.earningsTrend ?? x.profit) * 0.85 + x.profit * 0.15
  x.turnoverTrend =
    (x.turnoverTrend ?? x.revenue ?? 0) * 0.85 + (x.revenue ?? 0) * 0.15
  // Unsold inventory absorbs cash, sales of older lots release it. Grants
  // fund public obligations without being counted as additional sales.
  const cash =
    x.reserves -
    collected +
    x.profit -
    corporateTax(x.profit) -
    (x.stockChange ?? 0) +
    (x.subsidy ?? 0)
  // Most contracts are covered in full. A settled payroll neither
  // changes regional wages nor requires a new arrears calculation.
  const covered = due > 0 && cash >= 0 && !x.arrears
  const gap = covered ? 0 : Math.min(due, Math.max(0, -cash))
  const repayment = !covered && due > 0
    ? Math.min(x.arrears ?? 0, Math.max(0, cash))
    : 0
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
  const dividend = Math.max(
    0,
    Math.min(
      spare - due - ((x.arrears ?? 0) - repayment),
      Math.max(
        spare - x.capacity!,
        Math.min(spare - 0.65 * x.capacity!, 0.25 * Math.max(0, x.profit)),
      ),
    ),
  )
  x.reserves = left - dividend
  if (dividend) payOwners(dividendSite, owners, dividend)
  if (covered) {
    x.arrears = 0
    x.delinquent = 0
    x.disbursed = due
    return
  }
  if (!due) {
    if (x.arrears) x.delinquent = (x.delinquent ?? 0) + 1
    return
  }
  x.arrears = (x.arrears ?? 0) + gap - repayment
  x.delinquent = x.arrears > due * 0.001 ? (x.delinquent ?? 0) + 1 : 0
  x.disbursed = due - gap + repayment
  const l = b.labor
  if (l && gap !== repayment) {
    l.payroll = Math.max(0, l.payroll - gap + repayment)
    l.incomeTax = l.payroll * (b.incomeRate ?? incomeRate)
    if (!x.disbursed)
      l.paidWorkers = Math.max(
        0,
        (l.paidWorkers ?? l.employed) - (x.workers ?? 0),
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
  sales?: ReturnType<typeof sellOutput>,
  pending?: Array<() => void>,
  // Orders are waiting at a price that covers more than the materials.
  wanted = false,
): Business {
  const unit = Math.max(0.000001, overhead)
  const x = bookBusiness(b, name, profit, unit, sales)
  if (x.state === '閉鎖') return x
  const finish = () =>
    finishBusiness(
      w,
      b,
      name,
      x,
      profit,
      unit,
      opportunity,
      protectedOrder,
      sales,
      !!pending,
      wanted,
    )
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
        hearing: () => scheduleHearing(w, b, name),
        quote: () => investmentQuote(w, b, name, x),
      },
    })
  if (pending) pending.push(finish)
  else finish()
  return x
}

// Factory batches post costs before subsidies, then make decisions in
// the original order against the newly funded balances.
export function bookBusiness(
  b: Base,
  name: string,
  profit: number,
  unit: number,
  sales?: ReturnType<typeof sellOutput>,
  known?: Business,
) {
  const books = (b.businesses ??= namedLedger<Business>())
  if (!known && !books[name]) invalidateWorkplaces(books)
  const x: Business = known ?? (books[name] ??= layOutBusiness({
    state: '稼働',
    rate: 1,
    profit: 0,
    reserves: unit * 12,
    losses: 0,
    reason: '',
  }))
  if (x.state === '閉鎖') return x
  if (x.newHire) {
    x.reserves = unit * 12
    x.newHire = undefined
  }
  x.subsidy = 0
  x.capacity = unit * 36
  x.profit = profit
  if (sales) recordSales(x, sales)
  return x
}

export function scheduleHearing(w: World, b: Base, name: string) {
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

export function investmentQuote(w: World, b: Base, name: string, x: Business) {
  let plan = 0
  if (b.plant && x.profit > 0 && !x.subsidy && !x.arrears && !x.wageClaim) {
    const i = factoryItems(name)[0]
    if (i >= 5) {
      plan = investmentPlan(b, x, i)
      // A mine with actual repeat sales can save against the next export
      // extension even while the local market is fully supplied.
      const agreement = b.mineAgreements?.[i]
      if (
        agreement &&
        agreement.seller === b.ownerId &&
        agreement.expires > w.day &&
        agreement.last !== undefined &&
        w.day - agreement.last <= 90 &&
        b.plant.inquiries?.[i] &&
        Math.min(agreement.price, b.plant.netback?.[i] ?? 0) >
          (b.plant.productionCost?.[i] ?? Infinity)
      )
        plan = Math.max(plan, Math.min(x.capacity!, x.profit))
      const price = b.plant.price[26]
      if (price > 0 && price <= robotWorth(x))
        plan += Math.min(robotOrder(b, name, x) * price, 0.1 * x.capacity!)
    }
  }
  return plan
}

export function finishBusiness(
  w: World,
  b: Base,
  name: string,
  x: Business,
  profit: number,
  unit: number,
  opportunity: boolean,
  protectedOrder: boolean,
  sales: ReturnType<typeof sellOutput> | undefined,
  delayed: boolean,
  wanted: boolean,
  regional?: RegionalRow,
) {
  const prior = x.state
  const plan = investmentQuote(w, b, name, x)
  if (sales) settleGoods(b, name, x, sales.collected, plan, regional)
  else settleCash(b, x, 0, plan)
  x.losses = profit < 0 ? x.losses + 1 : 0
  if (protectedOrder) {
    x.rate = Math.min(1, x.rate + 0.35)
    x.reason = '受注・物流復旧を優先'
  } else if (prior === '休止') {
    if (opportunity && (x.losses < 24 || x.reserves > 0)) {
      x.rate = 0.35
      x.reason = '需要回復で試験操業'
    } else if (x.reserves <= 0 && x.losses >= 24) {
      // An insolvency hearing is a real decision between closings. A
      // restructuring, new contract or rescue can still prevent closure.
      if (delayed) {
        scheduleHearing(w, b, name)
        x.reason = '資金枯渇で閉鎖審査中'
      } else if (!deferred(w, x)) close(w, b, name, x)
      return
    }
  } else if (profit >= 0) {
    x.rate = Math.min(1, x.rate + 0.15)
    x.reason = x.rate === 1 ? '採算確保' : '黒字転換で増産'
  } else if (wanted) {
    // Buyers are waiting and each unit earns more than its materials cost.
    // Shorter shifts would only spread the same wages over fewer goods.
    x.rate = Math.min(1, x.rate + 0.15)
    x.reason = '受注があり操業を維持'
  } else if (x.losses >= 3) {
    x.rate = Math.max(0.2, x.rate - 0.15)
    if (x.losses >= 9 && x.reserves <= unit * 6) x.rate = 0
    x.reason = x.rate ? '継続赤字で減産' : '運転資金不足で休止'
  } else x.reason = '内部留保で操業継続'
  x.state = x.rate === 0 ? '休止' : x.rate < 1 ? '減産' : '稼働'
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
  x.state = '閉鎖'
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
      x.state !== '休止' ||
      deferred(w, x) ||
      x.reserves > 0 ||
      x.losses < 24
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
