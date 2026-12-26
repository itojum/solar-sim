import { payOwners } from './equity'
import { dismiss } from './employment'
import { corporateTax, incomeRate } from './tax'
import { record } from './core'
import { factoryItems } from './factories'
import { recordSales, type sellOutput } from './sales'
import { layOutBusiness } from './shapes'
import type { Base, Business, World } from './types'

// Accrue the full expense once. Cash wages come from current receipts after
// non-wage costs and opening reserves. Repayment never reduces profit twice.
export function settleCash(b: Base, x: Business) {
  const due = x.payroll ?? 0
  x.earningsTrend = (x.earningsTrend ?? x.profit) * 0.85 + x.profit * 0.15
  x.turnoverTrend =
    (x.turnoverTrend ?? x.revenue ?? 0) * 0.85 + (x.revenue ?? 0) * 0.15
  // Unsold inventory absorbs cash, sales of older lots release it. Grants
  // fund public obligations without being counted as additional sales.
  const cash =
    x.reserves +
    x.profit -
    corporateTax(x.profit) -
    (x.stockChange ?? 0) +
    (x.subsidy ?? 0)
  const gap = Math.min(due, Math.max(0, -cash))
  const repayment = due > 0 ? Math.min(x.arrears ?? 0, Math.max(0, cash)) : 0
  const left = Math.max(0, cash - repayment)
  // Owners are paid after what the bank advanced on cargoes at sea.
  const spare = left - (x.advanced ?? 0)
  // Keep one shift's payroll ahead of dividends, including unpaid claims
  // at an idle site whose former workers are awaiting settlement.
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
  if (dividend) payOwners(b, x, dividend)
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
  const books = (b.businesses ??= {})
  const unit = Math.max(0.000001, overhead)
  const x: Business = (books[name] ??= layOutBusiness({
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
  const finish = () => {
    const prior = x.state
    settleCash(b, x)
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
        if (pending) {
          let slot = (w.seed ^ Math.floor(w.day)) >>> 0
          for (const c of b.id + '|' + name)
            slot = Math.imul(slot ^ c.charCodeAt(0), 16777619) >>> 0
          const day = w.day + 1 + (slot % 29)
          const hearings = (w.hearings ??= {})
          ;(hearings[day] ??= []).push({ baseId: b.id, name })
          x.reason = '資金枯渇で閉鎖審査中'
        } else close(w, b, name, x)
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
  if (pending) pending.push(finish)
  else finish()
  return x
}

// Liquidation proceeds are a priority claim, excluded from current production.
export function dischargeWages(b: Base, x: Business) {
  const owed = x.arrears ?? 0
  const groups = b.households?.groups
  const paid = groups?.length ? Math.min(owed, x.reserves) : 0
  if (paid && groups) {
    const recipient = groups[2]?.population ? groups[2] : groups[0]
    recipient.savings += paid
    x.reserves -= paid
  }
  x.writtenOffWages = (x.writtenOffWages ?? 0) + owed - paid
  x.arrears = x.delinquent = 0
}
export function close(w: World, b: Base, name: string, x: Business) {
  if (x.arrears) dischargeWages(b, x)
  const displaced = dismiss(b, x)
  x.closedDay = w.day
  x.state = '閉鎖'
  x.reason = '赤字継続・内部留保の枯渇'
  record(
    w,
    'development',
    b.name +
      'の' +
      name +
      'が採算悪化で閉鎖' +
      (displaced ? '。' + displaced + '人が失業' : ''),
    [b.ownerId, b.id],
    b.bodyId,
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
      if (b.enterpriseStock)
        for (const i of factoryItems(name)) {
          b.enterpriseStock.quantity[i] = b.enterpriseStock.value[i] = 0
        }
      x.inventory = 0
    }
    close(w, b, name, x)
  }
}
