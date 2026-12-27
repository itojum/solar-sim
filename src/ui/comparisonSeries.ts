import type { Faction } from '../sim/types'
import type { Sample } from '../worker/types'

// Preserve gaps, including legacy snapshots with padded zeroes before independence.
export function nationSeries(
  rows: Sample[],
  nation: Pick<Faction, 'id' | 'founded'>,
  metric: number,
  rate = 1,
) {
  const values: (number | null)[] = []
  const markers: number[] = []
  let first = rows.length
  let minPositive = Infinity
  let max = 0
  for (const row of rows) {
    // The legacy data column at index 1 is physical production, not GDP.
    const n =
      metric === 1
        ? (row.gdp?.nation[nation.id] ?? NaN) * rate
        : row.data[nation.id]?.[metric]
    if (row.day < nation.founded || !Number.isFinite(n)) {
      values.push(null)
      continue
    }
    // Draw the first sample of each run, including one-point histories.
    if (values.at(-1) == null || rows.length < 4) markers.push(values.length)
    if (n > 0 && n < minPositive) minPositive = n
    if (n > max) max = n
    if (first === rows.length) first = values.length
    values.push(n)
  }
  return { values, markers, first, minPositive, max }
}

export function compareRange(
  series: ReturnType<typeof nationSeries>[],
  rowCount: number,
) {
  let first = rowCount,
    min = Infinity,
    max = 0
  for (const s of series) {
    first = Math.min(first, s.first)
    min = Math.min(min, s.minPositive)
    max = Math.max(max, s.max)
  }
  return {
    hasData: first < rowCount,
    // Include a previous day for a single founding point (uPlot needs an x span).
    start: Math.max(0, Math.min(rowCount - 2, first)),
    log: max > 100 * min,
  }
}

// log(1+x) preserves true zeros. Axis labels and cursor readouts stay in original units.
export function compareRatio(value: number, max: number, log: boolean) {
  if (!(max > 0)) return 0
  return log ? Math.log1p(value) / Math.log1p(max) : value / max
}

export function logTicks(upper: number, height: number) {
  const ticks = [0]
  let last = 0
  for (let power = 1; power <= upper && Number.isFinite(power); power *= 10) {
    for (const m of [1, 2, 5]) {
      const n = m * power
      const pos = compareRatio(n, upper, true) * height
      if (n <= upper && pos - last >= 31) {
        ticks.push(n)
        last = pos
      }
    }
  }
  return ticks
}
