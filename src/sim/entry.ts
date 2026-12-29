import { investable } from './investmentCash'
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
}
export function trackEntry(p: Workshop, day: number) {
  if (!p.streak || p.pledged || p.lots.length !== 1 || p.lots[0].owner) {
    p.track = undefined
    return
  }
  let t = p.track
  if (t?.last === day) return
  if (!t || t.last + 30 !== day) {
    t = p.track = {
      last: day, months: 0, profit: NaN, years: [],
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
export function managementFee(capital: number, sales: number) {
  return Math.min(capital * 0.001, Math.max(0, sales) * 0.01)
}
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
    !(x.revenue! > 0)
  )
    return 0
  const cost = p.book * 0.3
  if (investable(x) < cost || x.reserves < cost + 6 * (x.payroll ?? 0)) return 0
  // Value two tenths of the operation, allowing for monthly administration.
  const normal = Math.min(x.profit, Math.min(...t.years) / 12)
  const fee = managementFee(cost, 0.2 * x.revenue!)
  return (0.2 * normal - fee) / cost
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
  let best = 1 / 60,
    choice = ''
  for (const name in b.plots) {
    const p = b.plots[name]
    if (p.last !== w.day || !sustainedSales(p, minimum)) continue
    const rate = entryYield(b, name, w.day)
    if (rate > best) {
      best = rate
      choice = name
    }
  }
  if (choice) return spinOff(w, b, choice, 2)
}
