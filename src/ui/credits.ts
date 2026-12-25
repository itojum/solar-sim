// Large amounts use the same Japanese four-digit groups throughout. Preserve
// small unit prices so that a low wage or positive inventory never reads as 0.
const units = ['', '万', '億', '兆', '京', '垓']
const scaled = new Intl.NumberFormat('ja-JP', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const decimal = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 })
const precise = new Intl.NumberFormat('ja-JP', { maximumSignificantDigits: 5 })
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
    (Math.abs(group) >= 1000 ? precise : scaled).format(group) + units[order]
  )
}
export function creditAmount(value?: number | null) {
  if (value == null || !Number.isFinite(value)) return '―'
  const v = Math.abs(value)
  if (v >= 10000) return compactAmount(value)
  if (v > 0 && v < 1e-7) return value < 0 ? '>−0.0001' : '<0.0001'
  return (v >= 1 ? decimal : precise).format(value || 0)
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
