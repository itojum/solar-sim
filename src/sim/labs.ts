import { shipNumber } from './shipColumns'
import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { academyFields } from './shapes'
import { workplaces } from './workplaces'
import { boardPension, landPension } from './pension'
import { trainingThresholds } from '../data/technology'
import { participation } from './demography'
import { YEAR } from './core'
import { initKnowledge } from './technology'
import type { Base, World, Ship } from './types'

// Exclusive highest qualification. A skilled worker can also take a general job.
// Researchers and university teachers compete for the same scientist pool.
export type Academy = {
  archive?: Record<string, number>
  force: number
  skilled: number
  engineers: number
  scientists: number
  researchers: number
  faculty: number
  seats: number
  education: number
  power: number
  allowance: number
  spent: number
  uptime: number
  training: number
  apprenticeship?: number
  professionalStudy?: number
  retraining?: number
  scienceSeats?: number
  engineeringSeats?: number
  active?: boolean
}

export const academic = (name: string) => name === '研究所' || name === '大学'
export const workforce = (b: Base) =>
  b.unmanned || b.status === 'abandoned'
    ? 0
    : Math.floor(b.population * participation(b))
const education = (a: Academy) =>
  Math.min(
    1,
    (a.skilled + 3 * a.engineers + 6 * a.scientists) / Math.max(1, a.force),
  )

export function initializeAcademy(b: Base) {
  const force = workforce(b)
  if (!force || b.academy) return
  const earth = b.kind === 'city'
  const scientists = Math.floor(force * (earth ? 0.017 : 0.026))
  const seats = Math.floor(force * (earth ? 0.014 : 0.009))
  const faculty = Math.round(seats * 0.35)
  // Opening assignment is a planning estimate. No income or sales are posted
  // until recruit() clears the first period against the whole labour market.
  const a: Academy = {
    force,
    skilled: Math.floor(force * (earth ? 0.24 : 0.29)),
    engineers: Math.floor(force * (earth ? 0.06 : 0.15)),
    scientists,
    seats,
    faculty,
    researchers: seats - faculty,
    power: seats - faculty,
    education: 0,
    allowance: 0,
    spent: 0,
    uptime: b.stock.energy ? 1 : 0,
    training: 0,
    ...academyFields,
  }
  a.education = education(a)
  a.power *= a.uptime
  b.academy = a
}

// Current headcounts can fall between hiring rounds. Reconcile the reported
// assignments without changing the hours or pay already earned this period.
// Academic staff use the separate scientist pool.
function reconcileSpecialists(b: Base, engineers: number) {
  const firms = b.businesses
  if (!firms) return
  let assigned = 0
  const sites = workplaces(firms)
  for (const { name, shop, employment: row } of sites) {
    if (academic(name)) continue
    assigned += row ? row.columns.specialists[row.id] : (shop.specialists ?? 0)
  }
  if (assigned <= engineers) return
  for (const { name, shop, employment: row } of sites) {
    const staff = row ? row.columns.specialists[row.id] : shop.specialists
    if (!staff || academic(name)) continue
    const count = Math.round((staff * engineers) / assigned)
    assigned -= staff
    engineers -= count
    if (row) row.columns.specialists[row.id] = count
    else shop.specialists = count
  }
}

export function resizeAcademy(b: Base, force: number) {
  const a = b.academy
  if (!a || force === a.force) return
  if (force < a.force) {
    const ratio = force / a.force
    // Round rather than floor each cohort: losing one resident of a small
    // settlement must not wipe one member from every profession.
    a.scientists = Math.round(ratio * a.scientists)
    a.engineers = Math.min(
      force - a.scientists,
      Math.round(ratio * a.engineers),
    )
    a.skilled = Math.min(
      force - a.scientists - a.engineers,
      Math.round(ratio * a.skilled),
    )
    a.faculty = Math.min(a.scientists, Math.round(ratio * a.faculty))
    a.researchers = Math.min(
      a.scientists - a.faculty,
      Math.round(ratio * a.researchers),
    )
    a.power = Math.min(a.power, a.researchers)
    a.seats = Math.min(a.seats, Math.floor(force * 0.04))
    reconcileSpecialists(b, a.engineers)
  }
  a.force = force
  a.education = education(a)
}

