import { YEAR } from '../sim/core'
import { date } from './common'

// Scale arithmetic for every line chart, kept free of the canvas so that the
// ranges and labels can be tested directly.
const mantissas = [1, 2, 2.5, 5, 10]
export function niceStep(span: number, count: number, integer = false) {
  if (!(span > 0)) return 1
  const raw = span / Math.max(1, count)
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = mantissas.find((m) => m * power >= raw * (1 - 1e-9))! * power
  return integer ? Math.max(1, Math.ceil(step)) : step
}

export type Range = {
  min: number
  max: number
  ticks: number[]
  // The axis leaves out zero, so heights must not be read as proportions.
  cut: boolean
}
// `height` is the plotting height in CSS pixels. At least four intervals are
// requested; the ends are whole steps, so both carry a label.
export function valueRange(
  low: number,
  high: number,
  height: number,
  zoom: boolean,
  integer = false,
): Range {
  let lo = Math.min(low, high),
    hi = Math.max(low, high)
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) lo = hi = 0
  const cut = zoom && (lo > 0 || hi < 0)
  if (!cut) {
    lo = Math.min(0, lo)
    hi = Math.max(0, hi)
  }
  // Rounding noise around a constant is a flat line, not a range: steps that
  // small would not even advance the counter below.
  if (hi - lo <= Math.max(Math.abs(hi), Math.abs(lo)) * 1e-6) {
    const pad = hi === 0 ? 1 : Math.abs(hi) * 0.05
    if (hi === 0) hi = pad
    else {
      lo -= pad
      hi += pad
    }
  }
  const count = Math.max(4, Math.min(7, Math.floor(height / 46)))
  const step = niceStep(hi - lo, count, integer)
  const first = Math.floor(lo / step + 1e-9),
    last = Math.max(first + 1, Math.ceil(hi / step - 1e-9))
  const ticks: number[] = []
  for (let i = first; i <= last; i++)
    ticks.push(Number((i * step).toPrecision(12)))
  const min = ticks[0],
    max = ticks[ticks.length - 1]
  // Rounding outwards can reach zero by itself; nothing is hidden then.
  return { min, max, ticks, cut: cut && (min > 0 || max < 0) }
}
// Worth offering a closer view only when zero squeezes the line to the top.
export const squeezed = (low: number, high: number) =>
  low > 0 ? low / high > 0.35 : high < 0 && high / low > 0.35

const dayOf = (year: number, month = 0) =>
  (Date.UTC(year, month, 1, 12) - 946728000000) / 86400000
const monthSteps = [1, 2, 3, 6, 12, 24, 60, 120, 240, 600, 1200]
// The first and last days always carry a full date. Between them, calendar
// months or years, never closer than `space` pixels to a neighbour.
export function dayTicks(min: number, max: number, width: number, space = 96) {
  if (!(max > min) || width <= 0) return [min]
  const px = width / (max - min)
  const step =
    monthSteps.find((m) => m * 30.4 * px >= space * 0.8) ??
    monthSteps[monthSteps.length - 1]
  const origin = new Date(946728000000 + min * 86400000)
  const ticks = [min]
  let month =
    Math.ceil((origin.getUTCFullYear() * 12 + origin.getUTCMonth()) / step) *
    step
  for (;;) {
    const day = dayOf(Math.floor(month / 12), month % 12)
    if ((max - day) * px < space) break
    if ((day - min) * px >= space) ticks.push(day)
    month += step
  }
  ticks.push(max)
  return ticks
}
export function dayLabels(ticks: number[]) {
  return ticks.map((day, i) => {
    const full = date(day)
    if (i === 0 || i === ticks.length - 1) return full
    return full.slice(5, 7) === '01'
      ? full.slice(0, 4) + '年'
      : full.slice(0, 7)
  })
}

const span = (days: number) =>
  days < 60
    ? Math.max(0, Math.round(days)) + '日'
    : days < YEAR
      ? Math.round(days / 30.4) + 'か月'
      : (days / YEAR).toFixed(1).replace('.0', '') + '年'
// How far the records reach, and whether that covers the chosen period.
export function coverage(first: number, last: number, years: number) {
  const days = last - first
  return {
    text: date(first) + '〜' + date(last) + '（' + span(days) + '分）',
    short:
      years > 0 && days < years * YEAR - 200
        ? years + '年のうち記録は' + span(days) + '分'
        : undefined,
  }
}

export type Change = { delta: number; rate?: number; from: number }
export function changeOver(
  days: number[],
  values: (number | null | undefined)[],
): Change | undefined {
  const first = values.findIndex((v) => v != null),
    last = values.findLastIndex((v) => v != null)
  if (first < 0 || last <= first) return
  const a = values[first]!,
    b = values[last]!
  return {
    delta: b - a,
    rate: a > 0 && b >= 0 ? b / a - 1 : undefined,
    from: days[first],
  }
}
