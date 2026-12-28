import { investable } from './investmentCash'
import type { Workshop } from './plots'
import type { Base, World } from './types'
import { spinOff } from './companies'

// Retain a running yearly sum and two full years only for potential entrants.
// A missed close or loss invalidates the entire sequence.
export type Track = {
  last: number
  months: number
  profit: number
  years: number[]
}
export function trackEntry(p: Workshop, day: number) {
  if (!p.streak || p.pledged || p.lots.length !== 1 || p.lots[0].owner) {
    p.track = undefined
    return
  }
  let t = p.track
  if (t?.last === day) return
  if (!t || t.last + 30 !== day)
    t = p.track = { last: day, months: 0, profit: 0, years: [] }
  t.last = day
  t.profit += p.lots[0].result
  if (++t.months === 12) {
    t.years.push(t.profit)
    if (t.years.length > 3) t.years.shift()
    t.profit = t.months = 0
  }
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
    p.streak < 36 ||
    t.years.length < 3 ||
    !(p.book > 0) ||
    !(x.revenue! > 0)
  )
    return 0
  const cost = p.book * 0.4
  if (investable(x) < cost || x.reserves < cost + 6 * (x.payroll ?? 0)) return 0
  // Value three tenths of the operation, allowing for monthly administration.
  const normal = Math.min(x.profit, t.years.reduce((a, b) => a + b, 0) / 36)
  return (0.3 * normal) / cost - 0.001
}
export function enter(w: World, b: Base, minimum: number) {
  let best = 1 / 60,
    choice = ''
  for (const name in b.plots) {
    const p = b.plots[name]
    if (p.last !== w.day || p.lots[0].sales < minimum) continue
    const rate = entryYield(b, name, w.day)
    if (rate > best) {
      best = rate
      choice = name
    }
  }
  if (choice) return spinOff(w, b, choice)
}
