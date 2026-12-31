import * as jobFields from './workplaceColumns'
import type { Company } from './companies'
import type { Business, World } from './types'
import type { Lot, Workshop } from './plots'

// Only observations since the previous quarterly closing are retained.
export type Trust = {
  score: number
  paid: number
  unpaid: number
  relief: number
  supplied: number
  fulfilled: number
  missed: number
}
export function trustBook(f: Company) {
  return (f.trust ??= {
    score: 50, paid: 0, unpaid: 0, relief: 0, supplied: 0, fulfilled: 0, missed: 0,
  })
}

export function observeEmployer(f: Company, l: Lot, shop: Business, shortage: boolean) {
  const t = trustBook(f)
  const e = l.employer
  const staff = e ?? shop
  if (staff.arrears) t.unpaid++
  else if (jobFields.payroll(staff) && (jobFields.disbursed(staff) ?? 0) >= jobFields.payroll(staff)!) t.paid++
  if (shortage && l.made > 0 && l.sales > 0 && l.result <= 0) t.supplied++
}

export function closeTrust(f: Company) {
  const t = trustBook(f)
  // A larger branch network cannot multiply the quarterly reward.
  const pay = t.unpaid ? -2 : t.paid ? 0.15 : 0
  const service = Math.min(1, t.relief) + (t.supplied ? 0.5 : 0)
  const contracts = t.missed ? -2 : t.fulfilled ? 1 : 0
  const change = Math.max(-3, Math.min(2, pay + service + contracts))
  const score = 50 + 0.96 * (t.score - 50) + change
  t.score = Math.max(0, Math.min(100, Math.round(score * 100) / 100))
  t.paid = t.unpaid = t.relief = t.supplied = t.fulfilled = t.missed = 0
}

export function trustSignal(f?: Company) {
  return ((f?.trust?.score ?? 50) - 50) / 50
}

// Market offers and occupations are pooled at the actual workplace.
// Cooperative shares stay neutral. No search outside its operating lots.
export function workplaceSignal(companies: World['companies'], p?: Workshop) {
  if (!companies || !p || p.lots.length < 2) return 0
  let sum = 0, units = 0
  for (const lot of p.lots) {
    if (lot.stopped) continue
    units += lot.units
    if (lot.owner) sum += lot.units * trustSignal(companies[lot.owner])
  }
  return units ? sum / units : 0
}
