import { layOutWorld } from './shapes'
import { expect, it } from 'vitest'
import { gdpSnapshot } from './accounts'
import { createWorld, step, START_DAY } from './index'
import { EARTH_GDP_2026_USD, restoreCalibration } from './calibration'

it.each([1, 2026, 0x7fffffff])(
  'anchors twelve-period opening Earth GDP in Cr for seed %i',
  (seed) => {
    const w = createWorld(seed)
    const rate = w.usdPerCr!
    expect(w.day).toBe(START_DAY)
    const opening = gdpSnapshot(w)!
    expect(w.basePrices).toHaveLength(40)
    expect(w.bodyAccounts!.earth.real / opening.body.earth).toBeCloseTo(1, 10)
    const prices = w.basePrices!.slice()
    expect(Math.round(opening.body.earth * rate)).toBe(EARTH_GDP_2026_USD)
    expect(
      Object.values(opening.nation).reduce((a, v) => a + v, 0),
    ).toBeCloseTo(opening.body.earth, 3)
    expect(Object.values(opening.base).reduce((a, v) => a + v, 0)).toBeCloseTo(
      opening.body.earth,
      3,
    )
    for (const f of Object.values(w.factions)) {
      expect(f.budget).toBeUndefined()
      expect(f.tradeProfit ?? 0).toBe(0)
      expect(f.accounts).toMatchObject({
        profit: 0,
        customs: 0,
        imports: 0,
        exports: 0,
      })
    }
    const shops = Object.values(w.bases).flatMap((b) =>
      Object.values(b.businesses ?? {}),
    )
    expect(shops.some((x) => x.openingSales && !x.revenue)).toBe(true)
    expect(Object.values(w.bases).some((b) => b.publicPay)).toBe(true)
    expect(w.deals ?? []).toHaveLength(0)
    expect(w.unposted ?? []).toHaveLength(0)
    for (let day = 0; day < 30; day++) step(w)
    for (const b of Object.values(w.bases))
      for (const x of Object.values(b.businesses ?? {}))
        expect(x.openingSales).toBeUndefined()
    const ratio = w.bodyAccounts!.earth.gdp / opening.body.earth
    expect(ratio).toBeGreaterThan(0.9)
    expect(ratio).toBeLessThan(1.25)
    for (let day = 0; day < 60; day++) step(w)
    expect(w.usdPerCr).toBe(rate)
    expect(w.basePrices).toEqual(prices)
  },
)

it('replays the first month after restoring the opening accounts from JSON', () => {
  const w = createWorld(17),
    ordinary = JSON.parse(JSON.stringify(w)) as typeof w
  // Loading a save does the same before anything else.
  layOutWorld(ordinary)
  restoreCalibration(ordinary, createWorld)
  for (let d = 0; d < 30; d++) {
    step(w)
    step(ordinary)
  }
  expect(JSON.stringify(w) === JSON.stringify(ordinary)).toBe(true)
})

it('derives the factor for legacy saves by seed without revaluing their economy', () => {
  const w = createWorld(32)
  for (let i = 0; i < 60; i++) step(w)
  w.bodyAccounts!.earth.gdp *= 0.75
  const original = structuredClone(w)
  delete w.usdPerCr
  restoreCalibration(w, createWorld)
  expect(w).toEqual(original)
  restoreCalibration(w, () => {
    throw new Error('recomputed stored rate')
  })
})
