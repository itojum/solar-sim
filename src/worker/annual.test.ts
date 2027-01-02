import { expect, it } from 'vitest'
import { START_DAY, YEAR } from '../sim/core'
import { annualSeries, calendarYear, perYear } from './annual'
import type { Sample } from './types'
import { indicatorsFor } from '../ui/indicators'
import { populationComparison } from '../ui/NationalPopulation'
import { healthFlows, populationFlows } from '../sim/researchHistory'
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
    [closing(0), { ...closing(1), closing: false }, ...rows],
    rows.at(-1)!.day,
  )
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
  expect(annualSeries(yearly, rows.at(-1)!.day)).toEqual(yearly)
})
it('keeps activity with its owner and does not invent totals from old sparse observations', () => {
  const a = closing(1),
    b = closing(2)
  b.research!.b0[0] = 'f1'
  const [s] = annualSeries([a, b], b.day)
  expect(s.research!.b0[3]).toBe(1)
  expect(s.research!['b0@f0'][3]).toBe(1)
  delete a.movements
  const [old] = annualSeries([a], a.day + 15 * YEAR)
  expect(old.trade).toBeUndefined()
  expect(old.data.f0[0]).toBe(1)
  expect(old.annual?.legacy).toBe(true)
})
it('never substitutes the last monthly ledger for year to date or infers incomplete growth', () => {
  const monthly = Array.from({ length: 25 }, (_, i) => closing(i + 1))
  const day = monthly.at(-1)!.day
  const save = {
    series: annualSeries(monthly, day),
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

it('shows no change between 12- and 13-closing years when every closing is identical', () => {
  const rows: Sample[] = Array.from({ length: 205 }, (_, i) => ({
    ...closing(6),
    day: START_DAY + 30 * (i + 1),
  }))
  // Output is recorded as a running total that restarts each calendar year.
  for (const [i, s] of rows.entries()) {
    const first = rows.findIndex(
      (r) => calendarYear(r.day) === calendarYear(s.day),
    )
    s.output = [['b0', 'f0', 'earth', [i - first + 1]]]
  }
  const today = rows.at(-1)!.day
  const booked = annualSeries(rows, today)
  const saved = JSON.stringify(booked)
  const full = booked.filter((s) => s.annual!.complete)
  expect(new Set(full.map((s) => s.annual!.count))).toEqual(new Set([12, 13]))
  const shown = full.map(perYear)
  const close = (read: (s: Sample) => number, expected: number) => {
    for (const s of shown) expect(read(s)).toBeCloseTo(expected, 6)
  }
  const closings = YEAR / 30
  close((s) => s.gdp!.nation.f0, closings)
  close((s) => s.trade!.f0[1], closings * 2)
  close((s) => s.regions!.r[0], closings)
  close((s) => s.regions!.r[4], closings * 20)
  close((s) => s.output![0][3][0], closings)
  // Stocks stay put; flows do not.
  close((s) => s.labor!.f0[0], 7)
  close((s) => s.labor!.f0[2], closings * 100)
  close((s) => s.labor!.f0[2] / s.labor!.f0[4]!, 10)
  close((s) => s.fiscal!.f0[0], closings)
  close((s) => s.fiscal!.f0[4], 6)
  close((s) => s.fiscal!.f0[8], closings * 20)
  close((s) => s.fiscal!.f0[11], 4)
  close((s) => s.research!.b0[2], 6)
  close((s) => s.research!.b0[3], closings)
  // Births, deaths and both ways of stating the death rate.
  close((s) => populationFlows(s.research!, 'world', '')[2]!, closings * 3)
  close((s) => populationFlows(s.research!, 'world', '')[6]!, 10)
  close((s) => healthFlows(s.research!, 'world', '')[0]!, 400 / 6)
  close((s) => healthFlows(s.research!, 'world', '')[6]!, closings * 20)
  for (const metric of [1, 2])
    for (const p of populationComparison(shown, metric).slice(1))
      expect(p.values.f0).toBeCloseTo(closings * (metric === 1 ? 30 : 20), 6)

  const metrics = indicatorsFor(
    { series: shown, world: { day: today }, annualView: true } as Save,
    (s) => ({ nominal: s.gdp!.nation.f0, real: s.gdp!.nation.f0, cpi: null }),
    { nominal: null, real: null, cpi: null },
  )
  for (const p of metrics.points.slice(1)) expect(p.growth).toBeCloseTo(0, 10)

  // Booked totals, and the year still in progress, are untouched.
  expect(JSON.stringify(booked)).toBe(saved)
  const open = annualSeries(rows.slice(0, 20), rows[19].day).at(-1)!
  expect(open.annual!.complete).toBe(false)
  expect(perYear(open)).toBe(open)
})
