import { specialistShare } from './employment'
import type { Base, World } from './types'

export const occupations = [
  '自給農民',
  '農林水産従事者',
  '一般作業員',
  'サービス従事者',
  '技能労働者',
  '事務職員',
  '技術者',
  '専門職',
  '研究者',
  '管理職',
  '公務員',
  '軍人',
] as const
export const schooling = [
  '基礎教育未修了',
  '初等教育',
  '中等教育',
  '職業教育',
  '高等教育',
  '大学院教育',
] as const
const [
  self,
  farm,
  manual,
  service,
  skilled,
  clerk,
  engineer,
  professional,
  scientist,
  manager,
  civil,
  forces,
] = occupations.map((_, i) => i)
const vector = () => Array<number>(occupations.length).fill(0)
export type OccupationBook = {
  employed: number[]
  vacancies: number[]
  seeking: number[]
  wages: number[]
  education: number[]
  mismatch: number[]
  inKind: number
  graduates: number
  coursePlaces: number
  // Last completed year of basic schooling, retained through short-term shocks.
  secondary: number
  primary: number
  publicPay: number
  defenseShare: number
}
function emptyBook(): OccupationBook {
  return {
    employed: vector(),
    vacancies: vector(),
    seeking: vector(),
    wages: vector(),
    mismatch: vector(),
    education: [],
    inKind: 0,
    graduates: 0,
    coursePlaces: 0,
    secondary: 0,
    primary: 0,
    publicPay: 0,
    defenseShare: 0,
  }
}
const customer = new Set([
  '医療',
  '介護',
  '保育',
  '教育・職業訓練',
  '商業・生活支援',
  '旅客・観光',
])
export const desk = new Set(['商社', 'オフィス', '情報通信', '金融・保険'])
const licensed = new Set(['医療', '教育・職業訓練', '金融・保険', 'オフィス'])
export function mainRole(name: string) {
  if (name === '農場') return farm
  if (name === '研究所') return scientist
  if (name === '大学') return professional
  if (customer.has(name)) return service
  if (desk.has(name)) return clerk
  return manual
}
// Technicians complement the existing engineer and automation constraints.
// A staffed production line needs a minimum crew of trained operators.
export function operatorShare(name: string, level: number) {
  if (mainRole(name) !== manual && name !== '農場') return 0
  const entry = name === '農場' ? 0.02 : name === '造船所' ? 0.18 : 0.07
  return Math.min(0.45, entry + 0.035 * Math.max(0, level - 1))
}
export function generalEducation(b: Base) {
  const a = b.academy
  const general = Math.max(
    0,
    (b.labor?.force ?? a?.force ?? 0) -
      (a?.skilled ?? 0) -
      (a?.engineers ?? 0) -
      (a?.scientists ?? 0),
  )
  const o = b.occupations
  const secondary = Math.floor(general * (o?.secondary ?? 0.65))
  const primary = Math.min(
    general - secondary,
    Math.floor(general * (o?.primary ?? 0.3)),
  )
  return [
    general - primary - secondary,
    primary,
    secondary,
    a?.skilled ?? 0,
    a?.engineers ?? 0,
    a?.scientists ?? 0,
  ]
}
export function schoolYear(b: Base) {
  const o = b.occupations
  if (!o) return
  const lessons = b.serviceMarket?.['教育・職業訓練']
  if (!lessons?.need) return
  const access = Math.min(1, lessons.served / lessons.need)
  const next = (o.primary * access) / 6
  o.primary += (Math.max(0, 1 - o.primary - o.secondary) * access) / 6 - next
  o.secondary += next
}
export function publicAssignments(b: Base, pay: number, defense: number) {
  const o = b.occupations
  if (!o) return
  o.publicPay = pay
  o.defenseShare = defense
}
// A facility's total is authoritative. Allocate whole posts in a fixed order,
// spending each qualification only once, and keep managers inside headcount.
function distribute(
  b: Base,
  name: string,
  count: number,
  workers: boolean,
  add: (role: number, n: number) => void,
) {
  if (!count) return
  const first = mainRole(name)
  if (name === '大学' || name === '研究所') return add(first, count)
  let left = count
  function take(role: number, n: number) {
    const used = Math.min(left, Math.max(0, n))
    if (used) {
      add(role, used)
      left -= used
    }
  }
  const x = b.businesses![name]
  const level =
    b.equipment?.[name]?.levels.automation ?? b.labor?.automation ?? 1
  const experts = workers
    ? (x.specialists ?? 0)
    : Math.ceil(specialistShare(name, b) * count)
  take(licensed.has(name) ? professional : engineer, experts)
  take(skilled, Math.floor(operatorShare(name, level) * count))
  take(manager, Math.floor(left / 40))
  if (first === manual || first === farm) take(clerk, Math.floor(left / 30))
  take(first, left)
}

