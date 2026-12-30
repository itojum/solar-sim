import type { engine } from '../wasm/engine'
import { branchRegister, type Branch, type RegionalRow } from './firmBranches'
import { firstPlant } from './factories'
import { installed } from './industry'
import type { District } from './regionalProduction'
import { incomeRate } from './tax'
import type { Base, Business } from './types'

// One Group per regional manufacturer followed by its actual workplaces.
// No account is created for a closed estate or a vacant equipment slot.
const header = 17
const entry = 19
export function branchWords(areas: number, _sites: number, shops: number) {
  return Math.min(areas * (40 - firstPlant), shops) * header + shops * entry
}

// Only the gap belongs to this one firm. Apply it to today's wage book in
// the original employer order, after any earlier awards and back payments.
export function postWageGap(site: Base, shop: Business, unpaid: number, recovery: number) {
  const l = site.labor
  if (!l || (!unpaid && !recovery)) return
  l.payroll = Math.max(0, l.payroll - unpaid + recovery)
  l.incomeTax = l.payroll * (site.incomeRate ?? incomeRate)
  if (shop.payroll && unpaid === shop.payroll)
    l.paidWorkers = Math.max(0, (l.paidWorkers ?? l.employed) - (shop.workers ?? 0))
}

function separate(site: Base, name: string) {
  const plot = site.plots?.[name]
  return +(!!plot && plot.item >= 0 && plot.lots.length > 1)
}

export function prepareBranches(
  district: District | undefined,
  monthly: NonNullable<typeof engine>['production'],
) {
  if (!district) return
  const factories = branchRegister(district.market)?.index?.factories
  if (!factories) return
  let words = 0
  for (let i = firstPlant; i < factories.length; i++) {
    const list = factories[i]?.branches
    if (list?.length) words += header + list.length * entry
  }
  if (!words) return
  const data = monthly.allocate(words)
  const offsets = new Int32Array(40).fill(-1)
  let at = 0
  for (let i = firstPlant; i < factories.length; i++) {
    const row = factories[i], list = row?.branches
    if (!row || !list?.length) continue
    offsets[i] = at
    data[at] = i
    data[at + 4] = list.length
    data[at + 15] = row.shop.raised ?? 0
    at += header
    for (const { site, shop, weight } of list) {
      data[at] = shop.reserves
      data[at + 1] = installed(site)
      data[at + 2] = separate(site, row.name)
      data[at + 3] = shop.arrears ?? 0
      data[at + 4] = shop.payroll ?? 0
      data[at + 5] = weight
      at += entry
    }
  }

  return {
    data,
    // A construction award or a new operator can precede this read. Only
    // accept the entire opening after checking every branch and its slot.
    open(row: RegionalRow, pooled: Business) {
      const i = row.items[0], k = offsets[i], list = row.branches
      if (k < 0 || !list || factories[i] !== row || list.length !== data[k + 4]) return false
      for (let j = 0, p = k + header; j < list.length; j++, p += entry) {
        const { site, shop } = list[j]
        if (data[p] !== shop.reserves || data[p + 1] !== installed(site) ||
            data[p + 2] !== separate(site, row.name)) return false
      }
      pooled.reserves = data[k + 1]
      row.scale = data[k + 2]
      row.split = !!data[k + 3]
      return true
    },
    // Validate deferred pay and the local sales before changing any branch.
    // Freight repayments can independently change only the cash left over.
    post(i: number, pooled: Business, list: Branch[]) {
      const k = offsets[i]
      if (k < 0 || factories[i]?.branches !== list || data[k + 5] !== 1 ||
          data[k + 4] !== list.length ||
          data[k + 6] !== (pooled.disbursed ?? pooled.payroll ?? 0) ||
          data[k + 7] !== (pooled.payroll ?? 0) ||
          data[k + 9] !== (pooled.arrears ?? 0) ||
          data[k + 10] !== (pooled.revenue ?? 0) ||
          data[k + 11] !== (pooled.cost ?? 0) ||
          data[k + 12] !== (pooled.capacity ?? 0) ||
          data[k + 13] !== (pooled.earningsTrend ?? pooled.profit) ||
          data[k + 14] !== (pooled.turnoverTrend ?? 0) ||
          data[k + 15] !== (pooled.raised ?? 0) ||
          data[k + 16] !== (pooled.subsidy ?? 0)) return false
      for (let j = 0, p = k + header; j < list.length; j++, p += entry) {
        const { shop, weight } = list[j]
        if (data[p + 3] !== (shop.arrears ?? 0) || data[p + 4] !== (shop.payroll ?? 0) ||
            data[p + 5] !== weight || data[p + 6] !== (shop.revenue ?? 0)) return false
      }
      const cash = data[k + 8] === pooled.reserves
      for (let j = 0, p = k + header; j < list.length; j++, p += entry) {
        const { site, shop, weight } = list[j]
        postWageGap(site, shop, data[p + 7], data[p + 8])
        shop.reserves = cash ? data[p + 9] : pooled.reserves * weight
        shop.arrears = data[p + 10]
        shop.delinquent = shop.arrears ? pooled.delinquent : 0
        shop.disbursed = data[p + 11]
        shop.cost = data[p + 12]
        shop.profit = data[p + 13]
        shop.capacity = data[p + 14]
        shop.earningsTrend = data[p + 15]
        shop.turnoverTrend = data[p + 16]
        shop.raised = pooled.raised ? data[p + 17] : undefined
        shop.subsidy = data[p + 18]
      }
      return true
    },
  }
}
