import { START_DAY, YEAR } from '../sim/core'
import type { ResearchPoint } from '../sim/researchHistory'
import type { Sample } from './types'

export const calendarYear = (day: number) =>
  new Date(946728000000 + day * 86400000).getUTCFullYear()
const period = 30 / YEAR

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
  const legacyFlows = rows.some((s) => !s.movements || !s.regionPeriod)
  const annual = {
    first: rows[0].day,
    count: rows.length,
    complete,
    legacyFlows,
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
        if (i === 4 || i === 5 || i === 11 || i === 12) t[i] = v[i]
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
        if (!legacyFlows && move)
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
  result.regions = legacyFlows ? undefined : regions
  return result
}

export function annualSeries(series: Sample[], today: number) {
  const out: Sample[] = []
  let group: Sample[] = []
  const flush = () => {
    if (!group.length) return
    const last = group.at(-1)!
    if (last.annual) out.push(last)
    else if (
      group.length === 1 &&
      !last.movements &&
      calendarYear(last.day) < calendarYear(today) - 1
    ) {
      // Sparse legacy records contain only one month. Never label it an annual total.
      out.push({
        ...last,
        annual: { first: last.day, count: 1, complete: false, legacy: true },
        trade: undefined,
        gdp: undefined,
        realGdp: undefined,
        regions: undefined,
        fiscal: undefined,
        occupations: undefined,
        labor: undefined,
        research: undefined,
      })
    } else out.push(aggregate(group))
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
