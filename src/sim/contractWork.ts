import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { invalidateWorkplaces } from './workplaces'
import { corporateTax } from './tax'
import { layOutBusiness } from './shapes'
import type { Base } from './types'

// A fee is carved out of an actual payment. Local contractors still receive
// their costs and excess earnings through the original beneficiary account.
// They have no payroll of their own: the crews are already paid by the site.
export const contractors = [
  '住宅管理',
  '貨物輸送',
  '建設',
  '受託研究',
  '軌道運営',
  '宇宙輸送',
] as const
export type Contractor = (typeof contractors)[number]
const names = new Set<string>(contractors)
export const isContractor = (name: string) => names.has(name)

export function beginContracts(b: Base) {
  if (!b.plots || !b.businesses) return
  for (const name of contractors) {
    const x = b.businesses[name]
    if (!x || jobFields.state(x) === '閉鎖') continue
    x.rate = 0
    branchFacts.setCost(x, 0)
    branchFacts.setProfit(x, 0)
    branchFacts.setRevenue(x, 0)
    jobFields.setState(x, '休止')
    x.reason = '受注待ち'
  }
}

// Return the part of the original transfer withheld for this operator and
// the treasury. Neither pass-through costs nor dividends are fresh output.
export function retainContract(b: Base, name: Contractor, fee: number) {
  if (
    !(fee > 0) ||
    !Number.isFinite(fee) ||
    !b.plots ||
    !b.businesses ||
    b.unmanned ||
    !b.population ||
    b.status === 'abandoned'
  )
    return 0
  if (!b.businesses[name]) invalidateWorkplaces(b.businesses)
  const x = (b.businesses[name] ??= layOutBusiness({
    state: '稼働',
    rate: 1,
    profit: 0,
    reserves: 0,
    losses: 0,
    reason: '業務委託',
  }))
  if (jobFields.state(x) === '閉鎖') return 0
  // An idle owner cannot claim deliveries. Local workers do the remainder.
  const sale = fee * (b.plots[name]?.active ?? 1)
  if (!(sale > 0)) return 0
  // At normal utilisation 75% goes to the crew and 10% to committed
  // suppliers. An abrupt demand drop can exhaust the cash cushion.
  const committed = (branchFacts.capacity(x) ?? 3 * sale) / 30
  const cost =
    0.75 * sale +
    committed +
    sale * 0.25 * Math.max(0, 1 - (1 - b.damage) * (b.maintenancePaid ?? 1))
  const profit = Math.max(-x.reserves, sale - cost)
  branchFacts.setLosses(x, profit < 0 ? branchFacts.losses(x) + 1 : 0)
  branchFacts.setRevenue(x, (branchFacts.revenue(x) ?? 0) + sale)
  branchFacts.setCost(x, (branchFacts.cost(x) ?? 0) + sale - profit)
  branchFacts.setProfit(x, branchFacts.profit(x) + profit)
  x.rate = 1
  jobFields.setState(x, '稼働')
  x.reason = '受託業務の入金'
  // Limit fluctuations from lumpy commissions. Three months of billings
  // finance future work. Excess goes to the original local beneficiaries.
  const capacity = branchFacts.setCapacity(
    x,
    Math.max(1e-8, (branchFacts.capacity(x) ?? 3 * sale) * 0.9 + 0.3 * sale),
  )
  const tax = corporateTax(profit)
  const retained = Math.min(Math.max(0, capacity - x.reserves), profit - tax)
  x.reserves += retained
  return tax + retained
}
