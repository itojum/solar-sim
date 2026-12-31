import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { farmTrial } from './farmTrial'
import { clearGoodsClaims, separateWorkout } from './servicePlots'
import { financeRecovery } from './recovery'
import { officeWork } from './businessOffice'
import { basicItems } from './basicCatalog'
import { close } from './business'
import { record } from './core'
import { factoryItems } from './factories'
import { installed } from './industry'
import { invest, investor } from './investment'
import { normal } from './products'
import { forfeit, hasCargo } from './sales'
import { isService, serviceWork, supplies } from './services'
import type { Base, Business, World } from './types'

// Monthly operating surplus in Cr. An idle line has no current receipts:
// price the demand it can serve, without booking a sale or a future grant.
function outlook(b: Base, name: string, x: Business) {
  const wage = jobFields.wage(x) || b.labor?.reference || 0
  if (name === '商社') {
    const row = b.office?.last
    return row
      ? row.sales -
          row.purchases -
          row.imports -
          b.office!.posts * (wage + 0.015)
      : 0
  }
  if (name === 'オフィス' || isService(name)) {
    if (!wage) return 0
    const { demand, output } =
      name === 'オフィス'
        ? officeWork(b, wage, jobFields.hours(x) || 40)
        : serviceWork(b, name, wage, jobFields.hours(x) || 40)
    return demand * (1 - supplies) - Math.ceil(demand / output) * wage
  }
  const p = b.plant
  const items = factoryItems(name)
  if (!items.length || !p)
    return Math.min(
      branchFacts.profit(x),
      branchFacts.earningsTrend(x) ?? branchFacts.profit(x),
    )
  let margin = 0
  for (const i of items) {
    const cost = basicItems(name).length
      ? p.unitCost?.[i]
      : (p.productionCost?.[i] ?? p.unitCost?.[i])
    if (!cost || p.price[i] <= cost * 1.1) continue
    const demand = Math.max(
      p.used[i] - (p.spoiled?.[i] ?? 0) - (p.unpaid?.[i] ?? 0),
      p.useTrend?.[i] ?? 0,
      p.forecast?.[i] ?? 0,
      (p.target[i] - p.stock[i]) / 3,
    )
    const volume = Math.min(
      demand,
      Math.max(
        p.available?.[i] ?? 0,
        installed(b) * normal[i],
        x.recentOutput ?? 0,
        p.made[i],
      ),
    )
    margin += volume * (p.price[i] - cost)
  }
  return margin
}

