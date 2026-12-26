import {
  position,
  velocity,
  orbitalRadius,
  systemOf,
  isLocal,
  orbitalPeriod,
  kmPerSec,
  sqrtMu,
  type Vec3,
} from './kepler'
import {
  solarExclusionAU,
  cruisePosition,
  lastCruiseArrival,
  verifyCruise,
  type Cruise,
} from './lowThrust'
import { dot, lambert, crossesSun, propagate } from './universal'
import { Memo } from './cache'

export {
  position,
  velocity,
  orbitalPeriod,
  elementsAt,
  orbitPath,
  systemOf,
  isLocal,
  type Vec3,
} from './kepler'
export { propagate, lambert, crossesSun, solarRadius } from './universal'

export type Route = {
  from: string
  to: string
  depart: number
  arrive: number
  r1: Vec3
  v1: Vec3
  dv: number
  cruise?: Cruise
}
export type Grid = { dv: number[]; depart: number[]; duration: number[] }

// The no-flight zone reaches ~21.5 nominal solar radii, at 100 times
// Earth's solar irradiance. This is a gameplay thermal margin.
export { solarExclusionAU }
export function routePosition(route: Route, day: number) {
  const time = day - route.depart
  return route.cruise
    ? cruisePosition(route.cruise, time)
    : propagate(route.r1, route.v1, time)
}

/** Validate a stored zero-revolution transfer from its own initial state.
 * The radial direction at the far endpoint distinguishes a periapsis
 * actually on the route from one outside the booked interval. */
export function isRouteSafe(route: Route): boolean {
  if (route.cruise) return verifyCruise(route)
  const { from, to, depart, arrive, r1, v1 } = route
  if (from === to) return true
  const duration = arrive - depart
  if (!(duration > 0)) return false
  const r2 = propagate(r1, v1, duration)
  const prev = propagate(r1, v1, duration - 0.001),
    next = propagate(r1, v1, duration + 0.001)
  const direction: Vec3 = [
    next[0] - prev[0],
    next[1] - prev[1],
    next[2] - prev[2],
  ]
  return (
    r2.every(Number.isFinite) &&
    direction.every(Number.isFinite) &&
    !crossesSun(r1, v1, r2, direction, isLocal(from, to), solarExclusionAU)
  )
}

function dv(a: Vec3, b: Vec3) {
  return (
    Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) *
    kmPerSec
  )
}

// Different departure columns often reach the same body at the same time.
// Use the low bits of the day only to pick a slot, never to round the date.
// Velocity needs two more positions, so wait until the transfer is viable.
type Endpoint = { day: number; r: Vec3; v?: Vec3 }
const endpoints = new Map<string, Endpoint[]>()
function endpoint(body: string, day: number) {
  let dates = endpoints.get(body)
  if (!dates) {
    dates = []
    endpoints.set(body, dates)
  }
  const slot = Math.floor(day) & 1023
  const saved = dates[slot]
  if (saved?.day === day) return saved
  const sample: Endpoint = { day, r: position(body, day) }
  dates[slot] = sample
  return sample
}

function departure(from: string, to: string, depart: number) {
  const start = endpoint(from, depart)
  // A route can be edited by the caller. Keep cached vectors private.
  const r1: Vec3 = [...start.r]
  const origin = (start.v ??= velocity(from, depart))
  const local = isLocal(from, to)
  function solve(days: number): Route | null {
    const arrive = depart + days
    const end = endpoint(to, arrive)
    const r2 = end.r
    const solution = lambert(r1, r2, days, local)
    if (!solution) return null
    const { v1, v2 } = solution
    if (crossesSun(r1, v1, r2, v2, local, solarExclusionAU)) return null
    const destination = (end.v ??= velocity(to, arrive))
    const cost = dv(v1, origin) + dv(v2, destination)
    if (!Number.isFinite(cost)) return null
    return { from, to, depart, arrive, r1, v1, dv: cost }
  }
  return { solve, r1, origin, local }
}

/** Same physics as plan(), restricted to a given launch date and flight duration. */
export function solveRoute(
  from: string,
  to: string,
  depart: number,
  days: number,
): Route | null {
  if (!windowFor(from, to)) return null
  return departure(from, to, depart).solve(days)
}

