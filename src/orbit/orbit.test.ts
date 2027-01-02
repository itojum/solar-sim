import { describe, it, expect } from 'vitest'
import {
  position,
  propagate,
  grid,
  plan,
  solveRoute,
  shuttleRoute,
  type Route,
  velocity,
  lambert,
  isLocal,
  elementsAt,
  orbitPath,
  type Vec3,
} from './index'
import { kmPerSec, orbitalRadius } from './kepler'

const epoch = 9496.5
function distance(a: Vec3, b: Vec3) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

describe('JPL long-term ephemeris', () => {
  // JPL Horizons, 2026-01-01 00:00 TDB, heliocentric geometric vectors in J2000 ecliptic axes.
  // https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=9&CENTER=500%4010&EPHEM_TYPE=VECTORS&VEC_TABLE=1&OUT_UNITS=AU-D&CSV_FORMAT=YES&TLIST=2461041.5
  // COMMAND=1…9 are the planetary system barycenters. Values rounded to 10 decimal places.
  const horizons: Record<string, Vec3> = {
    mercury: [-0.2152013044, -0.4092076157, -0.0137032696],
    venus: [0.0888772496, -0.7217623823, -0.0150440566],
    earth: [-0.1742697585, 0.9677856743, -0.0000568661],
    mars: [0.3405796769, -1.3870020159, -0.0374172268],
    jupiter: [-1.6940030302, 4.9288827146, 0.0174262399],
    saturn: [9.5073433652, 0.2577384578, -0.3829355285],
    uranus: [9.8803179752, 16.8000154098, -0.0657197991],
    neptune: [29.8721200409, 0.5189394632, -0.6990671752],
    pluto: [19.2279188462, -29.652380033, -2.3875253755],
  }
  it.each(Object.entries(horizons))(
    'locates %s within 0.2% of its Horizons distance at the start epoch',
    (body, reference) => {
      expect(
        distance(position(body, epoch), reference) / Math.hypot(...reference),
      ).toBeLessThan(0.002)
    },
  )
  it('applies the quadratic Pluto correction after one century', () => {
    const p = elementsAt('pluto', 36525)
    expect(p.i).toBeCloseTo(17.14104761, 8)
    expect(p.mean).toBeCloseTo(
      238.96535011 + 145.18042903 - p.peri - 0.01262724,
      9,
    )
  })
  it('shares position and fixed-date ellipse orientation including lunar offset', () => {
    for (const body of [...Object.keys(horizons), 'moon']) {
      const path = orbitPath(body, epoch, 24)
      expect(path).toHaveLength(25)
      expect(path[0]).toEqual(position(body, epoch))
      expect(path[24]).toEqual(path[0])
      const { a, e, i, node } = elementsAt(body, epoch)
      const center: Vec3 =
        body === 'moon' ? position('earth', epoch) : [0, 0, 0]
      const n = (node * Math.PI) / 180
      for (const p of path) {
        const r = distance(p, center)
        expect(r).toBeGreaterThanOrEqual(a * (1 - e) - 1e-12)
        expect(r).toBeLessThanOrEqual(a * (1 + e) + 1e-12)
        expect(p[2] - center[2]).toBeCloseTo(
          Math.tan((i * Math.PI) / 180) *
            ((p[1] - center[1]) * Math.cos(n) -
              (p[0] - center[0]) * Math.sin(n)),
          10,
        )
      }
    }
  })
  it('keeps J2000 orientation and outer-planet corrections', () => {
    expect(
      distance(position('mars', 0), [1.39066086, -0.01397394, -0.03459015]),
    ).toBeLessThan(1e-8)
    expect(
      distance(
        position('neptune', epoch),
        [29.86791379, 0.49972138, -0.6985597],
      ),
    ).toBeLessThan(1e-8)
  })
})

