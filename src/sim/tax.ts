import { workplaces } from './workplaces'
import type { World } from './types'
import { YEAR } from './core'

// Operating profit is the taxable surplus. A loss in one facility neither
// generates a refund nor cancels a profitable neighbour's tax liability.
export const consumptionRate = 0.065
export const incomeRate = 0.2
export const corporateRate = 0.2
export function corporateTax(profit: number) {
  return Math.max(0, profit) * corporateRate
}
export function taxByOwner(w: World) {
  const payments: Record<string, number> = {}
  for (const id in w.bases) {
    const b = w.bases[id]
    if (!b.businesses || b.status === 'abandoned') continue
    let amount = 0
    for (const { name, shop: facility } of workplaces(b.businesses)) {
      if (facility.state === '閉鎖') continue
      const p = b.plots?.[name]
      facility.tax =
        p &&
        p.lots.length > 1 &&
        (p.item === -1 || (p.item >= 0 && p.lots.every((l) => l.employer)))
          ? p.lots.reduce((total, l) => total + corporateTax(l.result), 0)
          : corporateTax(facility.profit)
      amount += facility.tax
    }
    payments[b.ownerId] = (payments[b.ownerId] ?? 0) + amount
  }
  for (const id in payments) payments[id] *= YEAR / 30
  return payments
}
