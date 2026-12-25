import { clamp } from './core'
import type { Base, World } from './types'

// A local employment visa policy. The national preference for mobility
// moderates recruitment. Hiring shortages must persist and local jobseekers
// get priority when unemployment is high. No additional residents are created.
export function recruitment(w: World, b: Base) {
  const pressure = b.demography?.laborPressure ?? 0
  if (!pressure) return 0
  const host = w.factions[b.ownerId].values
  const openness = clamp(
    0.48 + 0.004 * host.trade + 0.002 * host.autonomy - 0.003 * host.military,
    1,
    0.15,
  )
  return (
    pressure *
    openness *
    clamp(1 - 8 * (b.labor?.unemployment ?? 0), 1) *
    clamp((70 - b.unrest) / 35, 1)
  )
}
