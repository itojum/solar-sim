import type { PopulationRow } from './populationColumns'
import * as jobFields from './workplaceColumns'
import { clearRow } from './numericRows'
import { operatingSites, workplaceRange } from './workplaces'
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
  employed: PopulationRow
  vacancies: PopulationRow
  seeking: PopulationRow
  wages: PopulationRow
  education: PopulationRow
  mismatch: PopulationRow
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
  return operators(name, mainRole(name), level)
}
function operators(name: string, role: number, level: number) {
  return operatorRequirement(operatorEntry(name, role), level)
}
export function operatorEntry(name: string, role = mainRole(name)) {
  if (role !== manual && role !== farm) return 0
  return name === '農場' ? 0.02 : name === '造船所' ? 0.18 : 0.07
}
export function operatorRequirement(entry: number, level: number) {
  if (!entry) return 0
  return Math.min(0.45, entry + 0.035 * Math.max(0, level - 1))
}
export function generalEducation(b: Base, result: PopulationRow = []) {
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
  result[0] = general - primary - secondary
  result[1] = primary
  result[2] = secondary
  result[3] = a?.skilled ?? 0
  result[4] = a?.engineers ?? 0
  result[5] = a?.scientists ?? 0
  return result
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
  counts: PopulationRow,
  wages: PopulationRow | undefined,
  wage: number,
  role: number,
  count: number,
) {
  if (!count) return
  counts[role] += count
  if (wages) wages[role] += wage * count
}

function distribute(
  crewShare: number,
  name: string,
  count: number,
  first: number,
  experts: number,
  counts: PopulationRow,
  wages?: PopulationRow,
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
  const crew = Math.min(left, Math.floor(crewShare * count))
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
  if (!shop) return out
  const row = jobFields.workplaceRow(shop)
  const staff = row ? row.columns.workers[row.id] : shop.workers
  if (!staff) return out
  const role = mainRole(name)
  const entry = operatorEntry(name, role)
  const level = !entry || shop.manualShift
    ? 1
    : (jobFields.automation(b.equipment?.[name]?.levels) ?? b.labor?.automation ?? 1)
  distribute(
    operatorRequirement(entry, level),
    name,
    staff,
    role,
    row ? row.columns.specialists[row.id] : (shop.specialists ?? 0),
    out,
  )
  return out
}

// Synchronous scratch space, overwritten in full before every close.
const priorJobs = new Float64Array(occupations.length)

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
  const previous =
    o.employed.length === priorJobs.length ? priorJobs : o.employed.slice()
  if (previous === priorJobs) priorJobs.set(o.employed)
  clearRow(o.employed)
  clearRow(o.vacancies)
  clearRow(o.wages)
  clearRow(o.mismatch)
  if (o.education instanceof Float64Array && o.education.length === schooling.length)
    generalEducation(b, o.education)
  else o.education = generalEducation(b)
  const sites = operatingSites(b)
  const range = workplaceRange(sites)
  for (let i = 0; i < sites.length; i++) {
    const { name, shop: x, gear } = sites[i]
    const columns = range ? range.columns : sites[i].employment?.columns
    let n, openings, trained, wage, experts
    if (columns) {
      const id = range ? range.ids[i] : sites[i].employment!.id
      if (columns.state[id] === jobFields.closedState) continue
      n = columns.workers[id]
      openings = columns.openings[id]
      trained = columns.trainedLimit[id]
      wage = columns.wage[id]
      experts = columns.specialists[id]
    } else {
      if (x.state === '閉鎖') continue
      n = x.workers ?? 0
      openings = x.openings ?? 0
      trained = x.trainedLimit ?? Infinity
      wage = x.wage
      experts = x.specialists ?? 0
    }
    const open = Math.max(0, openings - n)
    if (!n && !open) continue
    const role = mainRole(name)
    // Only operators need the machine level. Use one ratio for both
    // staffed posts and vacancies, rounding each headcount separately.
    const entry = operatorEntry(name, role)
    const level = !entry || x.manualShift
      ? 1
      : (jobFields.automation(gear?.levels) ?? l.automation ?? 1)
    const crewShare = operatorRequirement(entry, level)
    if (n)
      distribute(
        crewShare,
        name,
        n,
        role,
        experts,
        o.employed,
        o.wages,
        wage,
      )
    if (open)
      distribute(
        crewShare,
        name,
        open,
        role,
        Math.ceil(specialistShare(name, b, n) * open),
        o.vacancies,
      )
    if (n > trained) o.mismatch[role] += n - trained
  }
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
    out[id] = Array.from(o.employed)
    for (const key of [b.bodyId, b.ownerId]) {
      const row = (out[key] ??= vector())
      for (let i = 0; i < row.length; i++) row[i] += o.employed[i]
    }
  }
  return out
}
