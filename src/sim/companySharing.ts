import * as jobFields from './workplaceColumns'
import { engine } from '../wasm/engine'
import { payWorkplaces } from './servicePayWasm'
import { emergencyAid } from './companyWasm'
import { trustBook } from './companyTrust'
import { companyBudget } from './companyCapital'
import { valuesOf } from './companyValues'
import type { Company } from './companies'
import type { Household } from './households'
import { operatingSites } from './workplaces'
import { availableCash } from './branchCash'
import { syncEmployers } from './servicePlots'
import { incomeRate } from './tax'
import type { World, Base } from './types'

// After-tax transfers, not a second payroll or public expenditure.
function distribute(groups: Household[], amount: number, count: number) {
  let people = 0
  for (let i = 0; i < count; i++) people += groups[i].population
  if (!(people > 0 && amount > 0)) return 0
  let left = amount
  for (let i = 0; i < count && people > 0; i++) {
    const g = groups[i]
    if (!g.population) continue
    const payment = left * (g.population / people)
    g.savings += payment
    g.companyTransfer = (g.companyTransfer ?? 0) + payment
    left -= payment
    people -= g.population
  }
  return amount - left
}

export function shareProfit(w: World, f: Company, fee: number) {
  const net = (f.reports?.flows.at(-1)?.[2] ?? 0) - fee
  const base = Math.min(net, f.lastIncome ?? 0, companyBudget(f))
  if (!(base > 0)) return
  let total = 0
  for (const r of f.branches) total += r.remitted ?? 0
  if (!total) return
  const v = valuesOf(w.seed, f)
  if (engine?.world) return emergencyAid(engine.world.run, w, f, base, total, v.publicGood)
  let aid = 0
  for (const r of f.branches) {
    if (!r.remitted) continue
    const b = w.bases[r.base], h = b?.households
    if (!h || b.unmanned || b.status === 'abandoned') continue
    const lot = b.plots?.[r.name]?.lots.find(l => l.owner === f.id)
    const shop = lot?.employer ?? b.businesses?.[r.name]
    if (!lot || lot.stopped || !shop || shop.arrears) continue
    const amount = base * (r.remitted / total)
    if (b.damage >= 0.25 || b.stock.food < 0.25 * b.reserves.food)
      aid += distribute(h.groups, amount * v.publicGood * 0.0005, h.groups.length)
  }
  if (aid > 0) trustBook(f).relief += aid / (0.05 * base) / 3
  f.cash -= aid
  f.lastIncome! -= aid
  f.relief = (f.relief ?? 0) + aid
}

// Set before financing and settlement. The regular payroll path then
// charges the operator and accounts for any missed wages, tax and insurance.
export function supplementWages(w: World, b: Base) {
  if (engine?.world) return payWorkplaces(engine.world, w, [[b]])
  const labor = b.labor
  if (!labor || !w.companies) return
  let total = 0
  for (const { plot: p, shop: x, employment } of operatingSites(b)) {
    if (!p || p.item < -1 || p.lots.length < 2) continue
    const inactive = employment
      ? !employment.columns.workers[employment.id] || employment.columns.state[employment.id] === jobFields.closedState
      : !x.workers || x.state === '閉鎖'
    if (inactive || !jobFields.payroll(x)) {
      for (const l of p.lots) l.premium = undefined
      continue
    }
    syncEmployers(p, x, w, b)
    let added = 0
    for (const l of p.lots) {
      const f = w.companies[l.owner], e = l.employer!
      if (!f || f.closed || f.overdue || f.defaulted || l.stopped ||
          !(l.result > 0) || !jobFields.workers(e) || !e.payroll || e.arrears) continue
      const free = availableCash(x, l, p) - 2 * e.payroll
      if (!(free > 0)) continue
      const share = valuesOf(w.seed, f).sharing / 100
      const pay = share * Math.min(0.08 * e.payroll, 0.1 * l.result, free)
      l.premium = pay
      e.payroll += pay
      added += pay
    }
    jobFields.setPay(x, 'payroll', jobFields.payroll(x)! + (added))
    jobFields.setPay(x, 'disbursed', jobFields.payroll(x))
    total += added
  }
  if (total) {
    labor.payroll += total
    labor.incomeTax = labor.payroll * (b.incomeRate ?? incomeRate)
  }
}
