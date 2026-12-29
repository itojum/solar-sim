import { roll } from './core'
import type { Company } from './companies'

export const companyAxes = {
  expansion: ['維持', '拡張', '既存拠点の増設と新拠点への進出のどちらを重視するか'],
  diversity: ['専業', '多角', '本業と関連事業のどちらに投資するか'],
  caution: ['挑戦', '慎重', '借入や資金不足のリスクをどの程度避けるか'],
  horizon: ['短期', '長期', '当期の採算と将来の販売機会のどちらを重視するか'],
} as const
export type CompanyValues = Record<keyof typeof companyAxes, number>
export const companyKeys = Object.keys(companyAxes) as (keyof CompanyValues)[]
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
  }
}

export function valuesOf(seed: number, f: Company) {
  return (f.values ??= companyValues(seed, f.id))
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
  if (m.losses < 3 && day - m.since < 15 * 360) return
  const next = companyValues(seed, f.id + '/' + ++m.generation)
  for (const key of companyKeys)
    v[key] = Math.round(70 * v[key] + 30 * next[key]) / 100
  m.since = day
  m.losses = 0
}
