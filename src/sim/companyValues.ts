import { roll } from './core'
import type { Company } from './companies'

export const companyAxes = {
  expansion: ['拡張', '維持', '新規区画の取得と既存区画の増設のどちらを重視するか'],
  diversity: ['多角', '専業', '関連事業と本業のどちらに投資するか'],
  caution: ['挑戦', '慎重', '借入や資金不足のリスクをどの程度避けるか'],
  horizon: ['長期', '短期', '将来の販売機会と当期の採算のどちらを重視するか'],
  sharing: ['還元', '蓄積', '従業員の給与に上乗せするか社内に留保するか'],
  publicGood: ['公益', '営利', '生活物資の不足や被災に際して地域をどれだけ支援するか'],
} as const
export type CompanyValues = Record<keyof typeof companyAxes, number>
export const companyKeys = Object.keys(companyAxes) as (keyof CompanyValues)[]
// Display innovation on the left without changing stored preferences.
export function companyPosition(v: CompanyValues, key: keyof CompanyValues) {
  return key === 'caution' ? v[key] : 100 - v[key]
}

export type Management = {
  generation: number
  since: number
  losses: number
  sales?: number
}

// Independent of world draws, branch count and iteration order.
export function companyValues(seed: number, id: string): CompanyValues {
  const state = { rngState: (seed ^ 0x375b31d1) >>> 0 }
  for (const c of id)
    state.rngState = Math.imul(state.rngState ^ c.charCodeAt(0), 16777619) >>> 0
  const value = () => Math.round(15 + roll(state) * 80)
  return {
    expansion: value(),
    diversity: value(),
    caution: value(),
    horizon: value(),
    sharing: value(),
    publicGood: value(),
  }
}

export function completeValues(seed: number, id: string, v?: CompanyValues) {
  if (v && v.sharing != null && v.publicGood != null) return v
  const initial = companyValues(seed, id)
  return v ? { ...v, sharing: v.sharing ?? initial.sharing,
    publicGood: v.publicGood ?? initial.publicGood } : initial
}

export function valuesOf(seed: number, f: Company) {
  return (f.values = completeValues(seed, f.id, f.values))
}

// Directional learning slows at the ends of the scale.
function adapt(value: number, direction: number) {
  const room = direction > 0 ? 100 - value : value
  return Math.round((value + direction * room * 0.04) * 100) / 100
}

export function reviewManagement(seed: number, day: number, f: Company) {
  const rows = f.reports?.flows
  if (rows?.length !== 12) return
  const v = valuesOf(seed, f)
  const m: Management = (f.management ??= {
    generation: 1, since: f.founded ?? day, losses: 0,
  })
  let sales = 0, net = 0
  for (const row of rows) {
    sales += row[0]
    net += row[2]
  }
  const trend = m.sales == null ? 0 :
    (sales - m.sales) / Math.max(sales, m.sales, 1e-9)
  m.sales = sales
  m.losses = net < 0 ? m.losses + 1 : 0
  const margin = net / Math.max(sales, Math.abs(net), 1e-9)
  const performance = Math.max(-1, Math.min(1, 4 * margin))
  v.expansion = adapt(v.expansion, (trend + performance) / 2)
  // A profitable but shrinking business has a reason to diversify.
  v.diversity = adapt(v.diversity, (performance - trend) / 2)
  v.caution = adapt(v.caution, -performance)
  v.horizon = adapt(v.horizon, (trend + performance) / 2)
  v.sharing = adapt(v.sharing, performance)
  v.publicGood = adapt(v.publicGood, performance * 0.5)
  if (m.losses < 3 && day - m.since < 15 * 360) return
  const next = companyValues(seed, f.id + '/' + ++m.generation)
  for (const key of companyKeys)
    v[key] = Math.round(70 * v[key] + 30 * next[key]) / 100
  m.since = day
  m.losses = 0
}
