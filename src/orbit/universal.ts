import { sqrtMu, type Vec3 } from './kepler'

export function dot(a: Vec3, b: Vec3) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
function mix(a: Vec3, b: Vec3, x: number, y: number, out: Vec3 = [NaN, NaN, NaN]) {
  out[0] = a[0] * x + b[0] * y
  out[1] = a[1] * x + b[1] * y
  out[2] = a[2] * x + b[2] * y
  return out
}

export function transferWork() {
  const v1: Vec3 = [NaN, NaN, NaN]
  const v2: Vec3 = [NaN, NaN, NaN]
  return { y: NaN, velocities: { v1, v2 } }
}

// Stumpff functions at χ²/a. Series avoid cancellation near parabolic motion.
function C(z: number) {
  if (Math.abs(z) < 1e-3) return 0.5 - z * (1 / 24 - z * (1 / 720 - z / 40320))
  if (z > 0) return (2 * Math.sin(Math.sqrt(z) * 0.5) ** 2) / z
  return (1 - Math.cosh(Math.sqrt(-z))) / z
}
function S(z: number) {
  if (Math.abs(z) < 1e-3)
    return 1 / 6 - z * (1 / 120 - z * (1 / 5040 - z / 362880))
  if (z > 0) {
    const k = Math.sqrt(z)
    return (1 - Math.sin(k) / k) / z
  }
  const k = Math.sqrt(-z)
  return (1 - Math.sinh(k) / k) / z
}

/** Solar zero-revolution transfer. Local flights use the short branch even if retrograde. */
export function lambert(
  r1: Vec3,
  r2: Vec3,
  days: number,
  local = false,
  work = transferWork(),
): { v1: Vec3; v2: Vec3 } | null {
  const a = Math.sqrt(dot(r1, r1)),
    b = Math.sqrt(dot(r2, r2))
  if (!(days > 0 && a > 0 && b > 0)) return null
  const cos = dot(r1, r2) / (a * b)
  if (cos < -1 + 1e-10 || (!local && cos > 1 - 1e-10)) return null
  const A =
    Math.sqrt(a * b * (1 + cos)) *
    (!local && r1[0] * r2[1] < r1[1] * r2[0] ? -1 : 1)
  // A short local transfer far from the Sun loses precision in a+b-A√2.
  // Rationalize it using |r₂-r₁|² and evaluate 1−cos via a half angle.
  let y0 = 0
  if (local) {
    const chord2 =
      (r2[0] - r1[0]) ** 2 + (r2[1] - r1[1]) ** 2 + (r2[2] - r1[2]) ** 2
    y0 = chord2 / (a + b + A * Math.SQRT2)
  }
  const goal = days * sqrtMu
  // Time of flight increases between the hyperbolic branch and the first pole at 4π².
  // A local one-day flight near Neptune can have |z| < 10⁻⁸. Bound
  // its small-angle root before solving to retain relative precision.
  // For z < 0, y <= y₀ + √2 A z / 8. For 0 <= z < 4π² use
  // sin(√z / 4) >= √z / (2π), and t >= A √y.
  const localBound = local && A > 0
  let lo = localBound ? (-8 * y0) / (Math.SQRT2 * A) : -4,
    hi = localBound
      ? Math.min(
          4 * Math.PI ** 2,
          (Math.SQRT2 * Math.PI ** 2 * (goal / A) ** 2) / A,
        )
      : 4 * Math.PI ** 2
  // Time of flight minus the goal. Leaves y at the value for this z.
  const error = (z: number) => {
    const c = C(z),
      s = S(z)
    let y: number
    if (local) {
      const quarter = Math.sqrt(Math.abs(z)) / 4
      const term = z > 0 ? Math.sin(quarter) ** 2 : -(Math.sinh(quarter) ** 2)
      y = y0 + 2 * Math.SQRT2 * A * term
    } else y = a + b + (A * (z * s - 1)) / Math.sqrt(c)
    work.y = y
    const t = y <= 0 ? 0 : Math.sqrt(y) * ((y * s) / (c * Math.sqrt(c)) + A)
    return t - goal
  }
  const tolerance = 1e-12 * goal
  const solution = () => {
    const { y, velocities } = work
    const invG = sqrtMu / (A * Math.sqrt(y))
    mix(r1, r2, (y / a - 1) * invG, invG, velocities.v1)
    mix(r1, r2, -invG, (1 - y / b) * invG, velocities.v2)
    return velocities
  }
  let below = error(lo)
  while (below >= tolerance) {
    hi = lo
    lo *= 4
    if (lo < -16384) return null
    below = error(lo)
  }
  if (Math.abs(below) < tolerance) return solution()
  // The upper bound can sit on the pole, where the time is not finite.
  // Bisect until both ends have a usable value.
  let above = NaN
  for (let i = 0; i < 64 && !(above > 0); i++) {
    const z = (lo + hi) / 2,
      e = error(z)
    if (Math.abs(e) < tolerance) return solution()
    if (e < 0) {
      lo = z
      below = e
    } else {
      hi = z
      above = e
    }
  }
  if (!(above > 0)) return null
  // Chandrupatla's method: inverse quadratic interpolation where the last
  // three points are well conditioned, bisection elsewhere. The root stays
  // bracketed by z1 and z2; z1 is the latest point.
  let z1 = hi,
    e1 = above,
    z2 = lo,
    e2 = below,
    step = 0.5
  for (let i = 0; i < 64; i++) {
    const z = z1 + step * (z2 - z1),
      e = error(z)
    if (Math.abs(e) < tolerance) return solution()
    let z3 = z1,
      e3 = e1
    if (e > 0 !== e1 > 0) {
      z3 = z2
      e3 = e2
      z2 = z1
      e2 = e1
    }
    z1 = z
    e1 = e
    const x = (z1 - z2) / (z3 - z2),
      p = (e1 - e2) / (e3 - e2)
    step = 0.5
    if (p * p < x && (1 - p) ** 2 < 1 - x) {
      const next =
        (e1 / (e2 - e1)) * (e3 / (e2 - e3)) +
        ((z3 - z1) / (z2 - z1)) * (e1 / (e3 - e1)) * (e2 / (e3 - e2))
      if (next > 0 && next < 1) step = next
    }
  }
  return null
}

