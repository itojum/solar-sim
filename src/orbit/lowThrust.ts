import {
  kmPerSec,
  sqrtMu,
  position,
  velocity,
  type Vec3,
  orbitalRadius,
  isLocal,
} from './kepler'
import { boost, cruise, thrustLimit, type Drive } from './drive'
import type { Route } from './index'
import { Memo } from './cache'

export const solarExclusionAU = 0.1
export type Knot = { t: number; p: Vec3; v: Vec3 }
export type Cruise = {
  level: number
  samples: Knot[]
  closest: number
  fuel: number
  peakPower: number
}
const mu = sqrtMu ** 2
const gravity = (r: Vec3) => -mu / (r[0] ** 2 + r[1] ** 2 + r[2] ** 2) ** 1.5
function plus(a: Vec3, b: Vec3, t: number, out: Vec3 = [0, 0, 0]): Vec3 {
  out[0] = a[0] + t * b[0]
  out[1] = a[1] + t * b[1]
  out[2] = a[2] + t * b[2]
  return out
}
const norm = (x: Vec3) => Math.sqrt(x[0] ** 2 + x[1] ** 2 + x[2] ** 2)
const delta = (x: Vec3, y: Vec3) => norm(plus(x, y, -1))
// Cubic Hermite reference for radius, unwrapped longitude and height.
// Guidance is feed-forward: only the integrated state can certify rendezvous.
function polar(p: Vec3, v: Vec3) {
  const r = Math.hypot(p[0], p[1])
  return {
    r,
    theta: Math.atan2(p[1], p[0]),
    dr: (p[0] * v[0] + p[1] * v[1]) / r,
    omega: (p[0] * v[1] - p[1] * v[0]) / (r * r),
  }
}
function spline(a: number, b: number, u: number, v: number, d: number) {
  const k = ((3 * (b - a)) / d - 2 * u - v) / d,
    j = (u + v - (2 * (b - a)) / d) / (d * d)
  const result: Vec3 = [0, 0, 0]
  return (t: number) => {
    result[0] = a + t * (u + t * (k + t * j))
    result[1] = u + t * (2 * k + 3 * j * t)
    result[2] = 2 * k + 6 * j * t
    return result
  }
}
function guidance(x: Vec3, v: Vec3, y: Vec3, w: Vec3, days: number) {
  const a = polar(x, v),
    b = polar(y, w)
  const tau = 2 * Math.PI,
    revolutions = Math.round(
      (((a.omega + b.omega) * days) / 2 + a.theta - b.theta) / tau,
    )
  const radius = spline(a.r, b.r, a.dr, b.dr, days)
  const angle = spline(
    a.theta,
    b.theta + revolutions * tau,
    a.omega,
    b.omega,
    days,
  )
  const height = spline(x[2], y[2], v[2], w[2], days)
  // The RK4 midpoint is visited twice. Only the command is independent
  // of the changing position and mass, and only on this guidance curve.
  let lastTime = NaN
  const command: Vec3 = [0, 0, 0]
  return (t: number): Vec3 => {
    if (t === lastTime) return command
    const [r, dr, ddr] = radius(t),
      [theta, o, do2] = angle(t),
      [z, , ddz] = height(t)
    const c = Math.cos(theta),
      s = Math.sin(theta),
      g = -mu / (r * r + z * z) ** 1.5
    const radial = ddr - r * (o * o + g),
      tangent = 2 * dr * o + r * do2
    lastTime = t
    command[0] = radial * c - tangent * s
    command[1] = radial * s + tangent * c
    command[2] = ddz - z * g
    return command
  }
}

// Preserve the pairwise sums of the four RK stages without allocating
// three intermediate vectors for each position and velocity update.
function rkStep(
  x: Vec3,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  d: Vec3,
  scale: number,
): Vec3 {
  return [
    x[0] + scale * (a[0] + d[0] + 2 * (b[0] + c[0])),
    x[1] + scale * (a[1] + d[1] + 2 * (b[1] + c[1])),
    x[2] + scale * (a[2] + d[2] + 2 * (b[2] + c[2])),
  ]
}

