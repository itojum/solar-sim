import { it, expect } from 'vitest'
import { cruise, thrustLimit } from './drive'
import {
  freightRoute,
  verifyCruise,
  integrate,
  solveCruise,
  velocityTolerance,
  distanceTolerance,
} from './lowThrust'
import {
  isRouteSafe,
  position,
  velocity,
  propagate,
  routePosition,
  type Vec3,
} from './index'
import { kmPerSec } from './kepler'
import { flight } from '../render/flights'
const dist = (x: Vec3, y: Vec3) => Math.hypot(...x.map((a, i) => a - y[i]))
const transfer = (step?: number) =>
  solveCruise('earth', 'mars', 9720.5, 401, 3, step)!
it('matches two-body propagation without burning any fuel when not thrusting', () => {
  const x = position('earth', 9720.5),
    u = velocity('earth', 9720.5)
  const state = integrate(x, u, 220, 440, cruise[0])!
  expect(state.m).toBe(1000)
  expect(state.dv).toBe(0)
  expect(dist(state.p, propagate(x, u, 220))).toBeLessThan(1e-8)
})
it('keeps recorded states separate from the RK stages and input vectors', () => {
  const p = position('earth', 9720.5), v = velocity('earth', 9720.5)
  const initial = { t: 0, p: [...p], v: [...v] }
  const { samples } = integrate(p, v, 10, 80, cruise[0])!
  expect(samples[0]).toEqual(initial)
  expect(samples[1].p).not.toEqual(p)
  expect(samples[1].v).not.toEqual(v)
  expect(new Set(samples.map(k => k.p)).size).toBe(samples.length)
  expect(new Set(samples.map(k => k.v)).size).toBe(samples.length)
  expect({ t: 0, p, v }).toEqual(initial)
})
it('rejects power, cooling, propellant, solar clearance and rendezvous violations', () => {
  const d = cruise[0]
  expect(thrustLimit(d, 2)).toBeLessThan(thrustLimit(d, 1) / 3)
  expect(thrustLimit({ ...d, heat: 0 }, 1)).toBe(0)
  const x = position('earth', 9720.5),
    u = velocity('earth', 9720.5)
  expect(integrate(x, u, 8, 8, d, () => [1, 0, 0])).toBeNull()
  expect(integrate([0.3, 0, 0], u, 1, 10, d)).toBeNull()
  expect(integrate(x, u, 600, 600, cruise[3], () => [0.00022, 0, 0])).toBeNull()
  expect(solveCruise('earth', 'mars', 9720.5, 12, 3)).toBeNull()
  expect(solveCruise('earth', 'mars', 9720.5, 401, 3, 20)).toBeNull()
  const route = transfer()
  expect(isRouteSafe(route)).toBe(true)
  route.cruise!.samples.at(-1)!.v[0] += 0.001
  expect(isRouteSafe(route)).toBe(false)
})
it('keeps both midpoint evaluations and isolates commands across guidance curves', () => {
  const times: number[] = []
  const state = integrate(
    position('earth', 9720.5),
    velocity('earth', 9720.5),
    2,
    2,
    cruise[0],
    (time) => {
      times.push(time)
      return [0, 0, 0]
    },
  )
  expect(state).not.toBeNull()
  expect(times).toEqual([0, 0.5, 0.5, 1, 1, 1.5, 1.5, 2])
  const original = transfer(1)
  const expected = structuredClone(original)
  original.cruise!.samples[0].p[0] = 42
  transfer(0.5)
  expect(transfer(1)).toEqual(expected)
})

it('converges towards the moving port as the step is halved without snapping the endpoint', () => {
  let error = Infinity
  for (const step of [2, 1, 0.5]) {
    const r = transfer(step)
    const c = r.cruise!,
      end = c.samples.at(-1)!
    const gap = dist(end.p, position(r.to, r.arrive))
    expect(gap).toBeGreaterThan(0)
    expect(gap).toBeLessThan(Math.min(distanceTolerance, error / 8))
    expect(dist(end.v, velocity(r.to, r.arrive)) * kmPerSec).toBeLessThan(
      velocityTolerance,
    )
    expect(c.fuel).toBeCloseTo(1 - Math.exp(-r.dv / cruise[1].exhaust), 8)
    expect(c.peakPower).toBeLessThanOrEqual(cruise[1].power)
    error = gap
  }
})
it('shares the same sampled route with map rendering at fractional dates and after save', () => {
  const r = transfer()
  const stored = JSON.parse(JSON.stringify(r))
  const mid = r.depart + 230.25
  expect(isRouteSafe(stored)).toBe(true)
  expect(flight(stored, mid).now).toEqual(routePosition(r, mid))
  expect(
    dist(routePosition(r, mid), propagate(r.r1, r.v1, mid - r.depart)),
  ).toBeGreaterThan(0.01)
  expect(
    dist(routePosition(r, mid), routePosition(r, mid + 0.0001)),
  ).toBeLessThan(0.00001)
})

it('accepts the rounding of saved routes only from the discontinued Zig solver', () => {
  const stored = JSON.parse(JSON.stringify(transfer()))
  stored.dv *= 1 + 1e-12
  expect(isRouteSafe(stored)).toBe(false)
  stored.cruise.solver = 'zig'
  expect(isRouteSafe(stored)).toBe(true)
  stored.dv *= 1 + 1e-6
  expect(isRouteSafe(stored)).toBe(false)
})

it('isolates freight quotes from the trajectory used to validate them', () => {
  const quote = () => freightRoute(null, 'earth', 'mars', 9496.5, 3, 3, 100)!
  const first = quote()
  expect(verifyCruise(first)).toBe(true)
  first.cruise!.samples[1].p[0] += 1
  expect(verifyCruise(first)).toBe(false)
  const next = quote()
  expect(verifyCruise(next)).toBe(true)
  expect(next.r1).not.toBe(first.r1)
  expect(next.v1).not.toBe(first.v1)
})
