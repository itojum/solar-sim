import { expect, it } from 'vitest'
import { solveRoute } from '../orbit'
import { empty, YEAR } from './core'
import { census } from './demography'
import { found } from './economy'
import { createWorld } from './index'
import { launch } from './logistics'
import { simulate, type Row } from './longRun'
import { warningTracker } from './longRunWarnings'

function fixture() {
  const w = createWorld(168)
  const rows: Row[] = []
  const tracker = warningTracker(w.seed, (row) => rows.push(row))
  for (const f of Object.values(w.factions)) if (f.accounts) f.accounts.gdp = 0
  for (const b of Object.values(w.bases)) {
    if (b.kind === 'station') delete w.bases[b.id]
    else census(b).recent = []
  }
  return { w, rows, tracker }
}

it('keeps a minimum per negative GDP episode and records recurrence', () => {
  const { w, rows, tracker } = fixture()
  w.usdPerCr = 2
  for (const [year, gdp] of [0, -1, -5, -2, 0, -0.01].entries()) {
    w.factions.f0.accounts!.gdp = gdp
    tracker.observe(w, year)
  }
  expect(tracker.finish()).toBe(2)
  expect(rows).toMatchObject([
    {
      type: 'warning',
      seed: 168,
      kind: 'negativeGdpCr',
      startYear: 1,
      lastYear: 3,
      closings: 3,
      worst: -10,
      worstYear: 2,
      recoveredYear: 4,
    },
    { startYear: 5, closings: 1, worst: -0.02, recoveredYear: null },
  ])
})

it('distinguishes missing, zero and fractional births and requires every city at full damage', () => {
  const { w, rows, tracker } = fixture()
  tracker.observe(w, 1)
  for (const b of Object.values(w.bases)) b.damage = 1
  const d = census(w.bases.b0)
  d.recent.push([0, 0, 0, 0, 0, 0])
  tracker.observe(w, 2)
  w.bases.b0.damage = 0.999
  d.recent.push([0.01, 0, 0, 0, 0, 0])
  tracker.observe(w, 3)
  expect(tracker.finish()).toBe(2)
  expect(rows).toMatchObject([
    {
      kind: 'zeroBirths',
      startYear: 2,
      worst: 0,
      closings: 1,
      recoveredYear: 3,
    },
    { kind: 'citiesDestroyed', startYear: 2, worst: 1, recoveredYear: 3 },
  ])
})

it('counts even an idle ship and ignores unmanned space sites', () => {
  const { w, rows, tracker } = fixture()
  const owner = w.factions.f0
  found(w, owner, 'colony', 'io', '無人鉱山', 0)
  tracker.observe(w, 1)
  const port = found(w, owner, 'colony', 'moon', '月面港', 1000)
  // Stored hulls are absent from w.ships until launch.
  expect(w.bases.b0.parked?.length).toBeGreaterThan(0)
  tracker.observe(w, 1.5)
  const hulls = w.bases.b0.parked
  for (const b of Object.values(w.bases)) b.parked = []
  tracker.observe(w, 2)
  w.bases.b0.parked = hulls
  const route = solveRoute('earth', 'moon', w.day, 2)!
  const ship = launch(w, 'cargo', owner, w.bases.b0, route, port.id, empty())
  w.bases.b0.parked = []
  ship.route = undefined
  tracker.observe(w, 3)
  expect(tracker.finish()).toBe(1)
  expect(rows[0]).toMatchObject({
    kind: 'noShips',
    startYear: 2,
    recoveredYear: 3,
  })
})

it('reports a warning at closing without increasing problems', () => {
  const world = createWorld(168)
  world.day += 29
  for (const b of Object.values(world.bases)) {
    census(b).dailyBirth = 0
    census(b).births = 0
  }
  const rows: Row[] = []
  expect(
    simulate({ version: 4, world, series: [] }, 1 / YEAR, 1, (row) =>
      rows.push(row),
    ),
  ).toBe(0)
  expect(rows).toContainEqual(
    expect.objectContaining({
      type: 'warning',
      kind: 'zeroBirths',
      closings: 1,
    }),
  )
  expect(rows.at(-1)).toMatchObject({
    type: 'summary',
    warnings: rows.length - 2,
    problems: 0,
  })
})