function windowFor(from: string, to: string) {
  const a = orbitalRadius(from),
    b = orbitalRadius(to)
  if (!a || !b || from === to) return null
  if (isLocal(from, to)) return { local: true, step: 1, transfer: 5 }
  const synodic =
    1 /
    Math.abs(
      1 / orbitalPeriod(systemOf(from)) - 1 / orbitalPeriod(systemOf(to)),
    )
  const transfer = (Math.PI * ((a + b) / 2) ** 1.5) / sqrtMu
  return { local: false, step: Math.ceil(synodic / 50), transfer }
}

const n = 60
type LaunchWindow = NonNullable<ReturnType<typeof windowFor>>
function flightDays(w: LaunchWindow, row: number) {
  return w.local ? row + 1 : Math.round((w.transfer * (row + 1)) / 40)
}
function nextDeparture(depart: number, step: number) {
  return depart + step - (Math.floor(depart) % step)
}
// The simulation samples a subset of the chart lattice. Every second departure
// is aligned to the same global epoch, yielding hits across overlapping scans.
// Irregular satellites such as Himalia can be over ten million km from
// their parent. Keep longer local options on the same 60-day chart.
const shortRows = [0, 1, 2, 3, 4, 5, 7, 9, 13, 19, 29, 41, 59]
const longRows = [1, 3, 5, 7, 11, 16, 22, 28, 33, 39, 46, 55]

// A number records a rejected budget, not an unconditional absence of a
// route. A faster engine can still reopen that entry.
type Offer = Route | null | number
type Column = { solve: (days: number, limit: number) => Offer; offers: Offer[] }
const columns = new Memo<Column>(4096)
const plans = new Memo<Route | null>(4096)
const charts = new Memo<Grid>(4)
const windows = new Memo<{ window: LaunchWindow | null; durations: number[] }>(
  4096,
)

// Keep a fixed departure lattice so overlapping future searches share solutions.
// Store negative results too. Several thousand columns can be active within
// one commerce cycle when many small ports quote outbound and return fares.
function column(from: string, to: string, date: number) {
  const key = from + '/' + to + '/' + date
  const saved = columns.get(key)
  if (saved) return saved
  const { solve, local, r1: r, origin } = departure(from, to, date)
  const a = Math.sqrt(dot(r, r))
  const speed = Math.sqrt(dot(origin, origin))

  // Outside radius rho the ship covers at least the full path length, or
  // (if it enters the sphere) the two radial gaps. Energy conservation caps
  // speed on those segments, even spending the entire delta-v at launch.
  function tooFast(days: number, v: number) {
    const y = endpoint(to, date + days).r
    const b = Math.sqrt(dot(y, y))
    // The prograde long arc passes the ray opposite r, so its length is
    // at least a+b. For a short arc use the straight-line distance.
    const length =
      r[0] * y[1] < r[1] * y[0]
        ? a + b
        : Math.sqrt(
            (y[0] - r[0]) ** 2 + (y[1] - r[1]) ** 2 + (y[2] - r[2]) ** 2,
          )
    const rho = Math.min(a, b, Math.max((a + b - length) / 2, (a + b) / 8))
    const distance = Math.min(length, a + b - 2 * rho)
    const maxSpeed2 = v * v + 2 * sqrtMu * sqrtMu * (1 / rho - 1 / a)
    // Keep borderline trajectories for the full numerical solver.
    return distance * distance > 1.0001 * days * days * maxSpeed2
  }

  return columns.set(key, {
    offers: [],
    solve(days, limit) {
      if (!local) {
        const v = speed + limit / kmPerSec
        // A singular or unsafe trajectory retries a day later. If either
        // could fit, preserve the original solve/fallback order exactly.
        if (tooFast(days, v) && tooFast(days + 1, v)) return limit
      }
      return solve(days) ?? solve(days + 1)
    },
  })
}

function searchWindow(from: string, to: string) {
  const key = from + '/' + to
  const saved = windows.get(key)
  if (saved) return saved
  const window = windowFor(from, to)
  const rows = !window ? [] : window.local ? shortRows : longRows
  return windows.set(key, {
    window,
    durations: rows.map((row) => flightDays(window!, row)),
  })
}

function lastDeparture(day: number, w: LaunchWindow) {
  return nextDeparture(day, w.step) + (n - 2) * w.step
}

