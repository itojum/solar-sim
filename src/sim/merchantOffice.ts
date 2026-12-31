import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { retainContract } from './contractWork'
import { dismiss } from './employment'
import { incomeRate } from './tax'
import type { Base } from './types'

export function flows() {
  const row = {
    imports: 0,
    exports: 0,
    purchases: 0,
    sales: 0,
    advances: NaN,
    rent: 0,
  }
  row.advances = 0
  return row
}
type MerchantFlow = ReturnType<typeof flows> & { spaceFee?: number }
export type MerchantOffice = {
  current: MerchantFlow
  last?: MerchantFlow
  posts: number
  idle: number
}

export function merchantFlow(b: Base): MerchantFlow {
  return (b.office ??= { current: flows(), posts: 0, idle: 0 }).current
}

// One clerk per 100 monthly reference wages of orders. No retail or dock work.
// Assess last month's activity before the labour auction, never at each arrival.
export function planOffice(b: Base, day: number) {
  const o = b.office
  if (!o) return
  const x = b.businesses?.商社
  const { imports, exports, purchases } = o.current
  const work = imports + exports + purchases
  const staffed = !b.unmanned && b.population > 0 && b.status !== 'abandoned'
  const active = work > 0 || (b.oreLots && Object.keys(b.oreLots).length > 0)
  if (active) o.idle = 0
  else o.idle++
  if (!staffed || (o.idle >= 6 && !x?.arrears)) {
    if (x && jobFields.stateCode(x) !== jobFields.closedState) {
      dismiss(b, x)
      jobFields.setState(x, '閉鎖')
      x.reason = staffed ? '半年間の取扱なし' : '現地雇用なし'
      x.closedDay = day
      x.rate = 0
    }
    b.office = undefined
    return
  }
  if (active || o.posts) {
    o.posts = Math.max(1, Math.ceil(work / 15))
    if (x && jobFields.stateCode(x) === jobFields.closedState && x.turnaround?.kind !== '破産清算') {
      jobFields.setState(x, '稼働')
      x.closedDay = undefined
      x.rate = 1
    }
  }
}

// First shipments may be arranged by the founding team. A short-staffed
// office can still handle urgent transactions; only scheduled buying slows.
export function procurementShare(b: Base) {
  const x = b.businesses?.商社
  if (x?.turnaround?.kind === '破産清算') return 0
  const jobs = jobFields.jobs(x)
  if (!b.office?.posts || !jobs || b.unmanned) return 1
  return 0.25 + 0.75 * Math.min(1, (jobFields.workers(x) ?? 0) / jobs)
}

export function payOffice(b: Base, sales: number) {
  const o = b.office
  if (!o) return
  const row = (o.last = o.current)
  row.sales += sales
  o.current = flows()
  const x = b.businesses?.商社
  if (!x || jobFields.stateCode(x) === jobFields.closedState) return
  const due = jobFields.payroll(x) ?? 0
  const owed = x.arrears ?? 0
  const cash = Math.max(0, b.merchants ?? 0)
  const support = Math.min(x.reserves, Math.max(0, due + owed - cash))
  x.reserves -= support
  const paid = Math.min(due + owed, cash + support)
  jobFields.setPay(x, 'disbursed', paid)
  x.arrears = Math.max(0, due + owed - paid)
  x.delinquent = x.arrears ? (x.delinquent ?? 0) + 1 : 0
  if (b.labor && paid !== due) {
    const l = b.labor
    l.payroll = Math.max(0, l.payroll - due + paid)
    l.incomeTax = l.payroll * (b.incomeRate ?? incomeRate)
    if (!paid)
      l.paidWorkers = Math.max(
        0,
        (l.paidWorkers ?? l.employed) - (jobFields.workers(x) ?? 0),
      )
  }
  // Rent is a transfer to local owners, subordinate to back pay.
  row.rent = Math.min(cash + support - paid, o.posts * 0.015)
  b.merchants = (b.merchants ?? 0) + support - paid - row.rent
  if (row.rent) b.dividends = (b.dividends ?? 0) + row.rent
  x.newHire = false
  branchFacts.setRevenue(x, row.sales)
  const totalCost = branchFacts.setCost(
    x,
    row.purchases + row.imports + due + row.rent,
  )
  branchFacts.setProfit(x, row.sales - totalCost)
  branchFacts.setLosses(
    x,
    branchFacts.profit(x) < 0 ? branchFacts.losses(x) + 1 : 0,
  )
  x.reason = '仕入れ・輸出入の契約と決済'
  x.method = '貿易事務'
}

// Freight agents only receive success fees out of the exporting merchant's
// uncommitted proceeds. Wages, loan collection and local handling come first.
export function settleSpaceFreight(b: Base) {
  const row = b.office?.last
  if (!row?.spaceFee) return
  const requested = row.spaceFee
  row.spaceFee = 0
  const x = b.businesses?.商社
  if (
    !x ||
    jobFields.stateCode(x) === jobFields.closedState ||
    x.arrears ||
    !b.plots ||
    b.unmanned ||
    !b.population
  )
    return
  const fee = Math.min(requested, branchFacts.profit(x), b.merchants ?? 0)
  if (!(fee > 0)) return
  b.merchants! -= fee
  branchFacts.setProfit(x, branchFacts.profit(x) - fee)
  branchFacts.setCost(x, (branchFacts.cost(x) ?? 0) + fee)
  const retained = retainContract(b, '宇宙輸送', fee)
  b.dividends = (b.dividends ?? 0) + fee - retained
}

export function officeInputs(sites: Base[], row: Float64Array) {
  for (const [i, b] of sites.entries()) {
    const o = b.office!,
      flow = o.current
    row.set(
      [
        flow.imports,
        flow.exports,
        flow.purchases,
        Object.keys(b.oreLots ?? {}).length,
        o.idle,
        Number(!b.unmanned && b.population > 0 && b.status !== 'abandoned'),
        b.businesses?.商社?.arrears ?? 0,
        o.posts,
      ],
      i * 10,
    )
  }
}

export function postOffices(sites: Base[], day: number, data: Float64Array) {
  for (const [i, b] of sites.entries()) {
    const o = b.office!,
      x = b.businesses?.商社,
      action = data[i * 10 + 8]
    o.idle = data[i * 10 + 4]
    if (action < 0) {
      if (x && jobFields.stateCode(x) !== jobFields.closedState) {
        dismiss(b, x)
        jobFields.setState(x, '閉鎖')
        x.reason = action === -1 ? '半年間の取扱なし' : '現地雇用なし'
        x.closedDay = day
        x.rate = 0
      }
      b.office = undefined
    } else if (action === 1) {
      o.posts = data[i * 10 + 9]
      if (x && jobFields.stateCode(x) === jobFields.closedState && x.turnaround?.kind !== '破産清算') {
        jobFields.setState(x, '稼働')
        x.closedDay = undefined
        x.rate = 1
      }
    }
  }
}
