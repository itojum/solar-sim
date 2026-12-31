import * as jobFields from './workplaceColumns'
import { decisionRow } from './firmDecisions'
import * as branchFacts from './branchFacts'
import { engine } from '../wasm/engine'
import { settleBooks } from './goodsPayWasm'
import { settleCash } from './business'
import { firmBranches, type Branch } from './firmBranches'
import { allocate, productionShare } from './plots'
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

function addEmployer(x: Business, e: Business) {
  x.reserves += e.reserves
  x.arrears! += e.arrears ?? 0
  x.delinquent = Math.max(x.delinquent ?? 0, e.delinquent ?? 0)
  jobFields.setPay(x, 'disbursed', jobFields.disbursed(x)! + (jobFields.disbursed(e) ?? 0))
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
    jobFields.setPay(x, 'disbursed', jobFields.payroll(x) ?? 0)
    settleCash(b, x, collected, plan, joint, market)
    return
  }
  syncEmployers(p, x)
  allocate(p, b, x)
  branchFacts.updateTrends(x)
  x.reserves = x.arrears = x.delinquent = jobFields.setPay(x, 'disbursed', 0)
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
  const firmRevenue = branchFacts.revenue(x)
  for (const l of p.lots) {
    const e = l.employer!
    const output = p.active ? productionShare(p, l) : l.units / 10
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
    e.capacity = (branchFacts.capacity(x) ?? 0) * rights
    e.subsidy = (x.subsidy ?? 0) * output
    e.losses = e.profit < 0 ? e.losses + 1 : 0
    jobFields.setState(e, l.stopped ? '休止' : e.losses >= 3 ? '減産' : '稼働')
    settleCash(
      b,
      e,
      collected * (firmRevenue ? l.sales / firmRevenue : output),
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
) {
  if (engine?.world) return settleBooks(engine.world, [{ b, name, x, collected, plan }])
  const branches = firmBranches(b, name)
  if (!branches) return paySite(b, name, x, collected, plan, b, x)
  if (!splitPayroll(branches, name)) return settleCash(b, x, collected, plan)
  alignCash(branches, x.reserves)
  const row = decisionRow(x)
  const profit = branchFacts.updateTrends(x, row?.columns.profit[row.id])
  const payroll = row ? row.columns.payroll[row.id] : (jobFields.payroll(x) ?? 0)
  x.reserves = x.arrears = x.delinquent = jobFields.setPay(x, 'disbursed', 0)
  const firmRevenue = branchFacts.revenue(x)
  for (const { site, shop, weight } of branches) {
    const share = firmRevenue
      ? (branchFacts.revenue(shop) ?? 0) / firmRevenue
      : weight
    // Payroll belongs to its workplace, even if no output sold there.
    const cost = branchFacts.setCost(
      shop,
      ((firmRevenue ?? 0) - profit - payroll) * share +
        (jobFields.payroll(shop) ?? 0),
    )
    branchFacts.setProfit(shop, (branchFacts.revenue(shop) ?? 0) - cost)
    branchFacts.setCapacity(shop, (branchFacts.capacity(x) ?? 0) * weight)
    shop.subsidy = (x.subsidy ?? 0) * weight
    paySite(site, name, shop, collected * share, plan * weight, b, x)
    addEmployer(x, shop)
  }
}