/** Two-body state propagation via the universal Kepler equation. */
export function propagate(r: Vec3, v: Vec3, elapsed: number): Vec3 {
  if (elapsed === 0) return [...r]
  if (elapsed < 0) return propagate(r, [-v[0], -v[1], -v[2]], -elapsed)
  const radius = Math.sqrt(dot(r, r))
  const alpha = 2 / radius - dot(v, v) / (sqrtMu * sqrtMu)
  const sigma = dot(r, v) / sqrtMu
  const target = elapsed * sqrtMu
  let lo = 0,
    hi = Math.min(1, target / radius),
    x = hi
  // Bracket on the positive half-axis, then take safeguarded Newton steps.
  for (let i = 0; i < 80; ++i) {
    const z = alpha * x * x
    const c = C(z),
      s = S(z)
    const error =
      radius * x +
      sigma * x * x * c +
      (1 - alpha * radius) * x * x * x * s -
      target
    if (Math.abs(error) < 1e-13 * target)
      return mix(
        r,
        v,
        1 - (x * x * c) / radius,
        elapsed - (x * x * x * s) / sqrtMu,
      )
    if (error < 0) {
      lo = x
      if (x === hi) {
        hi *= 2
        x = hi
        continue
      }
    } else hi = x
    const derivative =
      radius + sigma * x * (1 - z * s) + (1 - alpha * radius) * x * x * c
    const next = x - error / derivative
    x = next > lo && next < hi ? next : (lo + hi) / 2
  }
  return mix(
    r,
    v,
    1 - (x * x * C(alpha * x * x)) / radius,
    elapsed - (x * x * x * S(alpha * x * x)) / sqrtMu,
  )
}

// IAU nominal solar photospheric radius in AU.
export const solarRadius = 695700 / 149597870.7

/** Test only the flown arc of a zero-revolution Lambert transfer. A low
 * osculating perihelion does not matter if the ship never passes it.
 * On a short arc the radius must switch from decreasing to increasing.
 * On a long arc either of those endpoint signs suffices. */
export function crossesSun(
  r1: Vec3,
  v1: Vec3,
  r2: Vec3,
  v2: Vec3,
  local = false,
  radius = solarRadius,
) {
  const rSquared = dot(r1, r1)
  const limit = radius * radius
  if (rSquared <= limit || dot(r2, r2) <= limit) return true
  const inbound = dot(r1, v1) < 0,
    outbound = dot(r2, v2) > 0
  const longArc = !local && r1[0] * r2[1] < r1[1] * r2[0]
  if (!(longArc ? inbound || outbound : inbound && outbound)) return false
  const hx = r1[1] * v1[2] - r1[2] * v1[1]
  const hy = r1[2] * v1[0] - r1[0] * v1[2]
  const hz = r1[0] * v1[1] - r1[1] * v1[0]
  const hSquared = hx * hx + hy * hy + hz * hz
  const twiceMu = 2 * sqrtMu * sqrtMu
  // Conservation of energy: can the squared radial speed at R be nonnegative?
  const energy2 = dot(v1, v1) - twiceMu / Math.sqrt(rSquared)
  return hSquared <= twiceMu * radius + energy2 * limit
}
