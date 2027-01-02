import { clearRow, numericRow } from './numericRows'
import { operatingSites } from './workplaces'
import { specialistShare } from './employment'
import type { Base, World } from './types'

import {
  occupations, self, farm, manual, skilled, clerk,
  professional, scientist, manager, civil, forces, rolesFor, type Roles,
} from './occupationCatalog'
export { occupations, schooling, desk } from './occupationCatalog'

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
    wages: numericRow(occupations.length),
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
export function mainRole(name: string) {
  return rolesFor(name).primary
}
// Technicians complement the existing engineer and automation constraints.
export function operatorShare(name: string, level: number) {
  return operators(rolesFor(name), level)
}
export function operators(job: Roles, level: number) {
  if (!job.crew) return 0
  return Math.min(0.45, job.crew + 0.035 * Math.max(0, level - 1))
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
  vacancies?: number[],
  open = 0,
) {
  if (count) {
    counts[role] += count
    if (wages) wages[role] += wage * count
  }
  if (open && vacancies) vacancies[role] += open
}

// Workers and unfilled positions share one occupational structure. Round
// each group separately: a vacant post must never earn a fraction of pay.
function distribute(
  level: number,
  job: Roles,
  count: number,
  experts: number,
  counts: number[],
  wages?: number[],
  wage = 0,
  vacancies?: number[],
  open = 0,
  needed = 0,
) {
  const first = job.primary
  if (first === professional || first === scientist)
    return addPosts(counts, wages, wage, first, count, vacancies, open)
  const trained = Math.min(count, Math.max(0, experts))
  const missing = Math.min(open, Math.max(0, needed))
  if (trained || missing)
    addPosts(counts, wages, wage, job.specialist, trained, vacancies, missing)
  let left = count - trained
  let unfilled = open - missing
  const ratio = operators(job, level)
  if (ratio) {
    const crew = Math.min(left, Math.floor(ratio * count))
    const positions = Math.min(unfilled, Math.floor(ratio * open))
    addPosts(counts, wages, wage, skilled, crew, vacancies, positions)
    left -= crew
    unfilled -= positions
  }
  const managers = Math.floor(left / 40)
  const supervising = Math.floor(unfilled / 40)
  addPosts(counts, wages, wage, manager, managers, vacancies, supervising)
  left -= managers
  unfilled -= supervising
  if (first === manual || first === farm) {
    const clerks = Math.floor(left / 30)
    const clerical = Math.floor(unfilled / 30)
    addPosts(counts, wages, wage, clerk, clerks, vacancies, clerical)
    left -= clerks
    unfilled -= clerical
  }
  addPosts(counts, wages, wage, first, left, vacancies, unfilled)
}

export function workplace(b: Base, name: string) {
  const out = vector()
  const shop = b.businesses?.[name]
  if (!shop?.workers) return out
  distribute(
    shop.manualShift
      ? 1
      : (b.equipment?.[name]?.levels.automation ?? b.labor?.automation ?? 1),
    rolesFor(name),
    shop.workers,
    shop.specialists ?? 0,
    out,
  )
  return out
}

// Synchronous scratch. The published employment ledger remains with its
// base, and no previous headcount is needed after reconciling jobseekers.
const previous = vector()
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
  for (let i = 0; i < occupations.length; i++) {
    previous[i] = o.employed[i]
    o.employed[i] = 0
  }
  clearRow(o.vacancies)
  clearRow(o.wages)
  clearRow(o.mismatch)
  o.education = generalEducation(b)
  const sites = operatingSites(b)
  for (let i = 0; i < sites.length; i++) {
    const { name, shop: x, gear, roles: job } = sites[i]
    if (x.state === '閉鎖') continue
    const n = x.workers ?? 0
    const open = Math.max(0, (x.openings ?? 0) - n)
    if (!n && !open) continue
    const level = x.manualShift
      ? 1
      : (gear?.levels.automation ?? l.automation ?? 1)
    distribute(
      level, job, n, x.specialists ?? 0, o.employed, o.wages, x.wage,
      o.vacancies, open, open ? Math.ceil(specialistShare(name, b) * open) : 0,
    )
    if (x.trainedLimit != null)
      o.mismatch[job.primary] += Math.max(0, n - x.trainedLimit)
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
    out[id] = o.employed.slice()
    for (const key of [b.bodyId, b.ownerId]) {
      const row = (out[key] ??= vector())
      for (let i = 0; i < row.length; i++) row[i] += o.employed[i]
    }
  }
  return out
}
