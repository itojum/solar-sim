import { fundSettlers } from './siteFixture'
import { reviewBasics, settleBasics } from './basicFacilities'
import { recruit } from './labor'
import { expand } from './logistics'
import { it, expect } from 'vitest'
import { coldWorld, createWorld, START_DAY } from './index'
import { reviewClosures, settleBusiness } from './business'
import { tradeCalendar } from './tariff'
import { reviewDelay } from './safeguard'

it('uses persistent staggered hearings and accepts a rescue before a plant closes', () => {
  const w = coldWorld(2026),
    b = w.bases.b0
  const jobs: Array<() => void> = []
  for (const name of b.factories!) {
    const x = settleBusiness(w, b, name, -1, 1, false, false)
    Object.assign(x, { state: '休止', reserves: 0, losses: 23, rate: 0 })
    settleBusiness(w, b, name, -1, 1, false, false, undefined, jobs)
  }
  for (const job of jobs) job()
  const dates = Object.keys(w.hearings!)
  expect(dates.length).toBeGreaterThan(3)
  const saved = JSON.parse(JSON.stringify(w))
  const protectedName = b.factories![0]
  for (const world of [w, saved]) {
    world.bases.b0.businesses![protectedName].reserves = 1
    for (let d = 1; d < 30; d++) {
      world.day++
      reviewClosures(world)
    }
    expect(world.bases.b0.factories).toEqual([protectedName])
    expect(world.hearings).toEqual({})
  }
  expect(w.chronicle).toEqual(saved.chronicle)
})
it('waits out temporary shortages and uses a minimum term for civilian realignment', () => {
  const w = createWorld(402)
  const f = w.factions.f1,
    b = w.bases[f.capitalId]
  f.values.military = 95
  f.values.trade = 20
  f.policy = '軍事経済'
  f.tradeCabinet = { reviews: 0, since: w.day, pressure: 1 }
  expect(
    new Set(Object.values(w.factions).map((n) => reviewDelay(w, n))).size,
  ).toBe(Object.keys(w.factions).length)
  const review = (n: number, level: number) => {
    w.day = START_DAY + 90 * n + reviewDelay(w, f)
    b.welfare = level
    tradeCalendar(w)
  }
  review(1, 0)
  review(2, 1)
  expect(f.policy).toBe('軍事経済')
  for (let i = 3; i <= 5; i++) review(i, 0)
  expect(f.policy).toBe('自由貿易')
  const change = f.tradeCabinet.since
  for (let i = 6; i <= 8; i++) review(i, 1)
  expect(f.policy).toBe('自由貿易')
  for (let i = 9; i <= 11; i++) review(i, 1)
  expect(f.policy).toBe('軍事経済')
  expect(f.tradeCabinet.since - change).toBeGreaterThanOrEqual(360)
})

it('reconsiders an accepted expansion plan once after a dock has hired a crew', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions.f0
  fundSettlers(f, b)
  // Enough engineers, so that no plant goes without specialists.
  b.academy!.engineers *= 2
  recruit(b, 1)
  const yard = b.businesses!.造船所
  Object.assign(yard, {
    state: '休止',
    rate: 0,
    openings: 0,
    workers: 0,
    losses: 10,
    reserves: 1,
  })
  // Select an expansion bid and force the next random decision to fail.
  f.values.expansion = 2000
  expand(w, f, [b])
  expect(w.ships).toEqual({})
  expect(f.expansionReview).toBe(w.day + 30)
  w.day += 30
  recruit(b, 1)
  f.values.expansion = 0
  expand(w, f, [b])
  expect(f.expansionReview).toBeUndefined()
  expect(Object.values(w.ships).some((s) => s.kind === 'colony')).toBe(true)
})

it('ramps shifts down after sustained losses but restores emergency supply immediately', () => {
  const w = coldWorld(2026),
    b = w.bases.b0,
    f = w.factions.f0
  reviewBasics(w, b, f)
  b.stock = { ...b.reserves }
  const mine = b.businesses!.採掘場
  Object.assign(mine, { rate: 1, losses: 9, reserves: 0, profit: -1 })
  settleBasics(b, f)
  expect(mine.rate).toBeLessThan(1)
  expect(mine.rate).toBeGreaterThan(0.7)
  for (let n = 0; n < 4; n++) settleBasics(b, f)
  expect(mine.rate).toBe(0)
  b.stock.metal *= 0.7
  settleBasics(b, f)
  expect(mine.rate).toBeGreaterThan(0)
  expect(mine.rate).toBeLessThan(0.5)
  b.stock.metal = 0
  settleBasics(b, f)
  expect(mine.rate).toBe(1)
})
