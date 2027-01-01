import type { Base } from './types'

// Only a tight labour market transmits unfilled vacancies to other sectors.
// Keep the premium bounded and base it on the previous closing.
export function tightness(l: Base['labor']) {
  if (!l?.force) return 0
  const scarcity = Math.max(0, 1 - l.unemployment / 0.02)
  return scarcity * (0.3 + 0.7 * Math.min(1, (l.staffingGapRate ?? 0) / 0.15))
}

// Imported engineering and equipment expand local contracting capacity.
// This is installed capital, never a second cash payment or free materials.
export function installWorks(b: Base) {
  if (b.externalInvestment)
    b.externalCapital = (b.externalCapital ?? 0) + b.externalInvestment
}
export function maintainWorks(b: Base) {
  if (!b.externalCapital) return
  const value = b.externalCapital * 0.99
  if (value < 1e-10) b.externalCapital = undefined
  else b.externalCapital = value
  if (b.damage > 0 && !b.blockade && b.maintenancePaid === 1)
    b.damage = Math.max(0, b.damage - 0.012 * support(b))
}
function support(b: Base) {
  const scale = Math.max(
    1,
    (b.labor?.reference ?? 0.15) * Math.max(1, b.labor?.force ?? 0),
  )
  const capital = b.externalCapital ?? 0
  return capital / (capital + scale * 0.3)
}
export function workRate(b: Base) {
  const delivery = 0.8 + 0.2 * (b.infrastructure?.coverage ?? 1)
  return (1 - 0.4 * tightness(b.labor)) * (1 + 0.35 * support(b)) * delivery
}
export function installment(b: Base, months: number, done: number) {
  return Math.min(workRate(b), Math.max(0, months - done))
}
