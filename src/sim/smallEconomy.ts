import { onDuty } from './rotation'
import type { Base } from './types'

export type EconomyTier = 'mine' | 'outpost' | 'colony' | 'city'

// Promotion follows existing population milestones for industrial products
// and employment protection. A temporary dip of up to 20% keeps the tier.
export function economyTier(b: Base): EconomyTier {
  if (b.unmanned) return 'mine'
  if (b.kind === 'city' || b.population >= 100000 ||
      (b.economyTier === 'city' && b.population >= 80000)) return 'city'
  if (b.population >= 20000 ||
      ((b.economyTier === 'colony' || b.economyTier === 'city') &&
        b.population >= 16000)) return 'colony'
  return 'outpost'
}

// Leave all books in place. Only change when the next matching round runs.
// Opening calibration never calls this function. An old save with no tier
// gets a complete auction before any abbreviated payroll can be posted.
export function reviewEmployment(b: Base, day: number, reasons: number) {
  const previous = b.economyTier
  const tier = economyTier(b)
  b.economyTier = tier
  if (previous !== tier || tier === 'city' || b.labor?.settledDay !== day - 30)
    return true
  if (tier === 'mine' ? mineDisruption(b) : reasons || b.criticalMonths) return true
  return onDuty(b, day, tier === 'colony' ? 2 : 3)
}

// A robotic mine needs power and transport, not food or oxygen.
function mineDisruption(b: Base) {
  return !!b.blockade || b.damage >= 0.25 ||
    b.stock.energy < 0.22 * b.reserves.energy
}

export function methodPeriod(b: Base) {
  if (b.economyTier === 'mine') return mineDisruption(b) ? 3 : 6
  return b.economyTier === 'outpost' && !b.labor?.emergencyReasons &&
    !b.criticalMonths ? 6 : 3
}
