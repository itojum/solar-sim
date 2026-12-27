import { realPower } from '../powers'
import { residentialCoverage } from './housing'
import { ringSeats } from './frontier'
import { installedTech } from './methods'
import { environments } from '../data/environments'
import { moons } from '../data/moons'
import { bodies, clamp } from './core'
import { conditions } from './environment'
import type { Base, Faction } from './types'

// Housing estimates, not measured carrying capacities. Reserve a share of the
// surface even for marginal sites not yet surveyed. No settlement can expand
// its land grant merely by growing its population or industrial plant.
const radii: Record<string, number> = {
  moon: 1737,
  mars: 3389,
  mercury: 2439,
  venus: 6052,
  pluto: 1188,
}
function district(id: string) {
  const body = bodies[id],
    e = environments[id]
  const radius = moons[id]?.radius ?? radii[id]
  const req = conditions[id]
  if (!radius || !body.slots || !req.ground || req.life > 5)
    return { core: 0, outer: 0 }
  const area = (4 * Math.PI * radius * radius) / body.slots
  // A compact prefabricated core (at most one km²). Further development
  // can enclose about 0.2% of the district at 8,000 people per built km².
  const core = Math.min(1, 0.004 * area) * 8000
  const heat = Math.max(0, Math.abs(e.temp - 15) - 35) / 100
  const shielding =
    1 +
    0.22 * e.radiation +
    0.1 * e.activity +
    0.18 * heat * heat +
    0.05 * e.pressure
  const anchors = 0.16 + 0.84 * Math.sqrt(Math.min(1, e.gravity / 3.7))
  const water = Math.min(1, 0.15 + 0.9 * body.yield[0])
  const aerostat = e.pressure > 30 ? 0.1 : 1
  return { core, outer: (area * 16 * anchors * water * aerostat) / shielding }
}
const districts = Object.fromEntries(
  Object.keys(bodies).map((id) => [id, district(id)]),
)

// Old city saves predate land shares. Undo the previous expansion formula
// using the recorded number of housing projects. Store the estimate once
// before the next project, so additional construction cannot change land area.
const previousScale = [1]
export function cityShare(b: Base) {
  if (b.earthShare !== undefined) return b.earthShare
  const n = Math.floor(clamp(b.housingProjects ?? 0, 4096))
  for (let i = previousScale.length - 1; i < n; i++)
    previousScale.push(previousScale[i] * (1 + 0.035 / Math.sqrt(1 + 0.14 * i)))
  // A city can cover much less than 4% of Earth. A per-city floor would
  // allocate more land simply because the population was subdivided.
  return clamp(b.capacity / (8_200_000_000 * 1.55 * previousScale[n]), 0.35)
}

export function habitatLimit(b: Base, f: Faction) {
  if (b.unmanned) return 0
  const extra = b.works?.ringSeats ?? 0
  if (b.ring) return ringSeats(b.ring) + extra
  const t = installedTech(b, 3, f)
  const progress = clamp(
    (0.45 * (t.life - 1) +
      0.35 * (t.terraform - 1) +
      0.2 * ((installedTech(b, 2, f).energy ?? 1) - 1)) /
      4,
    1,
  )
  if (b.kind === 'city') {
    // Each city represents a national region. The 104 million km² of
    // habitable land are shared in proportion to the founding populations.
    return (
      extra + Math.floor(104_000_000 * cityShare(b) * (123 + 38 * progress))
    )
  }
  if (b.kind === 'station')
    return extra + Math.floor(40 + 8000 * progress * progress)
  const land = districts[b.bodyId]
  return (
    extra +
    (land
      ? Math.floor(land.core + land.outer * (0.08 + 0.92 * progress * progress))
      : 0)
  )
}

export function usableCapacity(b: Base, f: Faction) {
  return Math.floor(
    Math.min(b.capacity + (b.works?.ringSeats ?? 0), habitatLimit(b, f)) *
      residentialCoverage(b),
  )
}

export const dome = '居住ドーム'
export function housingExpansion(b: Base, f: Faction) {
  if (b.ring) return
  const limit = habitatLimit(b, f) - (b.works?.ringSeats ?? 0)
  const remaining = Math.floor(limit - b.capacity - (b.housing?.pending ?? 0))
  if (remaining <= 0 || b.capacity <= 0) return
  const built = b.capacity / limit
  const gravity = b.kind === 'colony' ? conditions[b.bodyId].capacityRatio : 1
  const scale = Math.sqrt(1 + (b.housingProjects ?? 0) * 0.14)
  const growth = b.kind === 'city' ? 0.035 : 0.23 * realPower(gravity, 0.35)
  // Later projects reach progressively more inaccessible land. More costly
  // civil works buy fewer beds, and construction ends at the physical limit.
  const added = Math.min(
    remaining,
    Math.ceil((b.capacity * growth * realPower(1 - built, 0.8)) / scale),
  )
  return { added, costFactor: 1 + 1.7 * built * built }
}
