import { engine } from '../wasm/engine'
import { settleBooks } from './goodsPayWasm'
import { settleCash } from './business'
import { firmBranches, type Branch, type RegionalRow } from './firmBranches'
import { allocate, outputWeight, productionShare } from './plots'
import { syncEmployers } from './servicePlots'
import type { Base, Business } from './types'

export function splitPayroll(branches: Branch[], name: string) {
  return branches.some(({ site }) => {
    const p = site.plots?.[name]
    return p && p.item >= 0 && p.lots.length > 1
  })
}

// Keep opening balances in their actual workplaces. A change outside the
// payroll (e.g. a joint cargo repayment) is posted only for its net amount.
export function alignCash(branches: Branch[], total: number) {
  let cash = 0
  for (const { shop } of branches) cash += shop.reserves
  if (cash === total) return
  for (const { shop, weight } of branches) {
    if (cash > total) shop.reserves *= total / cash
    else shop.reserves += (total - cash) * weight
  }
}

function trend(x: Business) {
  x.earningsTrend = (x.earningsTrend ?? x.profit) * 0.85 + x.profit * 0.15
  x.turnoverTrend =
    (x.turnoverTrend ?? x.revenue ?? 0) * 0.85 + (x.revenue ?? 0) * 0.15
}

function addEmployer(x: Business, e: Business) {
  x.reserves += e.reserves
  x.arrears! += e.arrears ?? 0
  x.delinquent = Math.max(x.delinquent ?? 0, e.delinquent ?? 0)
  x.disbursed! += e.disbursed ?? 0
}

function paySite(
  b: Base,
  name: string,
  x: Business,
  collected: number,
  plan: number,
  market: Base,
  joint: Business,
) {
  const p = b.plots?.[name]
  if (!p || p.item < 0 || p.lots.length < 2) {
    if (p && p.item >= 0 && p.lots.length === 1) p.lots[0].employer = undefined
    x.disbursed = x.payroll ?? 0
    settleCash(b, x, collected, plan, joint, market)
    return
  }
  syncEmployers(p, x)
  // Paying the workers changes cash and arrears, not hours already worked.
  const weight = outputWeight(p)
  allocate(p, b, x, weight)
  trend(x)
  x.reserves = x.arrears = x.delinquent = x.disbursed = 0
  // Stock and common operating items follow working equipment. Retained
  // contracts on a stopped line still carry their own wage obligations.
  const locked =
    plan +
    (x.customerFunds ?? 0) +
    (x.merchantDue ?? 0) +
    Math.max(x.advanced ?? 0, x.float ?? 0)
  let residualStock = x.stockChange ?? 0
  if (p.accounts)
    for (const l of p.lots)
      if (l.owner) residualStock -= p.accounts[l.owner]?.stockChange ?? 0
  for (const l of p.lots) {
    const e = l.employer!
    const output = p.active ? productionShare(p, l, weight) : l.units / 10
    const rights = l.units / 10
    e.disbursed = e.payroll
    e.revenue = l.sales
    e.profit = l.result
    e.cost = l.sales - l.result
    e.stockChange = p.accounts
      ? l.owner
        ? (p.accounts[l.owner]?.stockChange ?? 0)
        : residualStock
      : residualStock * output
    e.capacity = (x.capacity ?? 0) * rights
    e.subsidy = (x.subsidy ?? 0) * output
    e.losses = e.profit < 0 ? e.losses + 1 : 0
    e.state = l.stopped ? '休止' : e.losses >= 3 ? '減産' : '稼働'
    settleCash(
      b,
      e,
      collected * (x.revenue ? l.sales / x.revenue : output),
      locked * rights,
      joint,
      market,
    )
    addEmployer(x, e)
  }
}

// A district normally settles once and apportions the resulting wage gap.
// For independent employers settle once at each real workplace instead.
// Dividends still go to the joint register, wages to local households.
export function settleGoods(
  b: Base,
  name: string,
  x: Business,
  collected = 0,
  plan = 0,
  regional?: RegionalRow,
) {
  if (engine?.world) return settleBooks(engine.world, [{ b, name, x, collected, plan }])
  const branches = regional?.branches ?? firmBranches(b, name)
  if (!branches) return paySite(b, name, x, collected, plan, b, x)
  if (!(regional?.split ?? splitPayroll(branches, name)))
    return settleCash(b, x, collected, plan)
  alignCash(branches, x.reserves)
  trend(x)
  x.reserves = x.arrears = x.delinquent = x.disbursed = 0
  for (const { site, shop, weight } of branches) {
    const share = x.revenue ? (shop.revenue ?? 0) / x.revenue : weight
    // Payroll belongs to its workplace, even if no output sold there.
    shop.cost =
      ((x.revenue ?? 0) - x.profit - (x.payroll ?? 0)) * share +
      (shop.payroll ?? 0)
    shop.profit = (shop.revenue ?? 0) - shop.cost
    shop.capacity = (x.capacity ?? 0) * weight
    shop.subsidy = (x.subsidy ?? 0) * weight
    paySite(site, name, shop, collected * share, plan * weight, b, x)
    addEmployer(x, shop)
  }
}
