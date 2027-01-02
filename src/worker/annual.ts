import { calendarYear } from '../sim/movementHistory'
import { START_DAY, YEAR } from '../sim/core'
import type { ResearchPoint } from '../sim/researchHistory'
import type { Sample } from './types'

export { calendarYear }
const period = 30 / YEAR
// Positions of balances in a fiscal row and of flows in a research row.
const fiscalStocks = [4, 5, 11, 12]
const researchFlows = [3, 4, 7, 8, 9]

// Flows belong to the calendar year of settlement. Only annualised monetary
// amounts need converting back to the amount booked over 30 days.
function aggregate(rows: Sample[]): Sample {
  const end = rows.at(-1)!
  const year = calendarYear(end.day)
  const contiguous = rows.every((s, i) => !i || s.day - rows[i - 1].day === 30)
  const complete =
    contiguous &&
    (rows[0].day === START_DAY + 30 || calendarYear(rows[0].day - 30) < year) &&
    calendarYear(end.day + 30) > year
  const annual = {
    first: rows[0].day,
    count: rows.length,
    complete,
  }
  const result: Sample = { ...end, annual, closing: true }
  delete result.movements
  delete result.regionPeriod
  const gdp = (key: 'gdp' | 'realGdp') => {
    if (!rows.some((s) => s[key])) return
    const total: NonNullable<Sample['gdp']> = { nation: {}, body: {}, base: {} }
    for (const row of rows)
      for (const scope of ['nation', 'body', 'base'] as const) {
        const source = row[key]?.[scope],
          out = total[scope]
        for (const id in source) out[id] = (out[id] ?? 0) + source[id] * period
      }
    return total
  }
  result.gdp = gdp('gdp')
  result.realGdp = gdp('realGdp')
  const trade: NonNullable<Sample['trade']> = {}
  const labor: NonNullable<Sample['labor']> = {}
  const fiscal: NonNullable<Sample['fiscal']> = {}
  const regions: NonNullable<Sample['regions']> = {}
  const research: Record<string, ResearchPoint> = {}
  let output = 0
  const mix: number[] = []
  for (const row of rows) {
    if (row.mix && row.realGdp) {
      const weight = Object.values(row.realGdp.body).reduce((a, b) => a + b, 0)
      output += weight
      row.mix.forEach((v, i) => {
        mix[i] = (mix[i] ?? 0) + v * weight
      })
    }
    for (const id in row.trade) {
      const v = row.trade[id],
        t = (trade[id] ??= [0, 0])
      t[0] += v[0] * period
      t[1] += v[1] * period
    }
    for (const id in row.labor) {
      const v = row.labor[id],
        t = (labor[id] ??= [0, 0, 0, 0])
      // End-of-year headcounts, but pay is divided by total worker-periods.
      t[0] = end.labor?.[id]?.[0] ?? 0
      t[1] = end.labor?.[id]?.[1] ?? 0
      t[2] += v[2]
      t[3] += v[3]
      t[4] = (t[4] ?? 0) + (v[4] ?? v[1])
      for (const i of [5, 6, 7] as const)
        if (v[i] != null) t[i] = (t[i] ?? 0) + v[i]
    }
    for (const id in row.fiscal) {
      const v = row.fiscal[id],
        t = (fiscal[id] ??= [])
      for (let i = 0; i < v.length; i++) {
        if (fiscalStocks.includes(i)) t[i] = v[i]
        else t[i] = (t[i] ?? 0) + v[i] * (i >= 8 && i <= 10 ? 1 : period)
      }
    }
    for (const id in row.regionPeriod) {
      const v = row.regionPeriod[id],
        t = (regions[id] ??= [])
      for (let i = 0; i < v.length; i++)
        t[i] = (t[i] ?? 0) + v[i] * (i < 4 ? period : 1)
    }
    for (const id in row.research) {
      const v = row.research[id]
      // A transfer cannot reassign earlier spending or migration to the new owner.
      const key = end.research?.[id]?.[0] === v[0] ? id : id + '@' + v[0]
      const t = (research[key] ??= [v[0], v[1], 0, 0, 0, 0, 0, 0, 0, 0])
      if (row === end) {
        t[2] = v[2]
        t[5] = v[5]
        t[6] = v[6]
        t[11] = v[11]
      }
      for (const i of [3, 4, 7, 8, 9] as const) t[i] += v[i]
      const p = v[10],
        m = v[12]
      if (p) {
        const pop = (t[10] ??= [0, 0, 0, 0, 0, 0])
        if (row === end) {
          pop[0] = p[0]
          pop[1] = p[1]
        }
        const move = row.movements?.[id]
        if (move)
          for (const i of [0, 1, 2, 3] as const) pop[i + 2] += move[i]
      }
      if (m) {
        const a = (t[12] ??= [0, 0, 0, 0, 0])
        a[0] += m[0]
        a[1] += m[1]
        a[2] += m[2]
        a[3] = m[3]
        a[4] = (a[4] ?? 0) + 1
      }
    }
  }
  result.mix = output > 0 ? mix.map((v) => v / output) : undefined
  result.trade = trade
  result.fiscal = fiscal
  result.labor = labor
  result.research = research
  result.regions = regions
  return result
}