describe('Solar transfers', () => {
  it('finds an eight-to-nine month Earth–Mars flight with a 7 km/s budget', () => {
    const flight = plan('earth', 'mars', epoch, 7)!
    const duration = flight.arrive - flight.depart
    expect(flight.dv).toBeLessThanOrEqual(7)
    expect(flight.depart).toBeGreaterThanOrEqual(epoch)
    expect(duration).toBeGreaterThanOrEqual(240)
    expect(duration).toBeLessThanOrEqual(275)
    expect(
      distance(
        propagate(flight.r1, flight.v1, duration),
        position('mars', flight.arrive),
      ),
    ).toBeLessThan(1e-8)
  })

  it('propagates Lambert states both ways for hyperbolic and elliptical transfers', () => {
    for (const days of [50, 190, 255, 340]) {
      const r1 = position('earth', epoch),
        r2 = position('mars', epoch + days)
      const { v1, v2 } = lambert(r1, r2, days)!
      expect(distance(propagate(r1, v1, days), r2)).toBeLessThan(1e-8)
      expect(distance(propagate(r2, v2, -days), r1)).toBeLessThan(1e-8)
    }
    expect(lambert([1, 0, 0], [-1, 0, 0], 200)).toBeNull()
  })

  it('reaches the target on fast, slow, long-arc and local transfers', () => {
    const legs: [string, string, number[]][] = [
      ['earth', 'mars', [30, 90, 200, 400, 700]],
      ['mars', 'vesta', [60, 300, 900]],
      ['earth', 'jupiter', [150, 600, 1500]],
      ['neptune', 'earth', [900, 4000]],
      ['earth', 'moon', [1, 3, 10, 40]],
      ['titania', 'miranda', [1, 5, 30]],
    ]
    for (const [from, to, durations] of legs)
      for (let start = epoch; start < epoch + 1200; start += 97)
        for (const days of durations) {
          const r1 = position(from, start),
            r2 = position(to, start + days)
          const solution = lambert(r1, r2, days, isLocal(from, to))
          expect(solution, `${from} ${to} ${start} ${days}`).not.toBeNull()
          expect(distance(propagate(r1, solution!.v1, days), r2)).toBeLessThan(
            1e-7,
          )
        }
  })

  it('handles the lunar and outer-system timescales', () => {
    for (const to of ['moon', 'jupiter', 'saturn', 'uranus', 'neptune']) {
      const route = plan('earth', to, epoch, to === 'moon' ? 5 : 25)!
      const dt = route.arrive - route.depart
      if (to === 'moon') expect(dt).toBeLessThanOrEqual(3)
      expect(
        distance(propagate(route.r1, route.v1, dt), position(to, route.arrive)),
      ).toBeLessThan(1e-8)
    }
  })

  it('matches uncached endpoints for fractional dates, slot collisions and edited routes', () => {
    const days = 190
    for (const day of [epoch, epoch, epoch + 0.25, epoch + 1024, epoch]) {
      const a = position('earth', day)
      const b = position('mars', day + days)
      const { v1, v2 } = lambert(a, b, days)!
      const route = solveRoute('earth', 'mars', day, days)!
      expect(route.r1).toEqual(a)
      expect(route.v1).toEqual(v1)
      expect(route.dv).toBeCloseTo(
        (distance(v1, velocity('earth', day)) +
          distance(v2, velocity('mars', day + days))) *
          kmPerSec,
        11,
      )
      route.r1[0] = 0
    }
  })

  it('preserves cached plans across different ship budgets and caller edits', () => {
    const route = plan('earth', 'mars', epoch, 12)!
    const expected = structuredClone(route)
    route.v1[0] = 0
    expect(plan('earth', 'mars', epoch, route.dv)).toEqual(expected)
    expect(plan('earth', 'mars', epoch, 4)).toBeNull()
    expect(plan('earth', 'mars', epoch, 21)!.arrive).toBeLessThanOrEqual(
      expected.arrive,
    )
    expect(plan('earth', 'mars', epoch, 12)).toEqual(expected)
  })

  it('preserves the first affordable lunar flight over overlapping search windows', () => {
    const day = epoch + 0.25
    const durations = [1, 2, 3, 4, 5, 6, 8, 10, 14, 20, 30, 42, 60]
    // Reference scan keeps every row, including failed and dominated offers.
    const columns = Array.from({ length: 66 }, (_, j) =>
      durations.map(
        (n) =>
          solveRoute('earth', 'moon', day + j, n) ??
          solveRoute('earth', 'moon', day + j, n + 1),
      ),
    )
    for (const limit of [20, 1, 6, 4, 15, Infinity]) {
      for (const shift of [0, 6, 1]) {
        let expected: Route | null = null
        for (const column of columns.slice(shift, shift + 60)) {
          const route = column.find((r) => r && r.dv <= limit)
          if (
            route &&
            (!expected ||
              route.arrive < expected.arrive ||
              (route.arrive === expected.arrive && route.dv < expected.dv))
          )
            expected = route
        }
        expect(plan('earth', 'moon', day + shift, limit)).toEqual(expected)
      }
    }
  })

  it('uses the parent epoch radius when screening satellite freight', () => {
    expect(orbitalRadius('moon')).toBe(elementsAt('earth', 0).a)
    expect(orbitalRadius('phobos')).toBe(elementsAt('mars', 0).a)
    expect(orbitalRadius('vesta')).toBe(elementsAt('vesta', 0).a)
    expect(orbitalRadius('sun')).toBe(0)
  })

  it('keeps shuttle vectors private across repeated launches and slot reuse', () => {
    const day = epoch + 0.25
    for (const t of [day, day, day + 1024, day]) {
      const shuttle = shuttleRoute('moon', t)
      expect(shuttle.r1).toEqual(position('moon', t))
      expect(shuttle.v1).toEqual(velocity('moon', t))
      shuttle.r1[0] = shuttle.v1[0] = 42
    }
  })

  it('samples the launch window on an absolute-day, row-major grid', () => {
    const { depart, duration, dv } = grid('earth', 'mars', epoch)
    const flight = plan('earth', 'mars', epoch, 7)!
    const row = duration.indexOf(flight.arrive - flight.depart)
    const column = depart.indexOf(flight.depart)
    expect(dv[row * 60 + column]).toEqual(flight.dv)
    expect(dv).toHaveLength(3600)
    expect(depart[0]).toEqual(epoch)
    expect(duration[59]).toBeGreaterThan(300)
    expect(Math.min(...dv)).toBeLessThan(6)
    // 428 of the 3,188 formerly feasible cells pass between 0.1 and 0.3 AU.
    expect(dv.filter(Number.isFinite)).toHaveLength(2760)
    expect(grid('earth', 'moon', epoch).duration[0]).toBe(1)
  })
})

it('keeps orbital elements and transfer velocities independent of later searches', () => {
  const earth = elementsAt('earth', epoch)
  const moon = position('moon', epoch)
  const route = solveRoute('earth', 'moon', epoch, 2)!
  const before = structuredClone({ earth, moon, route })
  expect(route).not.toBeNull()
  for (let i = 0; i < 6; i++) {
    position('moon', epoch + i)
    solveRoute('earth', 'mars', epoch + i, 180)
  }
  expect({ earth, moon, route }).toEqual(before)
})