export function workplace(b: Base, name: string) {
  const out = vector()
  distribute(b, name, b.businesses?.[name]?.workers ?? 0, true, (i, n) => {
    out[i] += n
  })
  return out
}

// Reconcile the occupation ledger only at a close, never in the daily loop.
export function closeOccupations(b: Base) {
  const l = b.labor,
    shops = b.businesses
  if (!l || !shops || b.unmanned || b.status === 'abandoned') {
    b.occupations = undefined
    return
  }
  const old = b.occupations
  const o = (b.occupations ??= emptyBook())
  if (!old) {
    o.secondary = 0.65
    o.primary = 0.3
  }
  const previous = o.employed.slice()
  o.employed.fill(0)
  o.vacancies.fill(0)
  o.wages.fill(0)
  o.mismatch.fill(0)
  o.education = generalEducation(b)
  let wage = 0
  const fill = (i: number, n: number) => {
    o.employed[i] += n
    o.wages[i] += wage * n
  }
  const need = (i: number, n: number) => {
    o.vacancies[i] += n
  }
  for (const name in shops) {
    const x = shops[name]
    if (x.state === '閉鎖') continue
    const n = x.workers ?? 0
    wage = x.wage ?? 0
    distribute(b, name, n, true, fill)
    const open = Math.max(0, (x.openings ?? 0) - n)
    distribute(b, name, open, false, need)
    if (x.trainedLimit != null)
      o.mismatch[mainRole(name)] += Math.max(0, n - x.trainedLimit)
  }
  // Existing public pay covers staff seconded from administrative and site
  // contracts. It has already gone to households. Do not post it again.
  const posts = Math.min(
    o.employed[clerk] + o.employed[manual],
    Math.floor(o.publicPay / Math.max(0.000001, l.reference)),
  )
  const military = Math.min(
    o.employed[manual],
    Math.floor(posts * o.defenseShare),
  )
  const administration = Math.min(o.employed[clerk], posts - military)
  function assign(from: number, to: number, n: number) {
    if (!n) return
    const money = (o.wages[from] * n) / o.employed[from]
    o.employed[from] -= n
    o.employed[to] += n
    o.wages[from] -= money
    o.wages[to] += money
  }
  assign(manual, forces, military)
  assign(clerk, civil, administration)
  // Non-market food has already been metered as output and consumption.
  // It cannot also be a household debt or a paid sale.
  const p = b.plant
  o.inKind = 0
  if (p && o.employed[farm] && p.made[3] > 0 && p.unpaid?.[3]) {
    const units = Math.min(
      p.made[3],
      p.unpaid[3],
      Math.max(0, p.used[3] - p.inputs[3] - (p.spoiled?.[3] ?? 0)),
    )
    const producers = Math.floor((o.employed[farm] * units) / p.made[3])
    if (producers) {
      assign(farm, self, producers)
      o.inKind = units * p.price[3]
    }
  }
  // Retain last occupation for displaced workers. Residual jobseekers have
  // no recorded prior job. Pro-rate when jobs recover in several industries.
  let seeking = 0
  for (let i = 0; i < occupations.length; i++) {
    o.seeking[i] += Math.max(0, previous[i] - o.employed[i])
    seeking += o.seeking[i]
  }
  if (seeking > l.unemployed) {
    let left = l.unemployed
    for (let i = 0; i < occupations.length; i++) {
      const n = o.seeking[i]
      o.seeking[i] = seeking ? Math.round((n * left) / seeking) : 0
      left -= o.seeking[i]
      seeking -= n
    }
  }
}

export function occupationSnapshot(w: World) {
  const out: Record<string, number[]> = {}
  for (const id in w.bases) {
    const b = w.bases[id],
      o = b.occupations
    if (!o || b.unmanned || b.status === 'abandoned') continue
    out[id] = o.employed.slice()
    for (const key of [b.bodyId, b.ownerId]) {
      const row = (out[key] ??= vector())
      for (let i = 0; i < row.length; i++) row[i] += o.employed[i]
    }
  }
  return out
}
