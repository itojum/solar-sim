import { engine } from '../wasm/engine'
import { bodyIndex } from '../wasm/navigation'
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
  solver?: 'zig'
  level: number
  samples: Knot[]
  closest: number
  fuel: number
  peakPower: number
}
const mu = sqrtMu ** 2
function plus(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + t * b[0], a[1] + t * b[1], a[2] + t * b[2]]
}
const norm = (x: Vec3) => Math.sqrt(x[0] ** 2 + x[1] ** 2 + x[2] ** 2)
const delta = (x: Vec3, y: Vec3) =>
  Math.sqrt((x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2)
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
  const value = { position: NaN, velocity: NaN, acceleration: NaN }
  return (t: number) => {
    value.position = a + t * (u + t * (k + t * j))
    value.velocity = u + t * (2 * k + 3 * j * t)
    value.acceleration = 2 * k + 6 * j * t
    return value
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
  const command: Vec3 = [NaN, NaN, NaN]
  return (t: number): Vec3 => {
    if (t === lastTime) return command
    const { position: r, velocity: dr, acceleration: ddr } = radius(t)
    const { position: theta, velocity: o, acceleration: do2 } = angle(t)
    const { position: z, acceleration: ddz } = height(t)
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

// Only accepted trajectory samples may escape this integration. Reuse
// vectors for candidate stages and keep the original pairwise RK sums.
function stage(out: Vec3, initial: Vec3, slope: Vec3, h: number) {
  for (let j = 0; j < 3; j++) out[j] = initial[j] + h * slope[j]
  return out
}
function rkStep(x: Vec3, a: Vec3, b: Vec3, c: Vec3, d: Vec3, scale: number) {
  for (let j = 0; j < 3; j++)
    x[j] += scale * (a[j] + d[j] + 2 * (b[j] + c[j]))
}
function vector(): Vec3 {
  return [NaN, NaN, NaN]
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
  const p: Vec3 = [...x], u: Vec3 = [...v]
  const r = vector(), vb = vector(), vc = vector(), vd = vector()
  const a = vector(), b = vector(), c = vector(), e = vector()
  let m = 1000,
    closest = norm(x),
    peakPower = 0,
    valid = true
  const h = days / steps
  const samples: Knot[] = []
  const stride = Math.max(1, Math.ceil(steps / 64))
  function evaluate(out: Vec3, point: Vec3, t: number, mass: number) {
    const cmd = steer(t),
      a = norm(cmd) * kmPerSec,
      force = (mass * a) / 86.4
    const square = point[0] ** 2 + point[1] ** 2 + point[2] ** 2
    const distance = Math.sqrt(square)
    closest = Math.min(closest, distance)
    if (!(
      distance > solarExclusionAU &&
      force <= thrustLimit(d, distance) &&
      mass > 350
    ))
      valid = false
    peakPower = Math.max(peakPower, (force * d.exhaust) / (2 * d.efficiency))
    stage(out, cmd, point, -mu / square ** 1.5)
    return (mass * a) / d.exhaust
  }
  for (let i = 0; i < steps; i++) {
    const t = h * i
    if (keep && i % stride === 0) samples.push({ t, p: [...p], v: [...u] })
    const half = h / 2
    const lossA = evaluate(a, p, t, m)
    stage(vb, u, a, half)
    const lossB = evaluate(b, stage(r, p, u, half), t + half, m - (lossA * h) / 2)
    stage(vc, u, b, half)
    const lossC = evaluate(c, stage(r, p, vb, half), t + half, m - (lossB * h) / 2)
    stage(vd, u, c, h)
    const lossD = evaluate(e, stage(r, p, vc, h), t + h, m - lossC * h)
    if (!valid) return null
    // Also bound the gap between sampled points near the exclusion zone.
    if (closest <= solarExclusionAU + (h * Math.max(norm(u), norm(vd))) / 2)
      return null
    rkStep(p, u, vb, vc, vd, h / 6)
    rkStep(u, a, b, c, e, h / 6)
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

// Live selection and independent re-integration share the same trajectory
// layout. Copy each vector before the next request reuses the scratch space.
export function liveCruise(
  from: string, to: string, day: number, level: number,
  // A fixed duration requests verification. Otherwise compare the available
  // ballistic quote against the electric tug's launch windows.
  request: number | {engine: number; maxDv: number; lift: number; navigation: number; fast: Route | null},
): Route | null {
  const input = [bodyIndex(from), bodyIndex(to), day]
  if (typeof request === 'number') input.push(request, level)
  else {
    const { engine, maxDv, lift, navigation, fast } = request
    input.push(engine, level, maxDv, lift, navigation, fast?.depart ?? -1, fast?.arrive ?? -1, fast?.dv ?? -1)
  }
  const row = engine!.world!.run(18, input, 7 + 65 * 7)
  const count = row[3]
  if (!count) return typeof request === 'number' ? null : request.fast
  if (!Number.isInteger(count) || count < 2 || count > 65) throw Error('航路の標本数が不正です')
  const samples: Knot[] = []
  const vec = (i: number): Vec3 => [row[i],row[i+1],row[i+2]]
  for (let k = 7; k < 7 + count * 7; k += 7) samples.push({ t: row[k], p: vec(k+1), v: vec(k+4) })
  return {
    from, to, depart: row[0], arrive: row[1], dv: row[2],
    r1: [...samples[0].p], v1: [...samples[0].v],
    cruise: { solver: 'zig', level, samples, closest: row[4], peakPower: row[5], fuel: row[6] },
  }
}

// The solver's result is private. A quote and its subsequent validation
// can share the same integration without trusting a ship's mutable knots.
const references = new Memo<Route | null>(192)
function reference(
  from: string,
  to: string,
  depart: number,
  days: number,
  level: number,
  zig: boolean,
) {
  const key = (zig ? 'zig/' : '') + from + '/' + to + '/' + depart + '/' + days + '/' + level
  const saved = references.get(key)
  if (saved !== undefined) return saved
  return references.set(
    key,
    zig
      ? liveCruise(from, to, depart, level, days)
      : solveCruise(from, to, depart, days, level),
  )
}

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
  const zig = c.solver === 'zig' && !!engine?.world
  if (
    !Number.isFinite(days) ||
    !Number.isFinite(r.depart) ||
    !Number.isInteger(c.level) ||
    c.level < 2 ||
    c.level > 5
  )
    return false
  const check = reference(r.from, r.to, r.depart, days, c.level, zig)
  // TS can also load a Zig flight. Cross-runtime trig and log are not
  // bit-identical. Keep exact scalar checks within each original solver.
  const matches = (a: number, b: number) =>
    a === b ||
    (c.solver === 'zig' &&
      !zig &&
      Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)))
  if (
    !check ||
    !matches(check.dv, r.dv) ||
    !matches(check.cruise!.fuel, c.fuel) ||
    !matches(check.cruise!.closest, c.closest) ||
    !matches(check.cruise!.peakPower, c.peakPower) ||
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
function proposals(
  from: string,
  to: string,
  depart: number,
  level: number,
  transfer: number,
) {
  const key = from + '/' + to + '/' + depart + '/' + level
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
): Route | null {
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
  const route = reference(from, to, best.depart, best.days, level, false)
  if (
    !route ||
    route.dv > maxDv ||
    cost(route.dv, route.arrive, kit) + 0.06 >= budget
  )
    return fast
  const flight = route.cruise!
  const samples = flight.samples.map(({ t, p, v }): Knot => ({
    t,
    p: [...p],
    v: [...v],
  }))
  return {
    ...route,
    r1: [...route.r1],
    v1: [...route.v1],
    cruise: { ...flight, samples },
  }
}