// The voted ceiling is for the upcoming period. Reserve it before employers
// compete for staff. Splitting by local workforce keeps the national total fixed.
export function fundAcademies(w: World) {
  const totals: Record<string, number> = {}
  for (const id in w.bases) {
    const b = w.bases[id]
    const force = workforce(b)
    if (!force) {
      b.academy = undefined
      continue
    }
    initializeAcademy(b)
    resizeAcademy(b, force)
    totals[b.ownerId] = (totals[b.ownerId] ?? 0) + force
  }
  for (const id in w.bases) {
    const b = w.bases[id],
      a = b.academy
    if (!a) continue
    const f = w.factions[b.ownerId]
    const cap = f.budget?.researchLimit ?? f.budget?.research
    a.allowance =
      cap == null
        ? 0.005 * a.force
        : ((cap * 30) / YEAR) * (a.force / totals[b.ownerId])
    a.spent = 0
    const target = Math.min(
      a.force * 0.035,
      a.allowance / Math.max(0.01, (b.labor?.reference ?? 0.15) * 2),
    )
    // Existing institutions only expand as fast as trained staff and facilities permit.
    if (target > a.seats)
      a.seats += Math.min(
        Math.floor(target) - a.seats,
        Math.ceil(a.seats * 0.03) + 1,
      )
    a.active = !!a.seats || !!b.businesses?.研究所
  }
}

// Reassign a share of the existing research envelope to teaching when
// qualified scientists cannot fill funded seats. No new staff or credit.
export function facultyShare(a: Academy) {
  return 0.35 + 0.25 * Math.max(0, 1 - a.scientists / Math.max(1, a.seats))
}
export function academicVacancies(a: Academy, name: string, wage: number) {
  const seats = Math.min(a.seats, a.scientists)
  const share = facultyShare(a)
  const faculty = Math.round(seats * share)
  const lab = name === '研究所'
  return Math.min(
    lab ? seats - faculty : faculty,
    Math.floor(
      (a.allowance * (lab ? 1 - share : share) * 0.87) / Math.max(0.0001, wage),
    ),
  )
}

// Each training place upgrades one worker. Graduations are capped at each
// source pool and vacancies cycle out through retirement, not unemployment.
function train(a: Academy, trainingBonus: number) {
  const teachers = a.faculty * a.uptime
  const retirement = 1 / (40 * 12)
  const capacity = a.training + teachers * 0.2 * trainingBonus
  const seats = Math.floor(capacity)
  a.training = capacity - seats
  // Accumulate fractional places for small campuses. A single teacher can
  // eventually graduate a researcher even without a large monthly class.
  const scienceQuota = (a.scienceSeats ?? 0) + seats * 0.08
  const engineeringQuota = (a.engineeringSeats ?? 0) + seats * 0.27
  const general = a.force - a.skilled - a.engineers - a.scientists
  const science = Math.min(
    a.engineers,
    Math.max(0, Math.ceil(0.04 * a.force) - a.scientists),
    Math.floor(scienceQuota),
    seats,
  )
  const engineering = Math.min(
    a.skilled,
    Math.max(0, Math.ceil(0.2 * a.force) - a.engineers),
    Math.floor(engineeringQuota),
    seats - science,
  )
  a.scienceSeats = Math.min(1, scienceQuota - science)
  a.engineeringSeats = Math.min(1, engineeringQuota - engineering)
  const skills = Math.min(
    general,
    Math.max(0, Math.ceil(0.4 * a.force) - a.skilled),
    seats - science - engineering,
  )
  // Retirements cannot remove staff already assigned this period.
  a.scientists +=
    science -
    Math.min(
      Math.max(0, a.scientists - a.faculty - a.researchers),
      Math.floor(a.scientists * retirement),
    )
  a.engineers += engineering - science - Math.floor(a.engineers * retirement)
  a.skilled += skills - engineering - Math.floor(a.skilled * retirement)
  a.education = education(a)
}

