import { asteroids } from '../data/asteroids'
import { environments, type Environment } from '../data/environments'
import { bodies } from './core'
import type { Faction, World } from './types'

// Engineering thresholds are game tuning values. Fleet range and launch
// windows are checked separately by the actual route solver.
export function requirements(e: Environment) {
  const cold = Math.max(0, -e.temp - 80)
  const heat = Math.max(0, e.temp - 60)
  const life = Math.max(
    1,
    Math.ceil(cold / 48) + 1,
    Math.ceil(heat / 135) + 1,
    e.radiation + (e.activity >= 4 ? 1 : 0),
    e.gravity < 0.01 ? 5 : e.gravity < 0.1 ? 4 : e.gravity < 0.5 ? 3 : 1,
  )
  const terraform = Math.max(
    1,
    Math.ceil(e.pressure / 24),
    e.activity - 1,
    Math.ceil(heat / 145),
    Math.ceil(cold / 65),
  )
  const mining = Math.max(
    1,
    e.gravity < 0.01 ? 3 : e.gravity < 0.1 ? 2 : 1,
    Math.ceil((e.activity + e.radiation) / 3),
    Math.ceil(cold / 65),
  )
  return {
    // Artificial gravity and anchored structures limit usable housing space.
    capacityRatio: Math.min(1, Math.max(0.002, e.gravity / 1.2) ** 0.86),
    life,
    terraform,
    mining,
    ground: e.medium === 'ice' || e.medium === 'rock',
  }
}
// Annual wear without inspection, sealing and parts replacement. Storms,
// volcanic and radiation events add damage separately. Pressure approximates
// the additional impact of corrosion in dense atmospheres.
export function annualExposure(e: Environment) {
  return (
    0.012 +
    e.radiation * 0.005 +
    e.activity * 0.006 +
    Math.abs(e.temp - 15) * 0.00008 +
    Math.min(0.04, e.pressure * 0.004)
  )
}
export const conditions = Object.fromEntries(
  Object.entries(environments).map(([id, e]) => [
    id,
    { ...requirements(e), exposure: annualExposure(e) },
  ]),
)
export function settlement(
  id: string,
  f: Faction,
): 'colony' | 'mine' | 'blocked' {
  const req = conditions[id]
  if (asteroids[id])
    return f.tech.mining >= 3 && f.tech.automation >= 2 && f.tech.energy >= 2
      ? 'mine'
      : 'blocked'
  if (!req?.ground || f.tech.mining < req.mining) return 'blocked'
  if (f.tech.life >= req.life && f.tech.terraform >= req.terraform)
    return 'colony'
  // Remote construction requires autonomous machinery and a stable surface.
  if (
    f.tech.mining >= Math.max(4, req.mining) &&
    f.tech.terraform >= req.terraform - 1
  )
    return 'mine'
  return 'blocked'
}

// Orbital elevators require propulsion and shipbuilding tier 4 and a
// developed industrial base. Completed habitat expansions demonstrate
// that further terrain can be built on. The surveys survive evacuation.
export function siteLimit(w: Pick<World, 'bases'>, bodyId: string) {
  const natural = bodies[bodyId]?.slots ?? 0
  if (natural < 2 || conditions[bodyId].capacityRatio < 0.5) return natural
  const maxExtra = natural >= 5 ? 2 : 1
  let extra = 0
  for (const id in w.bases) {
    const b = w.bases[id]
    if (
      b.bodyId === bodyId &&
      !b.ring &&
      !b.unmanned &&
      (b.housingProjects ?? 0) > 0 &&
      b.facilities[6]?.level >= 1
    ) {
      if (++extra === maxExtra) break
    }
  }
  return natural + extra
}
