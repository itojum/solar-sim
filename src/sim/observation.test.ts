import { countryTurn, decisionMonths } from './rotation'
import { it, expect } from 'vitest'
import { createWorld, step } from './index'
import { movement, observeEconomy, traceMovement, type Monitor } from './observation'

it('does not repeatedly announce sustained warning levels, or alter random state', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const f = w.factions.f0
  const rng = w.rngState
  f.monitor = undefined
  f.tradeWindow = Array.from({ length: 12 }, (_, j) => ({
    day: w.day + j * 30,
    balance: -12,
    gdp: 100,
    incoming: [],
    made: [],
    used: [],
    suppliers: { f1: { 1: 25 }, f2: { 1: 1 } },
  }))
  Object.assign(f.budget!, { interest: 5, spending: 10, debt: 120 })
  for (let i = 0; i < 25; i++) {
    Object.assign(f.accounts!, {
      gdp: 100,
      real: i < 12 ? 100 : 78,
      cpi: i < 12 ? 100 : 90,
    })
    w.day += 30
    observeEconomy(w)
    observeEconomy(w)
  }
  const issues = w.factions.f0.monitor!.issues
  expect(issues.map((x) => x.key).sort()).toEqual([
    'debt',
    'growth',
    'prices',
    'supplier',
    'trade',
  ])
  expect(issues.find((x) => x.key === 'supplier')!.detail).toContain(
    w.factions.f1.name,
  )
  expect(w.factions.f0.monitor!.rows).toHaveLength(24)
  expect(
    w.chronicle.filter((x) => x.text.startsWith(f.name + 'で経済警戒。債務')),
  ).toHaveLength(1)
  expect(w.rngState).toBe(rng)
})
it('distinguishes early unrest from actionable independence and a blocked vote', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  Object.assign(b, { kind: 'colony', identity: 49, unrest: 51 })
  expect(movement(w, b, f)?.[0]).toBe('首都')
  f.capitalId = 'elsewhere'
  traceMovement(w, b, f)
  expect(w.chronicle.at(-1)?.text).toContain('独立運動')
  b.identity = 61
  traceMovement(w, b, f)
  expect(w.chronicle.at(-1)?.text).toContain('自治交渉')
  b.identity = 69
  b.unrest = 57
  b.status = 'stable'
  expect(movement(w, b, f)?.[0]).toBe('独立要求')
  b.independence = { owner: f.id, day: w.day, months: 11 }
  expect(movement(w, b, f)?.[0]).toBe('独立目前')
  b.status = 'evacuating'
  expect(movement(w, b, f)?.[0]).toBe('判定保留')
})

it('uses the replacement basket after another closing and rebuilds supplier totals on load', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const f = w.factions.f0
  f.tradeWindow = Array.from({ length: 12 }, (_, j) => ({
    day: w.day + j * 30,
    balance: 0,
    gdp: 100,
    incoming: [],
    made: [],
    used: [],
    suppliers: { f1: { 1: 3, 2: 4 }, f2: { 1: 3 } },
  }))
  w.day += 360
  observeEconomy(w)
  const warning = () => f.monitor!.issues.find((x) => x.key === 'supplier')
  expect(warning()?.detail).toContain('70.0%')
  f.tradeWindow[11].suppliers = { f2: { 1: 10 } }
  w.day += 30
  const loaded = JSON.parse(JSON.stringify(w)) as typeof w
  observeEconomy(w)
  observeEconomy(loaded)
  expect(warning()).toBeUndefined()
  expect(f.monitor).toEqual(loaded.factions.f0.monitor)
})

it('keeps warning order, supplier shares and notification history across reloads', async () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const f = w.factions.f0
  f.monitor = undefined
  f.tradeWindow = Array.from({ length: 12 }, (_, j) => ({
    day: w.day + j * 30,
    balance: -12,
    gdp: 100,
    incoming: [],
    made: [],
    used: [],
    suppliers: { f1: { 1: 3, 2: 4 }, f2: { 1: 3 } },
  }))
  Object.assign(f.budget!, { debt: 120, interest: 5, spending: 10 })
  function observe(world: typeof w) {
    for (let i = 0; i < 25; i++) {
      if (i === 17) world = structuredClone(world)
      Object.assign(world.factions.f0.accounts!, {
        real: i < 12 ? 100 : 78,
        cpi: i < 12 ? 100 : 90,
        gdp: 100,
      })
      world.day += 30
      observeEconomy(world)
      observeEconomy(world)
    }
    return world
  }
  const reference = observe(structuredClone(w))
  const actual = observe(w)
  expect(actual.factions.f0.monitor!.issues).toHaveLength(5)
  for (const id in w.factions)
    expect(actual.factions[id].monitor).toEqual(reference.factions[id].monitor)
  expect(actual.chronicle).toEqual(reference.chronicle)
  expect(actual.rngState).toBe(reference.rngState)
})

it('keeps the last warnings until the next turn of the country while recording every closing', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const f = w.factions.f0
  f.monitor = undefined
  let turns = 0
  for (let m = 0; m < 6; m++) {
    w.day += 30
    const before = (f.monitor as Monitor | undefined)?.issues
    observeEconomy(w, decisionMonths)
    expect((f.monitor as Monitor | undefined)!.rows).toHaveLength(m + 1)
    if (countryTurn(f, w.day) === undefined) {
      if (before) expect((f.monitor as Monitor | undefined)!.issues).toBe(before)
    } else turns++
  }
  expect(turns).toBe(2)
})
