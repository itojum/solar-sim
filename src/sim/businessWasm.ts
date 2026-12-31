import * as jobFields from './workplaceColumns'
import type { Base, Business } from './types'
import { corporateRate, incomeRate } from './tax'
import { payOwners } from './equity'
import { payWages } from './business'

// Embedded in provider-specific ledgers. One Payroll row belongs to the
// entire site; each employer has its own Cash row.
export const cashWords = 22
export const payrollWords = 4

export function writePayroll(data: Float64Array, k: number, b: Base) {
  const l = b.labor
  data[k] = l?.payroll ?? 0
  data[k + 1] = l?.incomeTax ?? 0
  data[k + 2] = l?.paidWorkers ?? NaN
  data[k + 3] = l?.employed ?? 0
  return k + payrollWords
}
export function postPayroll(data: Float64Array, k: number, b: Base) {
  const l = b.labor
  if (l) {
    l.payroll = data[k]
    l.incomeTax = data[k + 1]
    if (!Number.isNaN(data[k + 2])) l.paidWorkers = data[k + 2]
  }
  return k + payrollWords
}

export function writeCash(
  data: Float64Array,
  k: number,
  b: Base,
  x: Business,
  collected = 0,
  plan = 0,
) {
  data[k] = jobFields.payroll(x) ?? 0
  data[k + 1] = x.earningsTrend ?? NaN
  data[k + 2] = x.turnoverTrend ?? NaN
  data[k + 3] = x.reserves
  data[k + 4] = x.stockChange ?? 0
  data[k + 5] = x.subsidy ?? 0
  data[k + 6] = x.arrears ?? 0
  data[k + 7] = x.delinquent ?? 0
  data[k + 8] = x.customerFunds ?? 0
  data[k + 9] = x.merchantDue ?? 0
  data[k + 10] = x.advanced ?? 0
  data[k + 11] = x.float ?? 0
  data[k + 12] = jobFields.workers(x) ?? 0
  data[k + 13] = +!!b.households?.groups.length
  data[k + 14] = corporateRate
  data[k + 15] = b.incomeRate ?? incomeRate
  data[k + 16] = collected
  data[k + 17] = plan
  data[k + 18] = 0
  data[k + 19] = 0
  data[k + 20] = jobFields.disbursed(x) ?? 0
  data[k + 21] = 0
  return k + cashWords
}

// The caller posts revenue, cost, capacity and profit before this step,
// since the current owner's share depends on that updated capacity.
export function postCash(
  data: Float64Array,
  k: number,
  b: Base,
  x: Business,
  owners = x,
  dividendSite = b,
) {
  x.earningsTrend = data[k + 1]
  x.turnoverTrend = data[k + 2]
  x.reserves = data[k + 3]
  if (data[k + 21]) {
    x.arrears = data[k + 6]
    x.delinquent = data[k + 7]
  }
  if (data[k]) jobFields.setPay(x, 'disbursed', data[k + 20])
  if (data[k + 18]) payWages(b, data[k + 18])
  if (data[k + 19]) payOwners(dividendSite, owners, data[k + 19])
  return k + cashWords
}
