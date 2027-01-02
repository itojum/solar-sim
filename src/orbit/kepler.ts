import elements from './elements.json'
import { moons, parentOf } from '../data/moons'
import { orientation, satelliteEpoch } from './satelliteEpoch'

/** Inertial J2000 ecliptic coordinates. Distances in AU, time in days, speed in AU/day. */
export type Vec3 = [number, number, number]
export const sqrtMu = 0.01720209895
const kmPerAu = 149597870.7
export const kmPerSec = kmPerAu / 86400
export const radians = Math.PI / 180
const tau = 2 * Math.PI

// https://ssd.jpl.nasa.gov/planets/approx_pos.html, Tables 2a and 2b.
// Pluto (not on current JPL web page): Standish, Tables 8.10.3 and 8.10.4
// https://spsweb.fltops.jpl.nasa.gov/portaldataops/mpg/MPG_Docs/Source%20Docs/Standish-Chap-8.pdf#page=28
// a, e, I, mean longitude, longitude of perihelion, ascending node.
// The secular terms are extrapolated for gameplay outside −3000…+3000.
type Row = { epoch: number[]; rate: number[]; extra?: number[] }
const table: Record<string, Row> = elements

export function systemOf(body: string) {
  return parentOf(body) ?? body
}
export function isLocal(from: string, to: string) {
  return systemOf(from) === systemOf(to)
}
// Freight screening uses the fixed epoch radius, not today's ephemeris.
// Resolve parent bodies once for the finite catalogue of ports.
const radii: Record<string, number> = Object.create(null)
for (const id of [...Object.keys(table), ...Object.keys(moons), 'moon'])
  radii[id] = table[systemOf(id)]?.epoch[0] ?? 0

/** Heliocentric size of the entire planetary system used for launch windows. */
export function orbitalRadius(body: string) {
  return radii[body] ?? 0
}

function eccentricAnomaly(mean: number, e: number) {
  const m = (mean % 360) * radians
  let u = m + e * Math.sin(m)
  for (let i = 0; i < 12; ++i) {
    const delta = (u - e * Math.sin(u) - m) / (1 - e * Math.cos(u))
    u -= delta
    if (Math.abs(delta) < 1e-13) break
  }
  return u
}

type OrbitalElements = {
  a: number
  e: number
  i: number
  node: number
  peri: number
  mean: number
}

/** Distances in AU. Angles in degrees. Peri is the longitude of perihelion. */
export function elementsAt(body: string, day: number): OrbitalElements {
  return readElements(body, day, emptyElements())
}

function emptyElements(): OrbitalElements {
  return { a: NaN, e: NaN, i: NaN, node: NaN, peri: NaN, mean: NaN }
}
function readElements(body: string, day: number, out: OrbitalElements) {
  if (body === 'sun') {
    out.a = out.e = out.i = out.node = out.peri = out.mean = 0
    return out
  }
  if (body === 'moon') {
    // Lunar elements are geocentric, with mean apsidal and nodal precession.
    out.a = 0.002569555
    out.e = 0.0549
    out.i = 5.145
    out.node = 125.04455 - 0.05295377 * day
    out.peri = 83.353 + 0.111404 * day
    out.mean = 134.9634 + 13.064993 * day
    return out
  }
  const satellite = moons[body]
  if (satellite) {
    const [i, node, arg, phase] = orientation[body]
    const mean = phase + (360 * (day - satelliteEpoch)) / satellite.period
    out.a = satellite.a / kmPerAu
    out.e = satellite.e
    out.i = i
    out.node = node
    out.peri = (node + arg) % 360
    out.mean = mean
    return out
  }
  const { epoch, rate, extra } = table[body]
  const t = day / 36525
  const a = epoch[0] + rate[0] * t
  // Keep extrapolation finite even tens of millennia outside the table.
  const e = Math.min(0.99, Math.max(0, epoch[1] + rate[1] * t))
  const inc = epoch[2] + rate[2] * t
  const peri = epoch[4] + rate[4] * t
  const node = epoch[5] + rate[5] * t
  let mean = epoch[3] + rate[3] * t - peri
  if (extra) {
    const [b, c, s, f] = extra
    const phase = t * f * radians
    mean += b * t * t + c * Math.cos(phase) + s * Math.sin(phase)
  }
  out.a = a
  out.e = e
  out.i = inc
  out.node = node
  out.peri = peri
  out.mean = mean
  return out
}

function point(el: OrbitalElements, u: number, offset?: Vec3): Vec3 {
  const { a, e } = el,
    inc = el.i * radians,
    node = el.node * radians,
    arg = (el.peri - el.node) * radians
  const x = a * (Math.cos(u) - e),
    y = a * Math.sqrt(1 - e * e) * Math.sin(u)
  const cw = Math.cos(arg),
    sw = Math.sin(arg),
    cn = Math.cos(node),
    sn = Math.sin(node)
  const p = cw * x - sw * y,
    q = sw * x + cw * y
  const v: Vec3 = [
    cn * p - sn * q * Math.cos(inc),
    sn * p + cn * q * Math.cos(inc),
    q * Math.sin(inc),
  ]
  if (offset) {
    v[0] = offset[0] + v[0]
    v[1] = offset[1] + v[1]
    v[2] = offset[2] + v[2]
  }
  return v
}

// Resolve the parent first. Only this non-recursive last step uses
// the scratch elements. Positions and public elementsAt results are owned.
const orbit = emptyElements()
export function position(body: string, day: number): Vec3 {
  if (body === 'sun') return [0, 0, 0]
  const parent = parentOf(body)
  const offset = parent ? position(parent, day) : undefined
  const el = readElements(body, day, orbit)
  return point(el, eccentricAnomaly(el.mean, el.e), offset)
}

/** Fixed-epoch ellipse, sampled uniformly in eccentric anomaly. Both ends coincide with the body. */
export function orbitPath(body: string, day: number, segments = 360): Vec3[] {
  if (!Number.isInteger(segments) || segments < 3)
    throw new RangeError('At least three segments required')
  const parent = parentOf(body)
  const offset = parent ? position(parent, day) : undefined
  const el = elementsAt(body, day)
  const start = eccentricAnomaly(el.mean, el.e)
  const path = Array.from({ length: segments }, (_, i) =>
    point(el, start + (tau * i) / segments, offset),
  )
  path.push([...path[0]])
  return path
}

export function velocity(body: string, day: number): Vec3 {
  const h = 0.001,
    a = position(body, day - h),
    b = position(body, day + h)
  return [
    (b[0] - a[0]) / (2 * h),
    (b[1] - a[1]) / (2 * h),
    (b[2] - a[2]) / (2 * h),
  ]
}

export function orbitalPeriod(body: string) {
  if (body === 'moon') return 27.321661
  if (moons[body]) return moons[body].period
  return (tau * orbitalRadius(body) ** 1.5) / sqrtMu
}
