import type { engine } from '../wasm/engine'
import { branchRegister, type Branch, type RegionalRow } from './firmBranches'
import {
  branchWords as stride,
  cash,
  claimWords,
  type prepareAccounts,
} from './factoryAccounts'
import { installed } from './industry'
import type { District } from './regionalProduction'
import { incomeRate } from './tax'
import type { Base, Business } from './types'

// A single offset into the review, followed by branch-specific outputs.
// The opening balances, local sales and payroll stay in the review.
export function branchWords(areas: number, _sites: number, shops: number) {
  return areas + shops * claimWords
}

// Only the gap belongs to this one firm. Apply it to today's wage book in
// the original employer order, after any earlier awards and back payments.
export function postWageGap(
  site: Base,
  shop: Business,
  unpaid: number,
  recovery: number,
) {
  const l = site.labor
  if (!l || (!unpaid && !recovery)) return
  l.payroll = Math.max(0, l.payroll - unpaid + recovery)
  l.incomeTax = l.payroll * (site.incomeRate ?? incomeRate)
  if (shop.payroll && unpaid === shop.payroll)
    l.paidWorkers = Math.max(
      0,
      (l.paidWorkers ?? l.employed) - (shop.workers ?? 0),
    )
}

function separate(site: Base, name: string) {
  const plot = site.plots?.[name]
  return +(!!plot && plot.item >= 0 && plot.lots.length > 1)
}

export function prepareBranches(
  district: District | undefined,
  monthly: NonNullable<typeof engine>['production'],
  accounts?: ReturnType<typeof prepareAccounts>,
) {
  if (!district || !accounts?.claims || !accounts.offsets) return
  const factories = branchRegister(district.market)?.index?.factories
  if (!factories) return
  const { offsets, data: books } = accounts
  const data = monthly.allocate(1 + accounts.claims * claimWords)
  data[0] = accounts.start
  return {
    data,
    // A split plot or a newly commissioned site always uses the local
    // opening. One stale branch invalidates the whole firm's opening.
    open(row: RegionalRow, pooled: Business) {
      const i = row.items[0],
        k = offsets[i],
        list = row.branches
      if (
        !k ||
        !list ||
        factories[i] !== row ||
        list.length !== books[k + 2] ||
        books[k + 3] !== 2
      )
        return false
      for (let j = 0, p = books[k + 1]; j < list.length; j++, p += stride) {
        const { site, shop } = list[j]
        if (
          books[p + 6] !== shop.reserves ||
          books[p + 33] !== installed(site) ||
          separate(site, row.name)
        )
          return false
      }
      pooled.reserves = books[k + 16]
      row.scale = books[k + 7]
      row.split = false
      return true
    },
    post(i: number, pooled: Business, list: Branch[]) {
      const k = offsets[i],
        c = k + cash
      if (
        !k ||
        factories[i]?.branches !== list ||
        books[k + 3] !== 2 ||
        books[k + 2] !== list.length ||
        books[c + 20] !== (pooled.disbursed ?? pooled.payroll ?? 0) ||
        books[c] !== (pooled.payroll ?? 0) ||
        books[c + 6] !== (pooled.arrears ?? 0) ||
        books[c + 5] !== (pooled.subsidy ?? 0) ||
        books[k + 69] !== (pooled.advanced ?? 0) ||
        books[k + 21] !== (pooled.revenue ?? 0) ||
        books[k + 29] !== (pooled.cost ?? 0) ||
        books[k + 30] !== (pooled.capacity ?? 0) ||
        books[c + 1] !== (pooled.earningsTrend ?? pooled.profit) ||
        books[c + 2] !== (pooled.turnoverTrend ?? 0) ||
        books[k + 62] !== (pooled.raised ?? 0)
      )
        return false
      for (let j = 0, p = books[k + 1]; j < list.length; j++, p += stride) {
        const { shop, weight } = list[j]
        if (
          books[p + 34] !== (shop.arrears ?? 0) ||
          books[p + 1] !== (shop.payroll ?? 0) ||
          books[p + 35] !== weight ||
          books[p + 26] !== (shop.revenue ?? 0)
        )
          return false
      }
      // Cargo repayment can still change cash after wages and grants
      // have cleared. Redistribute the actual balance in that case.
      const unchanged = books[k + 68] === pooled.reserves
      for (
        let j = 0, p = books[k + 63];
        j < list.length;
        j++, p += claimWords
      ) {
        const { site, shop, weight } = list[j]
        postWageGap(site, shop, data[p], data[p + 1])
        shop.reserves = unchanged ? data[p + 2] : pooled.reserves * weight
        shop.arrears = data[p + 3]
        shop.delinquent = shop.arrears ? pooled.delinquent : 0
        shop.disbursed = data[p + 4]
        shop.cost = data[p + 5]
        shop.profit = data[p + 6]
        shop.capacity = data[p + 7]
        shop.earningsTrend = data[p + 8]
        shop.turnoverTrend = data[p + 9]
        shop.raised = pooled.raised ? data[p + 10] : undefined
        shop.subsidy = data[p + 11]
      }
      return true
    },
  }
}
