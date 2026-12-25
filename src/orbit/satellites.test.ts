import { it, expect, describe } from 'vitest'
import { moons, childrenOf } from '../data/moons'
import {
  systemOf,
  isLocal,
  elementsAt,
  orbitPath,
  orbitalPeriod,
  position,
  plan,
  solveRoute,
  propagate,
  grid,
  type Vec3,
} from './index'
const date = 9496.5
function offset(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

describe('planetary satellites', () => {
  it.each(Object.entries(moons))(
    'places %s around its planet in the shared ecliptic frame',
    (body, m) => {
      const r = position(body, date),
        p = position(m.parent, date)
      expect(systemOf(body)).toBe(m.parent)
      expect(isLocal(body, 'earth')).toBe(false)
      expect(orbitalPeriod(body)).toBe(m.period)
      const path = orbitPath(body, date, 24)
      expect(path[0]).toEqual(r)
      expect(path[24]).toEqual(r)
      for (const point of path) {
        const km = Math.hypot(...offset(point, p)) * 149597870.7
        expect(km).toBeGreaterThan(m.a * (1 - m.e) - 1e-5)
        expect(km).toBeLessThan(m.a * (1 + m.e) + 1e-5)
      }
      const end = date + m.period
      const after = offset(position(body, end), position(m.parent, end))
      expect(Math.hypot(...offset(after, offset(r, p)))).toBeLessThan(1e-11)
    },
  )
  it('orders satellite lists by ascending orbital radius', () => {
    for (const parent of new Set(Object.values(moons).map((m) => m.parent))) {
      const axes = childrenOf(parent).map((id) => moons[id].a)
      expect(axes).toEqual([...axes].sort((a, b) => a - b))
    }
  })
  it.each(['phobos', 'amalthea', 'mimas'])(
    'resolves fractional orbits and one-day transfers for %s',
    (id) => {
      const body = moons[id]
      expect(body.period).toBeLessThan(1)
      const halfDay = date + body.period * 0.5
      const first = offset(position(id, date), position(body.parent, date))
      const half = offset(position(id, halfDay), position(body.parent, halfDay))
      expect(Math.hypot(...offset(first, half)) * 149597870.7).toBeGreaterThan(
        1.98 * body.a,
      )
      for (const start of [date, date + 1, date + 3650]) {
        const s = solveRoute(body.parent, id, start, 1)!
        expect(s.dv).toBeGreaterThan(0)
        expect(s.dv).toBeLessThan(75)
        const dest = propagate(s.r1, s.v1, 1)
        expect(
          Math.hypot(...offset(dest, position(id, start + 1))),
        ).toBeLessThan(1e-8)
      }
    },
  )
  it('represents retrograde orbits in the ecliptic plane', () => {
    for (const body of [
      'titania',
      'oberon',
      'miranda',
      'ariel',
      'umbriel',
      'triton',
      'charon',
    ]) {
      const parent = systemOf(body),
        path = orbitPath(body, date, 4),
        p = position(parent, date)
      const [x, y] = offset(path[0], p),
        [u, v] = offset(path[1], p)
      expect(elementsAt(body, date).i).toBeGreaterThan(90)
      expect(x * v - u * y).toBeLessThan(0)
    }
  })
  it('solves short local flights between planets and satellites or between sibling satellites', () => {
    const bodies = [
      ...new Set([
        ...Object.keys(moons),
        ...Object.values(moons).map((m) => m.parent),
      ]),
    ]
    for (const from of bodies)
      for (const to of bodies) {
        if (!isLocal(from, to) || from === to) continue
        const flight = plan(from, to, date, 75)!
        expect(flight, from + ' to ' + to).toBeTruthy()
        const dt = flight.arrive - flight.depart
        const separationBound = (moons[from]?.a ?? 0) + (moons[to]?.a ?? 0)
        const maxDays = separationBound > 3e6 ? 12 : 3
        expect(dt, from + ' to ' + to).toBeLessThanOrEqual(maxDays)
        expect(flight.dv).toBeLessThanOrEqual(75)
        expect(solveRoute(from, to, flight.depart, dt)).toEqual(flight)
        const final = propagate(flight.r1, flight.v1, dt)
        expect(
          Math.hypot(...offset(final, position(to, flight.arrive))),
        ).toBeLessThan(1e-8)
      }
  })
  it('uses the parent heliocentric launch period while targeting each individual satellite', () => {
    for (const to of Object.keys(moons)) {
      const flight = plan('earth', to, date, 40)!
      expect(flight, to).toBeTruthy()
      const final = propagate(
        flight.r1,
        flight.v1,
        flight.arrive - flight.depart,
      )
      expect(
        Math.hypot(...offset(final, position(to, flight.arrive))),
      ).toBeLessThan(1e-8)
    }
    const { depart, duration, dv } = grid('titania', 'oberon', date)
    expect(depart[59]).toBe(date + 59)
    expect(duration[0]).toBe(1)
    expect(dv.filter(Number.isFinite).length).toBeGreaterThan(3550)
  })
})