export function reviewBusiness(w: World, b: Base, name: string, x: Business) {
  const slot = b.factories?.indexOf(name) ?? -1
  const basic = basicItems(name)[0]
  const yard = name === '造船所'
  const entry = jobFields.state(x) === '閉鎖'
  // Public institutions and shared infrastructure have no commercial market.
  if (
    slot < 0 &&
    basic === undefined &&
    !yard &&
    name !== 'オフィス' &&
    !isService(name) &&
    name !== '商社'
  ) {
    clearGoodsClaims(b, name, x)
    return
  }
  if (entry) {
    // Dismantled factories and docks need their normal construction project.
    if (
      yard ||
      x.converted ||
      (basic === undefined &&
        !isService(name) &&
        name !== '商社' &&
        name !== 'オフィス') ||
      w.day - (x.closedDay ?? w.day) < 90 ||
      hasCargo(b, factoryItems(name)) ||
      x.wageClaim
    )
      return
    if (
      basic !== undefined &&
      (!b.facilities[basic]?.level || b.facilities[basic].type !== name)
    )
      return
  } else {
    if (separateWorkout(b, name, x)) return
    clearGoodsClaims(b, name, x)
    if (!x.arrears && branchFacts.losses(x) < 24) return
  }
  const merchantEntry = entry && name === '商社'
  const wage = jobFields.wage(x) || b.labor?.reference || 0
  const flow = merchantEntry && w.ground?.day === w.day
    ? w.ground.flows[b.id] : undefined
  const relief = flow?.reliefMargin ?? 0
  const offer = flow?.entryMargin ?? 0
  const trial = basic === 3 && (entry || !x.rate) ? farmTrial(b) : undefined
  const expected =
    trial ??
    (relief > 0 && b.damage >= 0.65
      ? relief - wage - 0.015
      : offer > 0
      ? Math.max(outlook(b, name, x), offer - wage - 0.015)
      : outlook(b, name, x))
  const buffer = Math.max(
    jobFields.payroll(x) ?? 0,
    (branchFacts.capacity(x) ?? 0) / 12,
    (branchFacts.cost(x) ?? 0) / 3,
    name === '商社'
      ? (b.office?.posts ?? 0) * (jobFields.wage(x) || b.labor?.reference || 0)
      : 0,
  )
  const deficit = merchantEntry ? Math.max(0, -(b.merchants ?? 0)) : 0
  const amount =
    (x.arrears ?? 0) +
    Math.max(buffer, merchantEntry ? wage + 0.015 : 0) +
    deficit -
    x.reserves
  const viable =
    amount > 0 &&
    expected * 36 >= amount &&
    !b.blockade &&
    (b.damage < 0.65 || (trial ?? 0) > 0 || relief > 0)
  if (viable && !entry && x.turnaround && w.day - x.turnaround.day < 360) return
  const bid = viable && investor(b, amount, name)
  const funding =
    viable && !bid
      ? financeRecovery(w, b, name, x, amount, expected)
      : undefined
  if (bid || funding) {
    const sponsor = bid
      ? bid.name
      : funding?.loan === amount
        ? '銀行'
        : '再建団'
    const kind =
      funding?.loan === amount && !entry
        ? '再生融資'
        : entry
          ? '新規参入'
          : x.investor === sponsor || (!x.investor && jobFields.state(x) !== '休止')
            ? '追加出資'
            : '事業買収'
    if (bid) invest(bid.x, amount)
    x.reserves += amount - deficit
    if (deficit) b.merchants = 0
    clearGoodsClaims(b, name, x)
    x.liquidationDeferred = undefined
    x.turnaround = { kind, day: w.day, amount, expected, funding }
    if (funding?.loan !== amount) x.investor = sponsor
    x.newHire = false
    branchFacts.setLosses(x, 0)
    x.closedDay = undefined
    x.rate = Math.max(x.rate, 0.35)
    jobFields.setState(x, x.rate < 1 ? '減産' : '稼働')
    x.reason = sponsor + 'が' + kind
    record(
      w,
      'development',
      b.name + 'の' + name + 'に' + sponsor + 'が' + kind,
      [b.ownerId, b.id],
      b.bodyId,
    )
  } else {
    const contract = x.utility
    if (
      !entry &&
      contract &&
      contract.owner === b.ownerId &&
      contract.day === w.day &&
      contract.paid >= contract.request &&
      !x.arrears
    )
      return
    if (entry || (branchFacts.losses(x) < 9 && (x.delinquent ?? 0) < 24)) return
    if (yard && (b.shipOrders?.length || (b.buildUntil ?? 0) > w.day)) return
    if (x.customerFunds || x.merchantDue || x.advanced) return
    // A closing that paid down back wages from receipts can bridge one
    // quarterly review. No new money, and no renewal while still distressed.
    if (
      x.liquidationDeferred === undefined &&
      (x.delinquent ?? 0) < 24 &&
      (x.arrears ?? 0) > 0 &&
      (jobFields.disbursed(x) ?? 0) > (jobFields.payroll(x) ?? 0) &&
      expected > 0 &&
      !b.blockade &&
      b.damage < 0.65
    ) {
      x.liquidationDeferred = w.day
      x.reason = '未払い賃金の返済が進み、次の四半期まで清算猶予'
      return
    }
    const trigger =
      (x.delinquent ?? 0) >= 24 ? '賃金未払いの長期化' : '赤字継続'
    const cause = viable
      ? '再建資金の調達失敗'
      : b.blockade || b.damage >= 0.65
        ? '封鎖・設備被害で再建困難'
        : '再建採算不足'
    close(w, b, name, x, trigger + '・' + cause)
    if (slot >= 0) b.factories!.splice(slot, 1)
    if (yard && b.facilities[5]) b.facilities[5].level = 0
    forfeit(b, factoryItems(name))
    x.inventory = x.rate = jobFields.setPay(x, 'payroll', branchFacts.setProfit(x, 0))
    x.raised = x.outside = x.investor = undefined
    branchFacts.setTurnoverTrend(x, undefined)
    branchFacts.setEarningsTrend(x, undefined)
    x.turnaround = { kind: '破産清算', day: w.day, amount: 0, expected }
  }
  if (basic !== undefined) b.operationBatch = undefined
}
