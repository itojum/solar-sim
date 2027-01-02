import * as branchFacts from './branchFacts'
import { investable } from './investmentCash'
import { availableCash } from './branchCash'
import type { Workshop } from './plots'
import type { Base, World } from './types'
import { spinOff } from './companies'

// Retain a running yearly sum and up to three full years only for potential entrants.
// A missed close or loss invalidates the entire sequence.
export type Track = {
  last: number
  months: number
  profit: number
  years: number[]
  turnover?: number
  annualSales?: number[]
  units?: number
}
// Only the cooperative can launch another operator. Service and office
// branches continue to require a single owner. Keep a cooperative remainder.
export function founder(p: Workshop) {
  const l = p.lots[0]
  if (!l || l.owner || l.stopped || l.units <= 2) return
  if (p.lots.length === 1) return l
  if (p.item >= 0 && p.lots.length === 2 && l.employer &&
      !l.employer.arrears && !l.operating && l.result > 0 && l.made > 0)
    return l
}

export function trackEntry(p: Workshop, day: number) {
  const lot = founder(p)
  if (!p.streak || p.pledged || !lot) {
    p.track = undefined
    return
  }
  let t = p.track
  if (t?.last === day) return
  if (!t || t.last + 30 !== day || (t.units ?? 10) !== lot.units) {
    t = p.track = {
      last: day, units: lot.units, months: 0, profit: NaN, years: [],
      turnover: NaN, annualSales: undefined,
    }
    t.profit = 0
  }
  // A legacy partial block has no sales history. Wait for the next
  // complete block instead of reconstructing it from current revenue.
  if (!t.months) t.turnover = 0
  if (t.turnover != null) t.turnover += p.lots[0].sales
  t.last = day
  t.profit += p.lots[0].result
  if (++t.months === 12) {
    if (t.turnover != null) {
      const samples = (t.annualSales ??= [])
      samples.push(t.turnover / 12)
      if (samples.length > 3) samples.shift()
    }
    t.years.push(t.profit)
    if (t.years.length > 3) t.years.shift()
    t.profit = t.months = 0
  }
}
export function managementFee(capital: number, sales: number, workers = 0) {
  const turnover = Math.max(0, sales)
  const basic = Math.min(capital * 0.001, turnover * 0.01)
  if (workers <= 100_000) return basic
  const layers = Math.min(8, Math.log2(workers / 100_000))
  return basic + turnover * (0.0005 * layers)
}
// Payroll periods a cooperative must still hold in cash after the investment.
// Service employers normally carry one or two; asking for more kept growing
// facilities from separating until they were already among the largest employers.
export const foundingReserve = 2
export function entryYield(b: Base, name: string, day: number) {
  const p = b.plots?.[name],
    x = b.businesses?.[name],
    t = p?.track
  if (
    !p ||
    !x ||
    !t ||
    t.last !== day ||
    p.streak < 24 ||
    t.years.length < 2 ||
    !(p.book > 0) ||
    !(branchFacts.revenue(x)! > 0)
  )
    return 0
  const l = founder(p)
  if (!l || l.units !== (t.units ?? 10)) return 0
  const cost = p.book * 0.3
  if (p.lots.length > 1 && (availableCash(x, l, p) < cost ||
      l.employer!.reserves < cost + foundingReserve * (l.employer!.payroll ?? 0))) return 0
  if (investable(x) < cost || x.reserves < cost + foundingReserve * (x.payroll ?? 0)) return 0
  const fraction = 2 / l.units
  const normal = Math.min(l.result, Math.min(...t.years) / 12)
  const workers = l.employer?.workers ?? (x.workers ?? 0) * l.units / 10
  const fee = managementFee(cost, fraction * l.sales, fraction * workers)
  return (fraction * normal - fee) / cost
}
export function sustainedSales(p: Workshop, minimum: number) {
  const years = p.track?.annualSales
  return (
    p.lots[0].sales >= minimum &&
    years !== undefined && years.length >= 2 &&
    years.every((average) => average >= minimum)
  )
}
export function enter(w: World, b: Base, minimum: number) {
  const choices: { name: string; rate: number }[] = []
  for (const name in b.plots) {
    const p = b.plots[name]
    if (p.last !== w.day || !sustainedSales(p, minimum)) continue
    const rate = entryYield(b, name, w.day)
    if (rate > 1 / 60) choices.push({ name, rate })
  }
  // Stable ties keep the original plot order. Only one founding per site.
  for (const { name } of choices.sort((a, b) => b.rate - a.rate)) {
    const company = spinOff(w, b, name, 2)
    if (company) return company
  }
}
