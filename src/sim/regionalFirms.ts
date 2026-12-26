import { START_DAY } from './core'
import { settleBasics, reviewBasics } from './basicFacilities'
import { reinvest, reviewFactories } from './industrialPolicy'
import { reviewSlips, reviewYard, type YardActivity } from './yardBusiness'
import { chargeHomes, materialBills } from './invoices'
import { payFunds } from './equity'
import { installed } from './industry'
import { layOutBusiness } from './shapes'
import { incomeRate } from './tax'
import { dome } from './habitat'
import { isService } from './services'
import {
  firmBranches,
  openBranches,
  type Branch,
  type Branches,
} from './firmBranches'
import type { Base, Business, World } from './types'

// Only working cash, the production decision and the operating account
// are pooled. Buildings, employment contracts, equipment and loans retain
// their workplace identifiers. Closed estates must never finance entrants.
function combine(list: Branch[]) {
  const first = list[0].shop
  const pooled = layOutBusiness({
    state: '休止',
    reason: first.reason,
    rate: 0,
    profit: 0,
    losses: first.losses,
    reserves: 0,
    newHire: first.newHire,
    investor: first.investor,
  })
  let size = 0
  for (const part of list) size += part.weight
  for (const part of list) {
    const x = part.shop
    const weight = size > 0 ? part.weight / size : 1 / list.length
    part.weight = weight
    pooled.profit += x.profit
    pooled.rate += x.rate * weight
    pooled.losses = Math.min(pooled.losses, x.losses)
    pooled.reserves += x.reserves
    if (!x.newHire) pooled.newHire = undefined
    if (x.revenue !== undefined)
      pooled.revenue = (pooled.revenue ?? 0) + x.revenue
    pooled.cost = (pooled.cost ?? 0) + (x.cost ?? 0)
    pooled.capacity = (pooled.capacity ?? 0) + (x.capacity ?? 0)
    pooled.payroll = (pooled.payroll ?? 0) + (x.payroll ?? 0)
    pooled.earningsTrend =
      (pooled.earningsTrend ?? 0) + (x.earningsTrend ?? x.profit)
    pooled.turnoverTrend =
      (pooled.turnoverTrend ?? 0) + (x.turnoverTrend ?? x.revenue ?? 0)
    pooled.workers = (pooled.workers ?? 0) + (x.workers ?? 0)
    pooled.openings = (pooled.openings ?? 0) + (x.openings ?? 0)
    pooled.trainedLimit =
      (pooled.trainedLimit ?? 0) + (x.trainedLimit ?? x.openings ?? 0)
    pooled.hours = (pooled.hours ?? 0) + (x.hours ?? 0) * weight
    pooled.capitalBase = (pooled.capitalBase ?? 0) + (x.capitalBase ?? 0)
    pooled.originalBase = (pooled.originalBase ?? 0) + (x.originalBase ?? 0)
    pooled.expansion = (pooled.expansion ?? 0) + (x.expansion ?? 0) * weight
    pooled.delinquent = Math.max(pooled.delinquent ?? 0, x.delinquent ?? 0)
    pooled.arrears = (pooled.arrears ?? 0) + (x.arrears ?? 0)
    if (x.raised) pooled.raised = (pooled.raised ?? 0) + x.raised
    if (x.float) pooled.float = (pooled.float ?? 0) + x.float
    if (x.advanced) pooled.advanced = (pooled.advanced ?? 0) + x.advanced
    if (x.pit) {
      const pit = (pooled.pit ??= { units: 0, value: 0 })
      pit.units += x.pit.units
      pit.value += x.pit.value
    }
    if (x.robots) {
      const r = (pooled.robots ??= { units: 0, value: 0, share: 0 })
      r.units += x.robots.units
      r.value += x.robots.value
      r.share += x.robots.share * weight
    }
    for (const id in x.outside) {
      const held = (pooled.outside ??= {})
      held[id] = (held[id] ?? 0) + x.outside[id]
    }
  }
  if (list.every((part) => part.shop.rate === 1)) pooled.rate = 1
  pooled.state = pooled.rate === 1 ? '稼働' : pooled.rate > 0 ? '減産' : '休止'
  if (pooled.workers) pooled.wage = pooled.payroll! / pooled.workers
  return pooled
}

export function prepareRegionalFirms(market: Base, sites: Base[]) {
  const byName: Branches = {}
  const books: Record<string, Business> = {}
  for (const site of sites) {
    const weight = installed(site)
    for (const name in site.businesses) {
      const shop = site.businesses[name]
      if (shop.state === '閉鎖') {
        // Needed by forecasts of potential reopenings.
        books[name] ??= layOutBusiness({ ...shop })
        continue
      }
      ;(byName[name] ??= []).push({ site, shop, weight })
    }
  }
  for (const name in byName) books[name] = combine(byName[name])
  market.businesses = books
  openBranches(market, byName)
}