// Bounds on elapsed days (waiting plus flight), not an estimated ETA.
// Search can retry a collinear arrival one day later. Electric tugs follow
// their own departure grid, but never fly within a planetary system.
export function cargoDaysBound(
  from: string,
  to: string,
  day: number,
  latest: boolean,
) {
  if (from === to) return 1
  const { window: w, durations } = searchWindow(from, to)
  if (!w) return latest ? Infinity : 0
  if (!latest) return durations[0]
  const end = lastDeparture(day, w) + durations[durations.length - 1] + 1
  return (
    (w.local ? end : Math.max(end, lastCruiseArrival(day, w.transfer))) - day
  )
}

/** Earliest feasible coarse-grid arrival. maxDv and Route.dv are km/s. */
export function plan(
  from: string,
  to: string,
  day: number,
  maxDv: number,
): Route | null {
  if (!(maxDv > 0)) return null
  // The same leg is quoted for several cargoes on the same day.
  const key = from + '/' + to + '/' + day + '/' + maxDv
  let best = plans.get(key)
  if (best === undefined) best = plans.set(key, search(from, to, day, maxDv))
  // A caller may adjust a ship's route without modifying cached offers.
  return best ? { ...best, r1: [...best.r1], v1: [...best.v1] } : null
}

function search(
  from: string,
  to: string,
  day: number,
  maxDv: number,
): Route | null {
  const { window: w, durations } = searchWindow(from, to)
  if (!w) return null
  const step = w.local ? 1 : w.step * 2
  const horizon = lastDeparture(day, w)
  let best: Route | null = null
  for (
    let depart = day;
    depart <= horizon;
    depart = nextDeparture(depart, step)
  ) {
    if (best && depart + durations[0] > best.arrive) break
    const { solve, offers } = column(from, to, depart)
    for (let i = 0; i < durations.length; i++) {
      const days = durations[i]
      if (best && depart + days > best.arrive) break
      let offer = offers[i]
      if (offer === undefined || (typeof offer === 'number' && offer < maxDv))
        offers[i] = offer = solve(days, maxDv)
      if (!offer || typeof offer === 'number' || offer.dv > maxDv) continue
      if (
        !best ||
        offer.arrive < best.arrive ||
        (offer.arrive === best.arrive && offer.dv < best.dv)
      )
        best = offer
      break
    }
  }
  return best
}

/** Row-major porkchop surface. Columns are J2000 departure days, rows flight days.
 * Singular and solar-intersecting samples are left as Infinity to keep cell dates exact.
 */
export function grid(from: string, to: string, day: number): Grid {
  const key = from + '/' + to + '/' + day
  const saved = charts.get(key)
  if (saved) return saved
  const w = windowFor(from, to)
  if (!w) return { dv: [], depart: [], duration: [] }
  const first = nextDeparture(day, w.step)
  const depart = Array.from({ length: n }, (_, i) =>
    i === 0 ? day : first + (i - 1) * w.step,
  )
  const duration = Array.from({ length: n }, (_, i) => flightDays(w, i))
  const dv = Array<number>(n * n)
  depart.forEach((date, col) => {
    const { solve } = departure(from, to, date)
    duration.forEach((days, row) => {
      dv[row * n + col] = solve(days)?.dv ?? Infinity
    })
  })
  return charts.set(key, { depart, duration, dv })
}

// Detail panel only. Invert the same monotone intersection test used by
// dispatch, so an apparent overlap on the map can be checked in 3D.
export function closestSolarAU(route: Route) {
  if (route.cruise) return route.cruise.closest
  const { r1, v1, from, to, depart, arrive } = route
  const dt = arrive - depart
  if (from === to || dt <= 0) return Math.hypot(...r1)
  const r2 = propagate(r1, v1, dt)
  const prev = propagate(r1, v1, dt - 0.001),
    next = propagate(r1, v1, dt + 0.001)
  const direction: Vec3 = [
    next[0] - prev[0],
    next[1] - prev[1],
    next[2] - prev[2],
  ]
  let lo = 0,
    hi = Math.min(Math.hypot(...r1), Math.hypot(...r2))
  const local = isLocal(from, to)
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2
    if (crossesSun(r1, v1, r2, direction, local, mid)) hi = mid
    else lo = mid
  }
  return hi
}
