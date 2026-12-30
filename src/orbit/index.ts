import { engine as wasm } from '../wasm/engine'
import { bodyIndex } from '../wasm/navigation'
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
  verifyCruise,
  type Cruise,
} from './lowThrust'
import { lambert, crossesSun, propagate, transferWork } from './universal'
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

// Same-body shuttles share the ephemeris with interplanetary flights.
// Ships own both vectors, including when several leave on the same day.
export function shuttleRoute(body: string, day: number): Route {
  const start = endpoint(body, day)
  const v = (start.v ??= velocity(body, day))
  return {
    from: body,
    to: body,
    depart: day,
    arrive: day + 1,
    r1: [...start.r],
    v1: [...v],
    dv: 0.8,
  }
}

// The search evaluates one trajectory at a time. The arrival velocity
// never leaves this calculation. Copy the initial velocity into the
// selected offer before testing the next departure or duration.
const trajectoryWork = transferWork()

function departure(from: string, to: string, depart: number) {
  const start = endpoint(from, depart)
  // Keep the shared vector private until a route leaves the planner.
  const r1 = start.r
  const origin = (start.v ??= velocity(from, depart))
  const local = isLocal(from, to)
  return (days: number): Route | null => {
    const arrive = depart + days
    const end = endpoint(to, arrive)
    const r2 = end.r
    const solution = lambert(r1, r2, days, local, trajectoryWork)
    if (!solution) return null
    const { v1, v2 } = solution
    if (crossesSun(r1, v1, r2, v2, local, solarExclusionAU)) return null
    const destination = (end.v ??= velocity(to, arrive))
    const cost = dv(v1, origin) + dv(v2, destination)
    if (!Number.isFinite(cost)) return null
    return { from, to, depart, arrive, r1, v1: [v1[0], v1[1], v1[2]], dv: cost }
  }
}

/** Same physics as plan(), restricted to a given launch date and flight duration. */
export function solveRoute(
  from: string,
  to: string,
  depart: number,
  days: number,
): Route | null {
  if (!windowFor(from, to)) return null
  const route = departure(from, to, depart)(days)
  if (route) route.r1 = [...route.r1]
  return route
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

type Column = {
  solve: ReturnType<typeof departure>
  tested: number
  offers: Route[]
}
// Each launch window belongs to exactly one ordered pair of bodies.
// Index the dates within that pair numerically, including fractional days.
function generation() {
  return { count: 0, routes: new WeakMap<LaunchWindow, Map<number, Column>>() }
}
let recent = generation()
let previous = generation()
// Repeated same-day quotes share the last result per origin, destination
// and solver. A lower TS budget can only remove candidates. If it still
// covers the winning route, the winner (including the tie-break) is fixed.
type Quote = { day: number; limit: number; best: Route | null }
const plans = new Memo<Quote>(4096)
const charts = new Memo<Grid>(4)
const windows = new Memo<{ window: LaunchWindow | null; durations: number[] }>(
  4096,
)

// Keep a fixed departure lattice so overlapping future searches share solutions.
// Track failed rows too. Several thousand columns can be active within
// one commerce cycle when many small ports quote outbound and return fares.
function column(w: LaunchWindow, from: string, to: string, date: number) {
  let dates = recent.routes.get(w)
  const hit = dates?.get(date)
  if (hit) return hit
  const col = previous.routes.get(w)?.get(date) ?? {
    solve: departure(from, to, date),
    tested: 0,
    offers: [],
  }
  if (recent.count === 4096) {
    previous = recent
    recent = generation()
    dates = undefined
  }
  if (!dates) recent.routes.set(w, (dates = new Map()))
  dates.set(date, col)
  recent.count++
  return col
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

/** Earliest feasible coarse-grid arrival. maxDv and Route.dv are km/s. */
export function plan(
  from: string,
  to: string,
  day: number,
  maxDv: number,
): Route | null {
  if (!(maxDv > 0)) return null
  // The same leg is quoted for several cargoes on the same day.
  const live = wasm?.world
  const key = (live ? 'zig/' : '') + from + '/' + to
  const last = plans.get(key)
  let best: Route | null
  if (
    last && last.day === day &&
    (maxDv === last.limit ||
      (!live && maxDv < last.limit && (!last.best || last.best.dv <= maxDv)))
  ) {
    best = last.best
  } else {
    if (live) {
      const r = live.run(8, [bodyIndex(from), bodyIndex(to), day, maxDv], 9)
      best = r[0] < 0
        ? null
        : {
            from,
            to,
            depart: r[0],
            arrive: r[1],
            dv: r[2],
            r1: [r[3], r[4], r[5]],
            v1: [r[6], r[7], r[8]],
          }
    } else best = search(from, to, day, maxDv)
    if (last) {
      last.day = day
      last.limit = maxDv
      last.best = best
    } else plans.set(key, { day, limit: maxDv, best })
  }
  // A caller may adjust a ship's route without modifying cached offers.
  return best ? { ...best, r1: [...best.r1], v1: [...best.v1] } : null
}

// Rows are tried in flight-time order. A later row with equal or higher
// delta-v can never be the first feasible one, even under a new budget.
// Retain only record lows and resume at the first untested row.
function firstFeasible(
  col: Column,
  durations: number[],
  maxDv: number,
  depart: number,
  best: Route | null,
) {
  const { offers } = col
  let lowest = offers.length ? offers[offers.length - 1].dv : Infinity
  if (offers.length && lowest <= maxDv)
    for (const offer of offers) if (offer.dv <= maxDv) return offer
  while (col.tested < durations.length) {
    const days = durations[col.tested]
    if (best && depart + days > best.arrive) break
    // A collinear pair cannot define an orbital plane. Shift arrival by a day.
    const offer = col.solve(days) ?? col.solve(days + 1)
    col.tested++
    if (!offer || offer.dv >= lowest) continue
    offers.push(offer)
    if (offer.dv <= maxDv) return offer
    lowest = offer.dv
  }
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
  const horizon = nextDeparture(day, w.step) + (n - 2) * w.step
  let best: Route | null = null
  for (
    let depart = day;
    depart <= horizon;
    depart = nextDeparture(depart, step)
  ) {
    if (best && depart + durations[0] > best.arrive) break
    const offer = firstFeasible(
      column(w, from, to, depart),
      durations,
      maxDv,
      depart,
      best,
    )
    if (
      offer &&
      (!best ||
        offer.arrive < best.arrive ||
        (offer.arrive === best.arrive && offer.dv < best.dv))
    )
      best = offer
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
    const solve = departure(from, to, date)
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