// RK4. State in AU, days and kg. F = m a and dm/dt = -F / v_exhaust.
// Reject infeasible commands rather than adjusting the destination after flight.
export function integrate(
  x: Vec3,
  v: Vec3,
  days: number,
  steps: number,
  d: Drive,
  steer: (t: number) => Vec3 = () => [0, 0, 0],
  keep = true,
) {
  let p = x,
    u = v,
    m = 1000,
    closest = norm(x),
    peakPower = 0,
    valid = true
  const h = days / steps
  const samples: Knot[] = []
  const stride = Math.max(1, Math.ceil(steps / 64))
  // The four stages need distinct accelerations and velocities. The
  // trial position can be overwritten after each evaluation. Never alias
  // a published knot, the input vectors or the guidance callback's result.
  const trial: Vec3 = [0, 0, 0]
  const vb: Vec3 = [0, 0, 0], vc: Vec3 = [0, 0, 0], vd: Vec3 = [0, 0, 0]
  const a: Vec3 = [0, 0, 0], b: Vec3 = [0, 0, 0]
  const c: Vec3 = [0, 0, 0], e: Vec3 = [0, 0, 0]
  function evaluate(r: Vec3, t: number, mass: number, acceleration: Vec3) {
    const cmd = steer(t),
      a = norm(cmd) * kmPerSec,
      force = (mass * a) / 86.4
    const distance = norm(r)
    closest = Math.min(closest, distance)
    if (!(
      distance > solarExclusionAU &&
      force <= thrustLimit(d, distance) &&
      mass > 350
    ))
      valid = false
    peakPower = Math.max(peakPower, (force * d.exhaust) / (2 * d.efficiency))
    plus(cmd, r, gravity(r), acceleration)
    return (mass * a) / d.exhaust
  }
  for (let i = 0; i < steps; i++) {
    const t = h * i
    if (keep && i % stride === 0) samples.push({ t, p, v: u })
    const lossA = evaluate(p, t, m, a)
    plus(u, a, h / 2, vb)
    const lossB = evaluate(
      plus(p, u, h / 2, trial), t + h / 2, m - (lossA * h) / 2, b,
    )
    plus(u, b, h / 2, vc)
    const lossC = evaluate(
      plus(p, vb, h / 2, trial), t + h / 2, m - (lossB * h) / 2, c,
    )
    plus(u, c, h, vd)
    const lossD = evaluate(plus(p, vc, h, trial), t + h, m - lossC * h, e)
    if (!valid) return null
    // Also bound the gap between sampled points near the exclusion zone.
    if (closest <= solarExclusionAU + (h * Math.max(norm(u), norm(vd))) / 2)
      return null
    p = rkStep(p, u, vb, vc, vd, h / 6)
    u = rkStep(u, a, b, c, e, h / 6)
    m -= (h * (lossA + 2 * lossB + 2 * lossC + lossD)) / 6
  }
  samples.push({ t: days, p, v: u })
  return {
    p,
    v: u,
    m,
    samples,
    closest,
    peakPower,
    dv: d.exhaust * Math.log(1000 / m),
  }
}

// Bound per-offer CPU by steps, not a hard-coded distance to the Sun.
function stepDays(a: number, b: number) {
  return Math.min(30, Math.min(a, b) ** 1.5 * 1.5)
}
const maxSteps = 2048
export const distanceTolerance = 2e-6,
  velocityTolerance = 0.001
export function solveCruise(
  from: string,
  to: string,
  depart: number,
  days: number,
  level: number,
  step = stepDays(orbitalRadius(from), orbitalRadius(to)),
): Route | null {
  const d = cruise[level - 2]
  if (
    !d ||
    !(days > 0 && step > 0 && days / step <= maxSteps) ||
    isLocal(from, to)
  )
    return null
  const arrive = depart + days,
    r1 = position(from, depart),
    v1 = velocity(from, depart)
  const y = position(to, arrive),
    w = velocity(to, arrive)
  const steer = guidance(r1, v1, y, w, days)
  // Cheap envelope test before any full integration.
  if (
    (norm(steer(0)) * kmPerSec) / 0.0864 > thrustLimit(d, norm(r1)) ||
    (norm(steer(days)) * kmPerSec) / 0.0864 > 2.86 * thrustLimit(d, norm(y))
  )
    return null
  const flight = integrate(r1, v1, days, Math.ceil(days / step), d, steer)
  if (
    !flight ||
    flight.m < 400 ||
    delta(flight.p, y) > distanceTolerance ||
    delta(flight.v, w) * kmPerSec > velocityTolerance
  )
    return null
  const { samples, closest, peakPower, dv } = flight
  return {
    from,
    to,
    depart,
    arrive,
    r1,
    v1,
    dv,
    cruise: { level, samples, closest, peakPower, fuel: 1 - flight.m / 1000 },
  }
}
export function cruisePosition(c: Cruise, elapsed: number): Vec3 {
  const samples = c.samples
  let lo = 0,
    hi = samples.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (samples[mid].t < elapsed) lo = mid
    else hi = mid
  }
  const a = samples[lo],
    b = samples[hi],
    d = b.t - a.t
  const t = Math.min(1, Math.max(0, (elapsed - a.t) / d)),
    s = t * t * (3 - 2 * t)
  return plus(
    plus(plus(a.p, plus(b.p, a.p, -1), s), a.v, d * t * (1 - t) ** 2),
    b.v,
    d * t * t * (t - 1),
  )
}