function postBranches(name: string, pooled: Business, sites: Branch[]) {
  // The regional firm pays its employees first. An unpaid wage or a
  // repayment belongs to the actual employee's workplace.
  const paid = pooled.disbursed ?? pooled.payroll ?? 0
  const due = pooled.payroll ?? 0
  const repaid = Math.max(0, paid - due)
  let prior = 0
  for (const { shop } of sites) prior += shop.arrears ?? 0
  const extra = Math.max(0, due - paid)
  for (const { site, shop, weight } of sites) {
    const payroll = shop.payroll ?? 0
    const unpaid = due ? extra * (payroll / due) : 0
    const recovery = prior ? repaid * ((shop.arrears ?? 0) / prior) : 0
    const l = site.labor
    if (l && (unpaid || recovery)) {
      l.payroll = Math.max(0, l.payroll - unpaid + recovery)
      l.incomeTax = l.payroll * (site.incomeRate ?? incomeRate)
      if (payroll && unpaid === payroll)
        l.paidWorkers = Math.max(
          0,
          (l.paidWorkers ?? l.employed) - (shop.workers ?? 0),
        )
    }
    shop.disbursed = payroll - unpaid + recovery
    const arrears = shop.arrears ?? 0
    shop.arrears = due
      ? Math.max(0, arrears - recovery + unpaid)
      : prior
        ? (arrears / prior) * (pooled.arrears ?? 0)
        : 0
    shop.delinquent = shop.arrears ? pooled.delinquent : 0
    shop.reserves = pooled.reserves * weight
    // Sales and cargo remain on the local books that earned them. Allocate
    // the pooled cost in the same proportions, so corporate tax on the sum
    // of branch profits equals the tax deducted from the joint cash balance.
    if (name === '造船所') shop.revenue = site.yardActivity?.sales ?? 0
    const share = pooled.revenue ? (shop.revenue ?? 0) / pooled.revenue : weight
    shop.cost = (pooled.cost ?? 0) * share
    shop.profit = (shop.revenue ?? 0) - shop.cost
    shop.capacity = (pooled.capacity ?? 0) * weight
    shop.losses = pooled.losses
    shop.newHire = pooled.newHire
    shop.state = pooled.state
    shop.reason = pooled.reason
    shop.rate = pooled.rate
    shop.earningsTrend = (pooled.earningsTrend ?? pooled.profit) * weight
    shop.turnoverTrend = (pooled.turnoverTrend ?? 0) * weight
    shop.raised = pooled.raised ? pooled.raised * weight : undefined
    shop.investor = pooled.investor
    const subsidy = (pooled.subsidy ?? 0) * weight
    shop.subsidy = subsidy
    site.subsidy = (site.subsidy ?? 0) + subsidy
    for (const id in pooled.outside) {
      ;(shop.outside ??= {})[id] = pooled.outside[id] * weight
    }
    if (name === '造船所' && site.yardActivity) {
      site.yardActivity.sales = site.yardActivity.cost = 0
      delete site.yardActivity.recruiting
    }
  }
}

function yardOrders(w: World, market: Base, sites: Base[]) {
  const orders: YardActivity = { sales: 0, cost: 0 }
  market.yardActivity = orders
  market.shipOrders = []
  market.buildUntil = 0
  const dock = market.facilities[5]
  if (!dock) return
  dock.level = 0
  for (const b of sites) {
    const a = b.yardActivity
    if (a?.quoted !== undefined && w.day - a.quoted > 90) delete a.quoted
    if (!b.facilities[5]?.level) continue
    if (b.shipOrders) market.shipOrders.push(...b.shipOrders)
    market.buildUntil = Math.max(market.buildUntil, b.buildUntil ?? 0)
    if (a) {
      reviewSlips(b, a, w.day)
      orders.sales += a.sales
      orders.cost += a.cost
      for (const key of ['quoted', 'recruiting'] as const)
        if (a[key] !== undefined)
          orders[key] = Math.max(orders[key] ?? -Infinity, a[key])
    }
    dock.level += b.facilities[5].level
  }
}

export function reviewRegionalFirms(
  w: World,
  market: Base,
  sites: Base[],
  pending: Array<() => void>,
) {
  const owner = w.factions[market.ownerId]
  const bills: Record<string, number> = {}
  market.repairs = { due: 0, used: 0 }
  market.fundDividends = undefined
  market.dividends = 0
  for (const b of sites) {
    b.subsidy = 0
    market.repairs.used += b.repairs?.used ?? 0
    const local = materialBills(b)
    chargeHomes(b, local)
    for (const name in local)
      if (name !== dome) bills[name] = (bills[name] ?? 0) + local[name]
  }
  yardOrders(w, market, sites)
  // A local project or a physical replacement may already have consumed
  // part of the month's cash since the production decision.
  for (const name in market.businesses) {
    const branches = firmBranches(market, name)
    if (!branches) continue
    let remaining = 0
    for (const { shop } of branches) remaining += shop.reserves
    market.businesses[name].reserves = remaining
  }
  const deposits = market.households?.groups.map((g) => g.savings)
  reviewFactories(w, market, owner, pending, bills)
  reviewYard(w, market, owner, pending, bills, true)
  reviewBasics(w, market, owner, true, bills)
  pending.push(() => {
    settleBasics(market, owner, false)
    payFunds(w, market)
    for (const name in market.businesses) {
      const branches = firmBranches(market, name)
      if (!branches) continue
      const x = market.businesses[name]
      if (isService(name) || name === '大学' || name === '研究所') {
        // Local investors may have participated in a buyout.
        let previous = 0
        for (const { shop } of branches) previous += shop.reserves
        if (previous > 0 && previous !== x.reserves)
          for (const { shop } of branches)
            shop.reserves *= x.reserves / previous
        continue
      }
      postBranches(name, x, branches)
    }
    for (const b of sites) {
      const fraction = b.population / market.population
      b.dividends = (b.dividends ?? 0) + (market.dividends ?? 0) * fraction
      if (deposits && b.households)
        for (let j = 0; j < deposits.length; j++) {
          const recovered = market.households!.groups[j].savings - deposits[j]
          if (recovered > 0)
            b.households.groups[j].savings += recovered * fraction
        }
      if ((w.day - START_DAY) % 90 === 0) reinvest(w, b, owner)
    }
  })
}