// Learning on the job is part of paid work. It can replace retiring
// operators even when research appropriations no longer fund large campuses.
// Only working mentors teach. Advanced credentials still need a professional
// supervisor and a skilled candidate. Neither pathway creates scientists.
export function apprenticeships(b: Base) {
  const a = b.academy,
    l = b.labor
  if (!a || !l || !b.stock.energy || !l.employed || !l.payroll) return
  const active =
    Math.min(l.employed, l.paidWorkers ?? l.employed) * (1 - b.damage)
  const gaps = Math.min(l.unemployment, l.vacancyRate ?? 0)
  const intensity = ((1 + 4 * gaps) * active) / Math.max(1, l.force)
  const mentors = Math.min(a.engineers, active)
  const technicians = Math.min(a.skilled + mentors, active)
  // Replacement plus vacancies, at most one apprentice per 5 mentors
  // completing a two-year course and one per 6 senior staff over 3 years.
  const credentials =
    (a.professionalStudy ?? 0) +
    Math.min(mentors / 216, intensity * mentors * 0.0028)
  const trainees =
    (a.apprenticeship ?? 0) +
    Math.min(technicians / 120, intensity * technicians * 0.0031)
  a.professionalStudy = credentials % 1
  a.apprenticeship = trainees % 1
  const advanced = Math.min(
    a.skilled,
    Math.floor(credentials),
    Math.max(0, Math.ceil(a.force * 0.16) - a.engineers),
  )
  const entry = Math.min(
    a.force - a.skilled - a.engineers - a.scientists,
    Math.floor(trainees),
    Math.max(0, Math.ceil(a.force * 0.32) - a.skilled),
  )
  a.engineers += advanced
  a.skilled += entry - advanced
}

export function settleAcademy(b: Base, automationStudies = 1) {
  const p = b.plant,
    a = b.academy
  if (!a?.active || !p) return
  const lab = b.businesses!.研究所,
    school = b.businesses!.大学
  const labRow = jobFields.workplaceRow(lab)
  const schoolRow = jobFields.workplaceRow(school)
  const labWorkers = jobFields.workers(lab, labRow),
    schoolWorkers = jobFields.workers(school, schoolRow)
  const labJobs = jobFields.jobs(lab, labRow),
    schoolJobs = jobFields.jobs(school, schoolRow)
  const labPay = labRow ? labRow.columns.payroll[labRow.id] : (lab.payroll ?? 0)
  const schoolPay = schoolRow ? schoolRow.columns.payroll[schoolRow.id] : (school.payroll ?? 0)
  a.researchers = Math.min(
    labWorkers ?? 0,
    labRow ? labRow.columns.trainedLimit[labRow.id] : (lab.trainedLimit ?? Infinity),
    labJobs ?? Infinity,
  )
  a.faculty = Math.min(
    schoolWorkers ?? 0,
    schoolRow ? schoolRow.columns.trainedLimit[schoolRow.id] : (school.trainedLimit ?? Infinity),
    schoolJobs ?? Infinity,
  )
  const staff = a.researchers + a.faculty
  const wages = labPay + schoolPay
  const energy = staff * 0.018
  const components = staff * 0.00012
  const cost = energy * p.price[2] + components * p.price[24]
  // A theoretical programme can run with little lab equipment; loss of
  // electricity shuts both research and training down entirely.
  const supply = staff ? Math.min(1, p.stock[24] / components) : 0
  const use = staff
    ? Math.max(
        0,
        Math.min(
          1 - b.damage,
          p.stock[2] / energy,
          (a.allowance - wages) / Math.max(1e-12, cost),
        ),
      )
    : 0
  const kwh = energy * use
  const parts = components * supply * use
  p.stock[2] = b.stock.energy = Math.max(0, p.stock[2] - kwh)
  p.used[2] += kwh
  p.inputs[2] += kwh
  p.stock[24] = Math.max(0, p.stock[24] - parts)
  p.used[24] += parts
  p.inputs[24] += parts
  a.spent = wages + kwh * p.price[2] + parts * p.price[24]
  a.uptime = use * (0.45 + 0.55 * supply)
  a.power = a.researchers * a.uptime * ((jobFields.hours(lab, labRow) ?? 40) / 40)
  for (let i = 0; i < 2; i++) {
    const x = i === 0 ? lab : school
    const workers = i === 0 ? labWorkers : schoolWorkers
    const jobs = i === 0 ? labJobs : schoolJobs
    x.newHire = undefined
    const totalCost =
      (i === 0 ? labPay : schoolPay) +
      (staff
        ? ((a.spent - wages) * (x === lab ? a.researchers : a.faculty)) / staff
        : 0)
    branchFacts.setCost(x, totalCost)
    branchFacts.setRevenue(x, totalCost)
    x.reserves = 0
    branchFacts.setLosses(x, 0)
    branchFacts.setProfit(x, 0)
    x.rate = jobs ? Math.min(1, workers! / jobs) * a.uptime : 0
    jobFields.setState(x, !x.rate ? '休止' : x.rate < 0.99 ? '減産' : '稼働', i === 0 ? labRow : schoolRow)
    x.reason = !jobs
      ? '資格者または研究予算が不足'
      : !use
        ? '電力・設備の復旧待ち'
        : a.uptime < 0.99
          ? '電力・電子部品・設備に制約'
          : workers! < jobs
            ? '人材を募集中'
            : '研究予算から運営費を支給'
  }
  // The social nodes in the automation path add places, professional
  // certifications and retraining capacity as each is discovered.
  let bonus = 0
  for (const threshold of trainingThresholds)
    if (automationStudies >= threshold) bonus++
  apprenticeships(b)
  const before = a.engineers
  train(a, 1 + bonus * 0.12)
  if (a.engineers < before) reconcileSpecialists(b, a.engineers)
}

