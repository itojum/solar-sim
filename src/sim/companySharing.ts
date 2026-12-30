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
import { resolveBranches, type BranchView } from './companyReports'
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

export function shareProfit(w: World, f: Company, fee: number, branches?: BranchView[]) {
  const net = (f.reports?.flows.at(-1)?.[2] ?? 0) - fee
  const base = Math.min(net, f.lastIncome ?? 0, companyBudget(f))
  if (!(base > 0)) return
  let total = 0
  for (const r of f.branches) total += r.remitted ?? 0
  if (!total) return
  const v = valuesOf(w.seed, f)
  if (engine?.world) return emergencyAid(engine.world.run, w, f, base, total, v.publicGood)
  let aid = 0
  const rows = branches ?? resolveBranches(w, f)
  for (let i = 0; i < f.branches.length; i++) {
    const r = f.branches[i]
    if (!r.remitted) continue
    const { b, l: lot, x } = rows[i]
    const h = b?.households
    if (!h || b.unmanned || b.status === 'abandoned') continue
    if (!(b.damage >= 0.25 || b.stock.food < 0.25 * b.reserves.food)) continue
    const shop = lot?.employer ?? x
    if (!lot || lot.stopped || !shop || shop.arrears) continue
    const amount = base * (r.remitted / total)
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
  const shops = operatingSites(b)
  for (let i = 0; i < shops.length; i++) {
    const p = shops[i].plot
    if (!p || p.item < -1 || p.lots.length < 2) continue
    const x = shops[i].shop
    if (!x.workers || !x.payroll || x.state === '閉鎖') {
      for (const l of p.lots) l.premium = undefined
      continue
    }
    syncEmployers(p, x, w, b)
    let added = 0
    for (let j = 0; j < p.lots.length; j++) {
      const l = p.lots[j], e = l.employer!
      if (!l.owner || l.stopped || !(l.result > 0) || !e.workers || !e.payroll || e.arrears)
        continue
      const f = w.companies[l.owner]
      if (!f || f.closed || f.overdue || f.defaulted) continue
      const free = availableCash(x, l, p) - 2 * e.payroll
      if (!(free > 0)) continue
      const share = valuesOf(w.seed, f).sharing / 100
      const pay = share * Math.min(0.08 * e.payroll, 0.1 * l.result, free)
      l.premium = pay
      e.payroll += pay
      added += pay
    }
    x.payroll += added
    x.disbursed = x.payroll
    total += added
  }
  if (total) {
    labor.payroll += total
    labor.incomeTax = labor.payroll * (b.incomeRate ?? incomeRate)
  }
}