const references = new Memo<Route | null>(128)
export function verifyCruise(r: Route) {
  const c = r.cruise
  if (
    !c ||
    !(c.closest > solarExclusionAU) ||
    c.samples.length < 2 ||
    c.fuel <= 0 ||
    c.fuel > 0.6
  )
    return false
  // Every quote on this booking repeats the same integration. Keep a private
  // copy, never handed to a ship, so an altered route cannot match itself.
  const days = r.arrive - r.depart
  const key = [r.from, r.to, r.depart, days, c.level].join('/')
  let check = references.get(key)
  if (check === undefined)
    check = references.set(
      key,
      solveCruise(r.from, r.to, r.depart, days, c.level),
    )
  if (
    !check ||
    check.dv !== r.dv ||
    check.cruise!.fuel !== c.fuel ||
    check.cruise!.closest !== c.closest ||
    check.cruise!.peakPower !== c.peakPower ||
    delta(r.r1, check.r1) > 1e-12 ||
    delta(r.v1, check.v1) > 1e-12
  )
    return false
  const knots = check.cruise!.samples
  return (
    knots.length === c.samples.length &&
    knots.every((sample, i) => {
      const knot = c.samples[i]
      return (
        sample.t === knot.t &&
        delta(sample.p, knot.p) < 1e-10 &&
        delta(sample.v, knot.v) < 1e-10
      )
    })
  )
}

// Screen the thrust, tank and economic envelope with a 12-panel trapezoidal
// estimate first. Never use the estimate as an accepted trajectory.
type Proposal = { depart: number; days: number; dv: number }
function screen(
  r: Vec3,
  origin: Vec3,
  to: string,
  depart: number,
  days: number,
  d: Drive,
) {
  const y = position(to, depart + days)
  const steer = guidance(r, origin, y, velocity(to, depart + days), days)
  let dv = 0
  for (let i = 0; i <= 12; i++) {
    const a = norm(steer((days * i) / 12)) * kmPerSec
    const radius = i === 0 ? norm(r) : i === 12 ? norm(y) : 1
    if (
      (a / 0.0864) * Math.exp(-dv / d.exhaust) >
      1.15 * thrustLimit(d, radius)
    )
      return null
    dv += ((a * days) / 12) * (i === 0 || i === 12 ? 0.5 : 1)
    if (dv > d.exhaust * 1.1) return null
  }
  return { depart, days, dv }
}
const cache = new Memo<Proposal[]>(512)
const solutions = new Memo<Route | null>(64)
function proposals(
  from: string,
  to: string,
  depart: number,
  level: number,
  transfer: number,
) {
  const key = [from, to, depart, level].join('/')
  const saved = cache.get(key)
  if (saved) return saved
  const rows: Proposal[] = []
  const r = position(from, depart),
    origin = velocity(from, depart)
  for (const factor of [1, 1.55, 2.1]) {
    const offer = screen(
      r,
      origin,
      to,
      depart,
      Math.round(transfer * factor),
      cruise[level - 2],
    )
    if (offer) rows.push(offer)
  }
  return cache.set(key, rows)
}

// Compare normalized propellant + vessel occupancy against the fastest
// ballistic route. No low-thrust candidates for urgent or passenger service.
export function freightRoute(
  fast: Route | null,
  from: string,
  to: string,
  day: number,
  engine: number,
  level: number,
  maxDv: number,
  lift = 0,
  nav = 1,
) {
  const a = orbitalRadius(from),
    b = orbitalRadius(to)
  if (level < 2 || isLocal(from, to) || !(a > 0 && b > 0)) return fast
  const kit = cruise[level - 2]
  const base = boost[engine - 1]
  const launchRatio = Math.expm1(lift / base.exhaust)
  const cost = (v: number, date: number, d: Drive) => {
    const delay = 0.00085 * (date - day)
    if (d === base)
      return (
        Math.expm1((lift + v * (1 - 0.035 * (nav - 1))) / base.exhaust) + delay
      )
    const fuel = -Math.expm1(-v / d.exhaust)
    return (fuel + launchRatio) / (1 - fuel - d.mass / 1000) + delay
  }
  const budget = fast ? cost(fast.dv, fast.arrive, base) : Infinity
  const start = Math.ceil((day - 0.5) / 90) * 90 + 0.5
  const transfer = (Math.PI * ((a + b) / 2) ** 1.5) / sqrtMu
  if (
    transfer > maxSteps * stepDays(a, b) ||
    budget < launchRatio + 0.00085 * transfer + 0.06
  )
    return fast
  let best: Proposal | undefined,
    score = budget
  for (const depart of [start, start + 90, start + 180]) {
    for (const q of proposals(from, to, depart, level, transfer)) {
      if (q.days > maxSteps * stepDays(a, b) || q.dv > maxDv * 1.03) continue
      const price = cost(q.dv, q.depart + q.days, kit) + 0.06
      if (price < score) {
        score = price
        best = q
      }
    }
  }
  if (!best) return fast
  const key = [from, to, best.depart, best.days, level].join('/')
  let route = solutions.get(key)
  if (route === undefined)
    route = solutions.set(
      key,
      solveCruise(from, to, best.depart, best.days, level),
    )
  if (
    !route ||
    route.dv > maxDv ||
    cost(route.dv, route.arrive, kit) + 0.06 >= budget
  )
    return fast
  return { ...route }
}
