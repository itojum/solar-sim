// Every screen reads amounts through this file: Japanese four-digit groups,
// two decimals at most, and a plain 0 once a value would round away. Pass the
// original to a title when the exact figure matters.
const units = ['', '万', '億', '兆', '京', '垓']
const scaled = new Intl.NumberFormat('ja-JP', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const decimal = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 })
const significant = new Intl.NumberFormat('ja-JP', {
  maximumSignificantDigits: 3,
})
const integers = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 0 })
export function compactAmount(value: number) {
  if (!Number.isFinite(value)) return '―'
  const v = Math.abs(value)
  if (v < 10000) return integers.format(Math.round(value) || 0)
  let order = Math.floor(Math.log10(v) / 4)
  if (v / 10000 ** order >= 9999.995) order++
  if (order >= units.length) return value.toExponential(2)
  const group = value / 10000 ** order
  return (
    (Math.abs(group) >= 1000 ? integers : scaled).format(group) + units[order]
  )
}
export function creditAmount(value?: number | null) {
  if (value == null || !Number.isFinite(value)) return '―'
  const v = Math.abs(value)
  if (v >= 10000) return compactAmount(value)
  if (v < 0.005) return '0'
  return (v >= 1000 ? integers : decimal).format(value)
}
// Recipe inputs and unit freight are meaningful well below a hundredth.
export function fineAmount(value?: number | null) {
  if (value == null || !Number.isFinite(value)) return '―'
  const v = Math.abs(value)
  if (v >= 1) return creditAmount(value)
  return v < 1e-6 ? '0' : significant.format(value)
}
// Stock divided by consumption explodes when almost nothing is used. Beyond a
// few years the exact number of days says nothing more.
export function remaining(days?: number | null) {
  if (days == null || !Number.isFinite(days)) return '―'
  if (days >= 3650) return '10年以上'
  if (days >= 730) return '約' + (days / 365.25).toFixed(1) + '年'
  return integers.format(Math.round(days)) + '日'
}
const grouping = [1e20, 1e16, 1e12, 1e8, 1e4, 1]
// Axis labels share one unit and only the decimals their spacing needs.
export function axisNumbers(values: number[], suffix = '') {
  const known = values.filter((v) => v != null)
  if (!known.length) return []
  const max = Math.max(...known.map(Math.abs))
  const unit = grouping.find((u) => max >= u) ?? 1
  const name = units[Math.round(Math.log10(unit) / 4)]
  const gap = known.length > 1 ? Math.abs(known[1] - known[0]) / unit : 1
  let digits = 0
  while (
    digits < 6 &&
    Math.abs(gap * 10 ** digits - Math.round(gap * 10 ** digits)) > 1e-6
  )
    digits++
  const f = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: digits })
  return values.map((v) =>
    v == null
      ? ''
      : v === 0
        ? '0' + suffix
        : f.format(v / unit) + name + suffix,
  )
}
export function headcount(n: number, full = false) {
  if (!Number.isFinite(n)) return '―'
  return (
    (full ? integers.format(Math.round(n)) : compactAmount(Math.round(n))) +
    ' 人'
  )
}
// Arguments are percentage points. A positive but tiny unemployed population
// is different from full employment.
export function percentPoints(value?: number | null, fixed = false) {
  if (value == null || !Number.isFinite(value)) return '―'
  if (value > 0 && value < 0.005) return '<0.01%'
  if (value < 0 && value > -0.005) return '>−0.01%'
  return (fixed ? value.toFixed(2) : Number(value.toFixed(2)).toString()) + '%'
}
