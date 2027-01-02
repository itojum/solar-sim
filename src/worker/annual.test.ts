import { expect, it } from 'vitest'
import { START_DAY, YEAR } from '../sim/core'
import { annualSeries, calendarYear, fullYear } from './annual'
import { healthFlows } from '../sim/researchHistory'
import { outputSeries } from '../ui/outputSeries'
import type { Sample } from './types'
import { indicatorsFor } from '../ui/indicators'
import type { Save } from './types'

function closing(i: number): Sample {
  const amount = YEAR / 30
  return {
    day: START_DAY + 30 * i,
    closing: true,
    data: { f0: [i] },
    trade: { f0: [amount, amount * 2] },
    gdp: {
      nation: { f0: amount },
      body: { earth: amount },
      base: { b0: amount },
    },
    labor: { f0: [i + 1, i, 100, 20, 10, 2, 90, 3] },
    fiscal: {
      f0: [amount, amount * 2, -amount, 0, i, i + 1, 0, 0, 20, 10, 5, 4, 3],
    },
    research: {
      b0: [
        'f0',
        'earth',
        i,
        1,
        10,
        1,
        2,
        2,
        3,
        4,
        [100, 10, 90, 80, 70, 60],
        undefined,
        [6, 5, 4, 30],
      ],
    },
    movements: { b0: [3, 2, 1, 0] },
    regionPeriod: { r: [amount, amount, 0, 0, 20] },
    cpi: { world: 100 + i },
  }
}
it('uses actual calendar boundaries including a 13-closing year and ignores interventions', () => {
  const rows = Array.from({ length: 84 }, (_, i) => closing(i + 1))
  const before = JSON.stringify(rows)
  const yearly = annualSeries(
    [closing(0), { ...closing(1), closing: false }, ...rows])
  expect(yearly.some((s) => s.annual?.count === 13)).toBe(true)
  expect(yearly.map((s) => calendarYear(s.day))).toEqual([
    2026, 2027, 2028, 2029, 2030, 2031, 2032,
  ])
  expect(yearly[0].annual).toMatchObject({ count: 12, complete: true })
  expect(yearly.at(-1)?.annual?.complete).toBe(false)
  for (const s of yearly) {
    const n = s.annual!.count
    expect(s.trade!.f0[0]).toBeCloseTo(n)
    expect(s.gdp!.body.earth).toBeCloseTo(n)
    expect(s.regions!.r[4]).toBe(n * 20)
  }
  expect(yearly[0].labor!.f0).toEqual([13, 12, 1200, 240, 120, 24, 1080, 36])
  expect(yearly[0].fiscal!.f0.slice(4, 13)).toEqual([
    12, 13, 0, 0, 240, 120, 60, 4, 3,
  ])
  expect(yearly[0].research!.b0[10]).toEqual([100, 10, 36, 24, 12, 0])
  expect(yearly[0].research!.b0[12]).toEqual([72, 60, 48, 30, 12])
  expect(JSON.stringify(rows)).toBe(before)
  expect(annualSeries(yearly)).toEqual(yearly)
})
it('keeps activity with its owner', () => {
  const a = closing(1),
    b = closing(2)
  b.research!.b0[0] = 'f1'
  const [s] = annualSeries([a, b])
  expect(s.research!.b0[3]).toBe(1)
  expect(s.research!['b0@f0'][3]).toBe(1)
})
it('never substitutes the last monthly ledger for year to date or infers incomplete growth', () => {
  const monthly = Array.from({ length: 25 }, (_, i) => closing(i + 1))
  const day = monthly.at(-1)!.day
  const save = {
    series: annualSeries(monthly),
    world: { day },
    annualView: true,
  } as Save
  const result = indicatorsFor(
    save,
    (s) => ({ nominal: s.gdp!.nation.f0, real: null, cpi: null }),
    { nominal: 999, real: null, cpi: null },
  )
  expect(result.points).toHaveLength(3)
  expect(result.points[1].nominalGrowth).toBe(0)
  expect(result.nominalGrowth).toBeUndefined()
  expect(result.nominal).toBeCloseTo(1)
})

it('shows equal daily rates as equal years whether 12 or 13 closings fell in them', () => {
  const rows = Array.from({ length: 205 }, (_, i) => closing(i + 1))
  for (const row of rows) row.output = [['b0', 'f0', 'earth', [0]]]
  const booked = annualSeries(rows)
  // The store keeps one cumulative output row per year.
  for (const s of booked) s.output = [['b0', 'f0', 'earth', [s.annual!.count * 30]]]
  const before = JSON.stringify(booked)
  const years = booked.filter((s) => s.annual!.complete)
  expect(new Set(years.map((s) => s.annual!.count))).toEqual(new Set([12, 13]))
  const shown = years.map(fullYear)
  shown.forEach((s, i) => {
    const raw = years[i]
    // 1 per closing, 1/30 per day.
    const flow = YEAR / 30
    for (const n of [
      s.gdp!.nation.f0, s.gdp!.body.earth, s.gdp!.base.b0, s.trade!.f0[0],
      s.trade!.f0[1] / 2, s.regions!.r[0], s.regions!.r[4] / 20,
      s.labor!.f0[2] / 100, s.labor!.f0[7]! / 3, s.fiscal!.f0[0],
      -s.fiscal!.f0[2], s.fiscal!.f0[8] / 20,
      s.research!.b0[3], s.research!.b0[10]![2] / 3, s.research!.b0[10]![3] / 2,
    ])
      expect(n).toBeCloseTo(flow, 8)
    // Balances, headcounts and prices are those of the last closing.
    for (const k of [4, 5, 11, 12])
      expect(s.fiscal!.f0[k]).toBe(raw.fiscal!.f0[k])
    expect(s.labor!.f0.slice(0, 2)).toEqual(raw.labor!.f0.slice(0, 2))
    expect(s.research!.b0[2]).toBe(raw.research!.b0[2])
    expect(s.research!.b0[10]!.slice(0, 2)).toEqual([100, 10])
    expect(s.cpi).toBe(raw.cpi)
    // Ratios of two flows do not move.
    expect(s.labor!.f0[2] / s.labor!.f0[4]!).toBeCloseTo(
      raw.labor!.f0[2] / raw.labor!.f0[4]!,
    )
    healthFlows(s.research!, 'world', '').forEach((v, k) => {
      const old = healthFlows(raw.research!, 'world', '')[k]
      if (old == null) expect(v).toBeNull()
      else expect(v).toBeCloseTo(old)
    })
  })
  for (const v of outputSeries(years, 0, '世界全体', ['world'])[0])
    expect(v).toBeCloseTo(YEAR)
  const { points } = indicatorsFor(
    { series: shown, world: { day: rows.at(-1)!.day }, annualView: true } as Save,
    (s) => ({ nominal: s.gdp!.nation.f0, real: s.gdp!.body.earth, cpi: null }),
    { nominal: null, real: null, cpi: null },
  )
  for (const p of points.slice(1)) expect(p.nominalGrowth).toBeCloseTo(0, 8)
  // Display only. Years in progress and the stored totals stay as booked.
  expect(JSON.stringify(booked)).toBe(before)
  expect(fullYear(years[0])).toBe(shown[0])
  const open = annualSeries(rows.slice(0, 5))[0]
  expect(fullYear(open)).toBe(open)
  const restored = JSON.parse(before) as Sample[]
  expect(annualSeries(restored).map(fullYear).slice(0, years.length)).toEqual(
    JSON.parse(JSON.stringify(shown)),
  )
})
