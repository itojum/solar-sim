import { companyBudget } from './companyCapital'
import { valuesOf } from './companyValues'
import type { Company } from './companies'
import type { Household } from './households'
import type { World } from './types'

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
  let bonus = 0, aid = 0
  for (const r of f.branches) {
    if (!r.remitted) continue
    const b = w.bases[r.base], h = b?.households
    if (!h || b.unmanned || b.status === 'abandoned') continue
    const lot = b.plots?.[r.name]?.lots.find(l => l.owner === f.id)
    const shop = lot?.employer ?? b.businesses?.[r.name]
    if (!lot || lot.stopped || !shop || shop.arrears) continue
    const amount = base * (r.remitted / total)
    if ((shop.workers ?? 0) > 0)
      bonus += distribute(h.groups, amount * v.sharing * 0.001, 2)
    if (b.damage >= 0.25 || b.stock.food < 0.25 * b.reserves.food)
      aid += distribute(h.groups, amount * v.publicGood * 0.0005, h.groups.length)
  }
  f.cash -= bonus + aid
  f.lastIncome! -= bonus + aid
  f.sharedProfit = (f.sharedProfit ?? 0) + bonus
  f.relief = (f.relief ?? 0) + aid
}