export function annualSeries(series: Sample[]) {
  const out: Sample[] = []
  let group: Sample[] = []
  const flush = () => {
    if (!group.length) return
    const last = group.at(-1)!
    if (last.annual) out.push(last)
    else out.push(aggregate(group))
    group = []
  }
  for (const s of series) {
    if (
      s.day <= START_DAY ||
      s.closing === false ||
      (s.closing == null && (s.day - START_DAY) % 30 !== 0)
    )
      continue
    if (group.length && calendarYear(s.day) !== calendarYear(group[0].day))
      flush()
    if (group.at(-1)?.day === s.day) group.pop()
    group.push(s)
  }
  flush()
  return out
}

// A calendar year books 12 or 13 whole closings, 360 or 390 days. Compare
// years by what the same daily rate amounts to over one full year. Stored
// totals stay as booked, so years compacted earlier are corrected as well.
// Stocks, prices and the last closing's headcounts are left alone.
export const yearScale = (s: Sample) =>
  s.annual?.complete ? 1 / (s.annual.count * period) : 1

const scaled = (v: Record<string, number>, k: number) => {
  const out: Record<string, number> = {}
  for (const id in v) out[id] = v[id] * k
  return out
}
// Received history keeps its compacted years between updates. Convert each
// once, and let it go with the record it came from.
const converted = new WeakMap<Sample, Sample>()
export function fullYear(s: Sample): Sample {
  const k = yearScale(s)
  if (k === 1) return s
  let row = converted.get(s)
  if (!row) converted.set(s, (row = convert(s, k)))
  return row
}
function convert(s: Sample, k: number): Sample {
  const gdp = (v: Sample['gdp']) =>
    v && {
      nation: scaled(v.nation, k),
      body: scaled(v.body, k),
      base: scaled(v.base, k),
    }
  const rows = <T extends readonly unknown[]>(
    source: Record<string, T> | undefined,
    flow: (i: number) => boolean,
  ) => {
    if (!source) return
    const out: Record<string, T> = {}
    for (const id in source)
      out[id] = source[id].map((v, i) =>
        typeof v === 'number' && flow(i) ? v * k : v,
      ) as unknown as T
    return out
  }
  const research = rows(s.research, (i) => researchFlows.includes(i))
  for (const id in research) {
    const v = research[id]
    if (v[10]) {
      const [people, elder, ...moves] = v[10]
      v[10] = [people, elder, ...moves.map((n) => n * k)] as typeof v[10]
    }
    if (v[12]) {
      const [need, ordered, served, insured, periods] = v[12]
      v[12] = [need * k, ordered * k, served * k, insured, periods && periods * k]
    }
  }
  return {
    ...s,
    gdp: gdp(s.gdp),
    realGdp: gdp(s.realGdp),
    trade: rows(s.trade, () => true),
    regions: rows(s.regions, () => true),
    labor: rows(s.labor, (i) => i >= 2),
    fiscal: rows(s.fiscal, (i) => !fiscalStocks.includes(i)),
    research,
  }
}
