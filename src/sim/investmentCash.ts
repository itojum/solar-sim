import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import type { Base, Business } from './types'
import { material } from './materialId'

// Customer advances and cargo credit pay for deliveries, never fixed assets.
export function investable(
  x: Business,
  purpose: 'expansion' | 'renewal' = 'expansion',
  payroll = jobFields.payroll(x) ?? 0,
) {
  if (x.arrears || x.wageClaim || x.subsidy || jobFields.state(x) === '閉鎖') return 0
  // Recurring equipment orders already have per-period spending limits.
  const buffer =
    purpose === 'expansion' ? 0.45 * (branchFacts.capacity(x) ?? 0) : 0
  return Math.max(
    0,
    x.reserves -
      Math.max(payroll, buffer) -
      (x.customerFunds ?? 0) -
      (x.merchantDue ?? 0) -
      Math.max(x.advanced ?? 0, x.float ?? 0),
  )
}

export function extensionCost(b: Base, x: Business, units: number) {
  return lineCost(b, units, branchFacts.capacity(x) ?? 0, x.expansion ?? 0)
}

function lineCost(b: Base, units: number, capacity: number, expansion: number) {
  return units * b.plant!.price[material] + capacity * (0.1 + 0.15 * expansion)
}

// Requote at each close. Only the cash for one viable line is withheld.
// No balance is transferred and a vanished opportunity releases the money.
export function investmentPlan(b: Base, x: Business, i: number) {
  if (!(branchFacts.profit(x) > 0) || x.arrears || x.wageClaim || x.subsidy) return 0
  return expansionBudget(b, i, branchFacts.capacity(x) ?? 0, x.expansion ?? 0)
}

export function expansionBudget(b: Base, i: number, capacity: number, expansion: number) {
  const p = b.plant
  if (
    !p ||
    i < 5 ||
    b.blockade ||
    b.damage > 0.1 ||
    (b.maintenancePaid ?? 1) < 1 ||
    b.status === 'declining' ||
    b.status === 'evacuating' ||
    !(p.made[i] > 0) ||
    !(p.target[i] > p.stock[i])
  )
    return 0
  const price = Math.max(
    p.price[i],
    p.inquiries?.[i] ? (p.netback?.[i] ?? 0) : 0,
  )
  const margin = price - (p.productionCost?.[i] ?? Infinity)
  if (!(margin > 0)) return 0
  const units =
    (b.industry ?? (b.unmanned ? 100 : Math.max(0.02, b.population / 1000))) *
    0.019
  const cost = lineCost(b, units, capacity, expansion)
  const sales = Math.min(
    p.target[i] - p.stock[i],
    (0.05 * p.made[i]) / (1 + expansion),
  )
  return 120 * sales * margin >= cost ? cost : 0
}
