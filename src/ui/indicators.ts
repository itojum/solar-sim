import { START_DAY, YEAR } from '../sim/core'
import type { Sample, Save } from '../worker/types'

export type Observation = {
  nominal: number | null
  real: number | null
  cpi: number | null
}
type Point = Observation & { day: number }
function change(n: number | null, p?: number | null) {
  return n != null && p != null && p > 0 ? n / p - 1 : undefined
}
function indicators(now: Point, prior?: Point) {
  return {
    ...now,
    nominalGrowth: change(now.nominal, prior?.nominal),
    growth: change(now.real, prior?.real),
    inflation: change(now.cpi, prior?.cpi),
    deflatorGrowth:
      now.nominal != null &&
      now.real != null &&
      now.real > 0 &&
      prior?.nominal &&
      prior.nominal > 0 &&
      prior.real &&
      prior.real > 0
        ? now.nominal / now.real / (prior.nominal / prior.real) - 1
        : undefined,
    deflator:
      now.nominal != null && now.nominal > 0 && now.real != null && now.real > 0
        ? (100 * now.nominal) / now.real
        : undefined,
  }
}

function windowMean(rows: Map<number, Point>, day: number): Point | undefined {
  let nominal = 0,
    real = 0,
    cpi = 0
  for (let i = 0; i < 12; i++) {
    const date = day - 30 * i
    if (date <= START_DAY) return
    const row = rows.get(date)
    if (!row) return
    nominal += row.nominal ?? NaN
    real += row.real ?? NaN
    cpi += row.cpi ?? NaN
  }
  return {
    day,
    nominal: Number.isFinite(nominal) ? nominal / 12 : null,
    real: Number.isFinite(real) ? real / 12 : null,
    cpi: Number.isFinite(cpi) ? cpi / 12 : null,
  }
}

// Detail averages are not observations. Keep the recorded single closings for
// charts, and only compare two complete, adjacent, non-overlapping 12-period windows.
export function indicatorsFor(
  save: Save,
  read: (s: Sample) => Observation,
  current: Observation,
  average = false,
  years = 0,
) {
  if (save.annualView) {
    let last: Point | undefined
    let complete = false
    const points: ReturnType<typeof indicators>[] = []
    for (const s of save.series) {
      if (!s.annual) continue
      const row = { day: s.day, ...read(s) }
      const prior =
        complete &&
        s.annual.complete &&
        last &&
        Math.abs(row.day - last.day - YEAR) < 32
          ? last
          : undefined
      if (!years || s.day >= save.world.day - years * YEAR)
        points.push(indicators(row, prior))
      last = row
      complete = s.annual.complete
    }
    return {
      ...(points.at(-1) ??
        indicators({
          day: save.world.day,
          nominal: null,
          real: null,
          cpi: null,
        })),
      points,
      prior: undefined,
    }
  }
  const close = save.world.accountsDay
  const first = years ? save.world.day - years * YEAR : -Infinity
  const rows: Point[] = []
  const byDay = new Map<number, Point>()
  if (close != null) {
    for (const sample of save.series) {
      const day = sample.day
      if (
        sample.annual ||
        sample.closing === false ||
        day > close ||
        day < first - YEAR - 32 ||
        day <= (rows.at(-1)?.day ?? -Infinity)
      )
        continue
      if (day === close && !average) continue
      if (
        sample.closing == null &&
        day >= START_DAY &&
        (day - START_DAY) % 30 !== 0
      )
        continue
      const next = read(sample)
      if (next.nominal == null && next.cpi == null && next.real == null)
        continue
      const row = { day, ...next }
      rows.push(row)
      byDay.set(day, row)
    }
    if (!average && current.nominal != null)
      rows.push({ day: close, ...current })
  }
  let before = 0
  let prior: Point | undefined
  const points: ReturnType<typeof indicators>[] = []
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const target = row.day - YEAR
    while (
      before + 1 < i &&
      Math.abs(rows[before + 1].day - target) <
        Math.abs(rows[before].day - target)
    )
      before++
    // A thinned annual series has no exact 12th closing. Recent gaps, on
    // the other hand, must not silently substitute an adjacent month.
    const annual = target < save.world.day - 3653 || target < START_DAY
    const candidate =
      byDay.get(row.day - 360) ?? (annual ? rows[before] : undefined)
    prior =
      candidate &&
      candidate.day !== START_DAY &&
      Math.abs(candidate.day - target) <= 32
        ? candidate
        : undefined
    if (row.day >= first) points.push(indicators(row, prior))
  }
  let now: Point = { day: close ?? save.world.day, ...current }
  if (average) {
    const latest =
      close != null && save.average?.count === 12
        ? windowMean(byDay, close)
        : undefined
    prior = latest ? windowMean(byDay, latest.day - 360) : undefined
    if (latest) now = { ...latest, cpi: latest.cpi ?? current.cpi }
    if (latest?.cpi == null && prior) prior = { ...prior, cpi: null }
  } else if (rows.at(-1)?.day !== close) prior = undefined
  const stats = indicators(now, prior)
  return { ...stats, points, prior }
}
export const annualNote =
  '直近1年平均の前年比は、直近12期とその前の12期（各360日）の平均を比較します。24期そろうまでは未集計です。'
export const recentNote =
  '各決算の前年比は12期前の1期と比較します。年次記録では約1年前の値を使います。'
export const priceNote =
  '消費者物価指数（CPI）は水、食料、エネルギー、燃料、酸素、生命維持装置、医薬品、衣料品、加工食品、家庭用品の購入費を固定数量で比較し、加工品は在庫の平均品質で単価を補正します。2026年開始時の地球を100とし、地域の集計は居住人口で重み付けします。インフレ率はCPIの前年比です。GDPデフレーターは生産品の構成にも左右されるため、100を下回っていても消費者物価が下落中とは限りません。'