// Move each cohort immediately before removing passengers from the census.
// Tourists take their qualifications on board too, but do not teach at a stop.
export function boardSkills(
  b: Base,
  s: Pick<Ship, 'kind' | 'passengers' | 'credentials' | 'pensionYears'>,
  passengers = shipNumber(s, 'passengers'),
) {
  boardPension(b, s, passengers)
  if (!passengers || !b.academy) return
  const a = b.academy
  resizeAcademy(b, workforce(b))
  const remaining = Math.max(
    0,
    Math.floor((b.population - passengers) * participation(b)),
  )
  const n = Math.max(0, a.force - remaining)
  if (!n) return
  const crew = s.kind === 'colony'
  const take = (pool: number, quota: number) =>
    Math.min(pool, Math.round(n * Math.max(pool / a.force, crew ? quota : 0)))
  const scientists = Math.min(n, take(a.scientists, 0.026))
  const engineers = Math.min(n - scientists, take(a.engineers, 0.15))
  const skilled = Math.min(n - scientists - engineers, take(a.skilled, 0.29))
  s.credentials = { skilled, engineers, scientists, source: b.ownerId }
  a.skilled -= skilled
  a.engineers -= engineers
  if (engineers) reconcileSpecialists(b, a.engineers)
  a.scientists -= scientists
  a.force = remaining
  a.faculty = Math.min(a.scientists, a.faculty)
  a.researchers = Math.min(a.researchers, a.scientists - a.faculty)
  a.power = Math.min(a.power, a.researchers)
  a.education = education(a)
}

// A failed landing leaves no skills or knowledge behind. A newly founded
// outpost replaces the generic initial mix with the actual passenger manifest.
export function landSkills(
  w: World,
  b: Base,
  s: Pick<
    Ship,
    'originId' | 'travel' | 'credentials' | 'pensionYears' | 'passengers'
  >,
  founded = false,
  passengers = shipNumber(s, 'passengers'),
) {
  landPension(b, s, passengers)
  const manifest = s.credentials
  if (!manifest) return
  const fresh = founded || !b.academy
  initializeAcademy(b)
  const a = b.academy
  if (!a) return
  if (fresh) {
    a.skilled = a.engineers = a.scientists = 0
    a.researchers = a.faculty = a.power = 0
  }
  resizeAcademy(b, workforce(b))
  let room = Math.max(0, a.force - a.scientists - a.engineers - a.skilled)
  for (const key of ['scientists', 'engineers', 'skilled'] as const) {
    const joined = Math.min(room, manifest[key])
    a[key] += joined
    room -= joined
  }
  a.education = education(a)
  if (
    manifest.source !== b.ownerId &&
    (manifest.engineers || manifest.scientists) &&
    s.originId !== b.id &&
    s.travel !== 'return'
  ) {
    const knowledge = initKnowledge(w.factions[b.ownerId])
    ;(knowledge.immigrants ??= {})[manifest.source] = w.day + 720
  }
  delete s.credentials
}
