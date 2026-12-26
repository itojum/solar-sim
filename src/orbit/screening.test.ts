import { expect, it, vi } from 'vitest'
import * as universal from './universal'
import {
  cargoDaysBound,
  grid,
  isLocal,
  plan,
  solveRoute,
  type Route,
} from './index'
import { lastCruiseArrival } from './lowThrust'
import { orbitalRadius, sqrtMu } from './kepler'

// Solve the planning lattice without a speed screen, preserving departure
// order, the one-day retry, and the first feasible row at each departure.
function reference(from: string, to: string, day: number) {
  const g = grid(from, to, day)
  const local = isLocal(from, to)
  const rows = local
    ? [0, 1, 2, 3, 4, 5, 7, 9, 13, 19, 29, 41, 59]
    : [1, 3, 5, 7, 11, 16, 22, 28, 33, 39, 46, 55]
  const step = g.depart[2] - g.depart[1]
  const columns = g.depart.filter(
    (d, i) => i === 0 || local || Math.floor(d) % (2 * step) === 0,
  )
  return (limit: number) => {
    let best: Route | null = null
    for (const d of columns) {
      for (const row of rows) {
        const days = g.duration[row]
        const leg =
          solveRoute(from, to, d, days) ?? solveRoute(from, to, d, days + 1)
        if (!leg || leg.dv > limit) continue
        if (
          !best ||
          leg.arrive < best.arrive ||
          (leg.arrive === best.arrive && leg.dv < best.dv)
        )
          best = leg
        break
      }
    }
    return best
  }
}

it('avoids Lambert solves even when no feasible arrival can end the search early', ({
  onTestFinished,
}) => {
  const day = 13123.5
  const full = reference('earth', 'mars', day)
  const solve = vi.spyOn(universal, 'lambert')
  onTestFinished(() => {
    solve.mockRestore()
  })
  expect(full(1)).toBeNull()
  const unfiltered = solve.mock.calls.length
  solve.mockClear()
  expect(plan('earth', 'mars', day, 1)).toBeNull()
  expect(solve.mock.calls.length).toBeLessThan(unfiltered)
})

it('matches the unfiltered lattice when faster engines reopen rejected cells', () => {
  const day = 12456.5
  for (const [from, to] of [
    ['earth', 'mars'],
    ['mars', 'earth'],
    ['mercury', 'jupiter'],
    ['neptune', 'earth'],
    ['earth', 'moon'],
    ['io', 'callisto'],
  ]) {
    const full = reference(from, to, day)
    for (const limit of [5, 21, 75, 10]) {
      const route = plan(from, to, day, limit)
      expect(route).toEqual(full(limit))
      if (route) {
        expect(route.arrive - day).toBeGreaterThanOrEqual(
          cargoDaysBound(from, to, day, false),
        )
        expect(route.arrive - day).toBeLessThanOrEqual(
          cargoDaysBound(from, to, day, true),
        )
      }
    }
  }
})

it('includes same-body shuttles, local retries and the last electric departure', () => {
  for (const latest of [false, true])
    expect(cargoDaysBound('earth', 'earth', 1.5, latest)).toBe(1)
  expect(cargoDaysBound('earth', 'moon', 1.5, true)).toBe(120)
  const transfer =
    (Math.PI *
      ((orbitalRadius('earth') + orbitalRadius('jupiter')) / 2) ** 1.5) /
    sqrtMu
  for (const day of [90.5, 91.5]) {
    const last = (day === 90.5 ? 270.5 : 360.5) + Math.round(transfer * 2.1)
    expect(lastCruiseArrival(day, transfer)).toBe(last)
    expect(
      cargoDaysBound('earth', 'jupiter', day, true),
    ).toBeGreaterThanOrEqual(last - day)
  }
})
