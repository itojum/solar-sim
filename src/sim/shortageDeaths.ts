import type { Base } from './types'

// Food and heat can briefly be substituted in cities. A pressurised
// habitat needs continuous power regardless of yesterday's provision.
export function emergencyRate(
  kind: Base['kind'],
  coverage: number,
  water: number,
  power: number,
  food: number,
  oxygen: number,
) {
  const provision = kind === 'city' ? 1 - 0.5 * coverage : 1
  const total = water + provision * (power + food) + oxygen
  const worst = Math.max(water, provision * power, provision * food, oxygen)
  // Overlapping crises endanger many of the same residents.
  return (kind === 'colony' ? 0.00047 : 0.00016) * (worst + 0.5 * (total - worst))
}

function blank() {
  return {
    ordinary: 0,
    war: 0,
    water: 0,
    power: 0,
    food: 0,
    oxygen: 0,
    residual: 0,
  }
}

type Losses = Record<Base['kind'], ReturnType<typeof blank>>
// Optional synchronous offline observer. No save fields or daily scans.
export let observingLosses: Losses | undefined
export function auditLosses<T>(run: () => T) {
  const prior = observingLosses
  const losses = { city: blank(), colony: blank(), station: blank() }
  observingLosses = losses
  try {
    return { ...run(), losses }
  } finally {
    observingLosses = prior
  }
}

export function allocateLosses(
  row: ReturnType<typeof blank>,
  ordinary: number,
  war: number,
  direct: number,
  water: number,
  power: number,
  food: number,
  oxygen: number,
) {
  row.ordinary += ordinary
  row.war += war
  const sum = water + power + food + oxygen
  if (!sum) {
    row.residual += direct
    return
  }
  const scale = direct / sum
  row.water += scale * water
  row.power += scale * power
  row.food += scale * food
  row.oxygen += scale * oxygen
}
