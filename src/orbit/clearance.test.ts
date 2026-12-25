import { it, expect } from 'vitest'
import {
  plan,
  closestSolarAU,
  isRouteSafe,
  solarExclusionAU,
  grid,
  position,
  solveRoute,
  lambert,
  crossesSun,
  solarRadius,
  type Vec3,
} from './index'
import { sqrtMu } from './kepler'

// Independent polar-form orbit with known perihelion and true anomalies.
function state(peri: number, angle: number, e: number): [Vec3, Vec3] {
  const p = peri * (1 + e),
    radius = p / (1 + e * Math.cos(angle))
  const speed = sqrtMu / Math.sqrt(p)
  return [
    [radius * Math.cos(angle), radius * Math.sin(angle), 0],
    [-speed * Math.sin(angle), speed * (e + Math.cos(angle)), 0],
  ]
}
it('checks photosphere crossing analytically for elliptic, parabolic and hyperbolic paths', () => {
  for (const e of [0.83, 1, 1.54]) {
    for (const q of [0.99999, 1.00001]) {
      const p = q * solarRadius
      // The brief crossing is between the endpoints.
      expect(crossesSun(...state(p, -1, e), ...state(p, 0.4, e))).toBe(q < 1)
      expect(crossesSun(...state(p, -2, e), ...state(p, -1.4, e))).toBe(false)
      expect(crossesSun(...state(p, 0.8, e), ...state(p, 1.7, e))).toBe(false)
    }
  }
})
it('distinguishes an intervening periapsis from an apoapsis on long arcs', () => {
  const p = 0.8 * solarRadius
  expect(crossesSun(...state(p, -2.5, 0.9), ...state(p, 2.5, 0.9))).toBe(true)
  expect(crossesSun(...state(p, 1.4, 0.9), ...state(p, 5, 0.9))).toBe(false)
  expect(crossesSun(...state(p, -2, 0.9), ...state(p, -2.5, 0.9))).toBe(true)
})
it('marks unsafe dates as infeasible in both fixed-date booking and chart generation', () => {
  const depart = 9920.5,
    days = 6
  const r1 = position('earth', depart),
    r2 = position('mars', depart + days)
  const raw = lambert(r1, r2, days)!
  expect(crossesSun(r1, raw.v1, r2, raw.v2)).toBe(true)
  expect(solveRoute('earth', 'mars', depart, days)).toBeNull()
  const window = grid('earth', 'mars', 9496.5)
  const row = window.duration.indexOf(days),
    col = window.depart.indexOf(depart)
  expect(window.dv[row * 60 + col]).toBe(Infinity)
})

it('guards a 0.1 AU thermal exclusion zone before booking or loading a flight', () => {
  expect(solarExclusionAU).toEqual(0.1)
  const g = grid('earth', 'mars', 9496.5)
  let rejected = 0,
    accepted = 0
  for (let i = 0; i < g.dv.length; i++) {
    const depart = g.depart[i % 60],
      days = g.duration[Math.floor(i / 60)]
    const r1 = position('earth', depart),
      r2 = position('mars', depart + days)
    const sol = lambert(r1, r2, days)
    if (!sol) continue
    const old = {
      from: 'earth',
      to: 'mars',
      r1,
      v1: sol.v1,
      depart,
      arrive: depart + days,
      dv: g.dv[i],
    }
    const safe = isRouteSafe(old)
    expect(safe).toBe(Number.isFinite(g.dv[i]))
    if (!safe && !crossesSun(r1, sol.v1, r2, sol.v2)) rejected++
    if (safe) accepted++
  }
  expect(accepted).toBeGreaterThan(0)
  expect(rejected).toBeGreaterThan(0)
  expect(isRouteSafe(plan('earth', 'mars', 9496.5, 7)!)).toBe(true)
})
it('reports true minimum solar distance even if a projected track overlaps the sun', () => {
  const r = plan('earth', 'mars', 9496.5, 75)!
  const distance = closestSolarAU(r)
  expect(distance).toBeGreaterThan(solarExclusionAU)
  expect(distance).toBeLessThanOrEqual(Math.hypot(...r.r1))
  const start = 9920.5,
    end = start + 6,
    r1 = position('earth', start)
  const v1 = lambert(r1, position('mars', end), 6)!.v1
  expect(
    closestSolarAU({ ...r, r1, v1, depart: start, arrive: end }),
  ).toBeLessThan(solarExclusionAU)
})
