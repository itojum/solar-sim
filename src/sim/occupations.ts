import { clearRow } from './numericRows'
import { operatingSites } from './workplaces'
import { specialistShare } from './employment'
import { earningsTrend, profit } from './branchFacts'
import type { Base, Business, World } from './types'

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
  staffingGap: number
  positions: number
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
    staffingGap: 0,
    positions: 0,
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
  return operators(name, mainRole(name), level)
}
function operators(name: string, role: number, level: number) {
  if (role !== manual && role !== farm) return 0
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
  // Replace only the entering cohort, not the qualifications of incumbents.
  // The 15–19 census bin covers five years. Older saves have four young bins.
  const d = b.demography
  const entrants = ((d?.ages?.[3] ?? (d?.young ?? 0) / 4) * b.population) / 5
  const turnover = Math.min(1, entrants / Math.max(1, b.labor?.force ?? 0))
  const next = (o.primary * access) / 6
  o.primary += (Math.max(0, 1 - o.primary - o.secondary) * access) / 6 - next
  o.secondary += next
  o.primary *= 1 - turnover
  o.secondary *= 1 - turnover
  const enrolled = turnover * access
  o.primary += enrolled * (1 - access)
  o.secondary += enrolled * access
}
export function publicAssignments(b: Base, pay: number, defense: number) {
  const o = b.occupations
  if (!o) return
  o.publicPay = pay
  o.defenseShare = defense
}
// A facility's total is authoritative. Allocate whole posts in a fixed order,
// spending each qualification only once, and keep managers inside headcount.
function addPosts(
  counts: number[],
  wages: number[] | undefined,
  wage: number,
  role: number,
  count: number,
) {
  if (!count) return
  counts[role] += count
  if (wages) wages[role] += wage * count
}

function distribute(
  level: number,
  name: string,
  count: number,
  first: number,
  experts: number,
  counts: number[],
  wages?: number[],
  wage = 0,
) {
  if (name === '大学' || name === '研究所')
    return addPosts(counts, wages, wage, first, count)
  const trained = Math.min(count, Math.max(0, experts))
  if (trained)
    addPosts(
      counts,
      wages,
      wage,
      licensed.has(name) ? professional : engineer,
      trained,
    )
  let left = count - trained
  const crew = Math.min(left, Math.floor(operators(name, first, level) * count))
  addPosts(counts, wages, wage, skilled, crew)
  left -= crew
  const managers = Math.floor(left / 40)
  addPosts(counts, wages, wage, manager, managers)
  left -= managers
  if (first === manual || first === farm) {
    const clerks = Math.floor(left / 30)
    addPosts(counts, wages, wage, clerk, clerks)
    left -= clerks
  }
  addPosts(counts, wages, wage, first, left)
}

export function workplace(b: Base, name: string) {
  const out = vector()
  const shop = b.businesses?.[name]
  if (!shop?.workers) return out
  distribute(
    shop.manualShift
      ? 1
      : (b.equipment?.[name]?.levels.automation ?? b.labor?.automation ?? 1),
    name,
    shop.workers,
    mainRole(name),
    shop.specialists ?? 0,
    out,
  )
  return out
}

// Estimate posts that can stay open on recurring income after this close.
// Temporary hiring out of reserves does not imply a permanent vacancy.
export function fundedVacancies(name: string, x: Business, gap: number) {
  if (!gap || !x.wage || x.wage <= 0 || x.arrears || x.state === '閉鎖' || x.state === '休止')
    return 0
  const slots = Math.min(gap, x.laborPlan?.remaining ?? gap)
  if (!slots || name === '研究所' || name === '大学') return slots
  const trend = earningsTrend(x)
  // The opening calibration clears cash flows but retains the earnings trend.
  const latest = x.openingSales && !x.laborPlan ? (trend ?? 0) : profit(x)
  const surplus = Math.min(latest, trend ?? latest)
  if (!(surplus > 0)) return 0
  return Math.min(slots, Math.floor(surplus / x.wage))
}

export function vacancyRate(filled: number, open: number) {
  return filled + open ? open / (filled + open) : 0
}

// Reconcile the occupation ledger only at a close, never in the daily loop.
export function closeOccupations(b: Base, vacanciesOnly = false) {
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
  const previous = vacanciesOnly ? undefined : o.employed.slice()
  if (previous) {
    clearRow(o.employed)
    clearRow(o.wages)
    clearRow(o.mismatch)
    o.education = generalEducation(b)
  }
  clearRow(o.vacancies)
  o.staffingGap = o.positions = 0
  let filled = 0, vacant = 0
  for (const { name, shop: x, gear } of operatingSites(b)) {
    if (x.state === '閉鎖') continue
    const n = x.workers ?? 0
    const positions = x.openings ?? 0
    const gap = Math.max(0, positions - n)
    o.positions += positions
    o.staffingGap += gap
    filled += n
    const open = gap ? fundedVacancies(name, x, gap) : 0
    vacant += open
    if ((!n || vacanciesOnly) && !open) continue
    const role = mainRole(name)
    const level = x.manualShift
      ? 1
      : (gear?.levels.automation ?? l.automation ?? 1)
    if (n && !vacanciesOnly)
      distribute(
        level,
        name,
        n,
        role,
        x.specialists ?? 0,
        o.employed,
        o.wages,
        x.wage,
      )
    if (open)
      distribute(
        level,
        name,
        open,
        role,
        Math.ceil(specialistShare(name, b) * open),
        o.vacancies,
      )
    if (!vacanciesOnly && x.trainedLimit != null)
      o.mismatch[role] += Math.max(0, n - x.trainedLimit)
  }
  l.vacancyRate = vacancyRate(filled, vacant)
  if (!previous) return
  // Existing public pay covers staff seconded from administrative and site
  // contracts. It has already gone to households. Do not post it again.
  // Private contracts still compete for the same qualified people.
  // Estimate secondments by the public share of the wage bill of each
  // occupation, bounded by what the public allocation could actually pay.
  function posts(role: number, budget: number) {
    if (!(budget > 0)) return 0
    const share = budget / (budget + o.wages[role])
    return Math.floor(
      Math.min(
        o.employed[role] * share,
        budget / Math.max(0.000001, l!.reference),
      ),
    )
  }
  const military = posts(manual, o.publicPay * o.defenseShare)
  const administration = posts(clerk, o.publicPay * (1 - o.defenseShare))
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
  o.employed[self] = l.growers ?? 0
  o.inKind = b.plant ? (b.plant.homeFood ?? 0) * b.plant.price[3] : 0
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
