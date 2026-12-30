import { trainingThresholds } from '../data/technology'
import { appendSpecialists } from './migrationSkills'
import type { Base, Business, World } from './types'

const reasons = [
  '資格者または研究予算が不足',
  '電力・設備の復旧待ち',
  '電力・電子部品・設備に制約',
  '人材を募集中',
  '研究予算から運営費を支給',
]
const states = ['休止', '減産', '稼働'] as const
export const campusWords = 54

type Rows = number[] | Float64Array

function department(rows: Rows, at: number, x: Business) {
  rows[at] = x.workers ?? NaN
  rows[at + 1] = x.trainedLimit ?? Infinity
  rows[at + 2] = x.jobs ?? Infinity
  rows[at + 3] = +!!x.jobs
  rows[at + 4] = x.payroll ?? 0
  rows[at + 5] = x.hours ?? 40
}
function postDepartment(data: Float64Array, i: number, x: Business) {
  x.newHire = undefined
  x.revenue = x.cost = data[i + 7]
  x.profit = x.losses = x.reserves = 0
  x.rate = data[i + 8]
  x.state = states[data[i + 9]]
  x.reason = reasons[data[i + 10]]
}

// The live ledger and the monthly production buffer use the same campus
// layout. Only the live ledger needs a copy of the current TS warehouse.
export function writeCampus(
  rows: Rows, at: number, w: World, b: Base,
  shops: Business[], first: number, jobs: number,
) {
  const p = b.plant!, a = b.academy!, l = b.labor
  rows[at] = a.force
  rows[at + 1] = a.skilled
  rows[at + 2] = a.engineers
  rows[at + 3] = a.scientists
  rows[at + 4] = a.allowance
  rows[at + 5] = a.training
  rows[at + 6] = a.scienceSeats ?? 0
  rows[at + 7] = a.engineeringSeats ?? 0
  rows[at + 8] = a.professionalStudy ?? 0
  rows[at + 9] = a.apprenticeship ?? 0
  rows[at + 11] = w.factions[b.ownerId].knowledge?.count.automation ?? 1
  rows[at + 12] = l?.employed ?? 0
  rows[at + 13] = l?.paidWorkers ?? l?.employed ?? 0
  rows[at + 14] = l?.payroll ?? 0
  rows[at + 15] = l?.unemployment ?? 0
  rows[at + 16] = l?.vacancyRate ?? 0
  rows[at + 17] = l?.force ?? 0
  rows[at + 19] = p.price[2]
  if (Array.isArray(rows)) {
    rows[at + 10] = b.damage
    rows[at + 18] = p.stock[2]
    rows[at + 20] = p.used[2]
    rows[at + 21] = p.inputs[2]
    rows[at + 22] = p.stock[24]
    rows[at + 23] = p.price[24]
    rows[at + 24] = p.used[24]
    rows[at + 25] = p.inputs[24]
  }
  department(rows, at + 26, b.businesses!.研究所)
  department(rows, at + 37, b.businesses!.大学)
  rows[at + 53] = jobs
  for (let k = 0; k < jobs; k++)
    rows[at + campusWords + k] = shops[first + k].specialists!
}

export function postCampus(
  data: Float64Array, i: number, b: Base, shops: Business[], first: number,
) {
  const p = b.plant!, a = b.academy!
  a.researchers = data[i + 32]
  a.faculty = data[i + 43]
  p.stock[2] = b.stock.energy = data[i + 18]
  p.used[2] = data[i + 20]
  p.inputs[2] = data[i + 21]
  p.stock[24] = data[i + 22]
  p.used[24] = data[i + 24]
  p.inputs[24] = data[i + 25]
  a.spent = data[i + 48]
  a.uptime = data[i + 49]
  a.power = data[i + 50]
  postDepartment(data, i + 26, b.businesses!.研究所)
  postDepartment(data, i + 37, b.businesses!.大学)
  if (data[i + 52]) {
    a.professionalStudy = data[i + 8]
    a.apprenticeship = data[i + 9]
  }
  a.training = data[i + 5]
  a.scienceSeats = data[i + 6]
  a.engineeringSeats = data[i + 7]
  a.scientists = data[i + 3]
  a.engineers = data[i + 2]
  a.skilled = data[i + 1]
  a.education = data[i + 51]
  const count = data[i + 53]
  for (let n = 0; n < count; n++)
    shops[first + n].specialists = data[i + campusWords + n]
}

// One row for each funded campus, followed by its current nonacademic
// specialists in workplace order. Skip dormant campuses without adding fields.
export function academyClose(w: World, sites: Base[]) {
  const rows: number[] = []
  const positions = new Map<
    Base,
    { energy: number; used: number; inputs: number }
  >()
  const shops: Business[] = []
  for (const b of sites) {
    if (!b.academy?.active || !b.plant) continue
    if (!rows.length)
      rows.push(trainingThresholds.length, ...trainingThresholds)
    const at = rows.length, energy = at + 18
    positions.set(b, { energy, used: energy + 2, inputs: energy + 3 })
    const first = shops.length
    appendSpecialists(shops, b)
    rows.length += campusWords
    rows.fill(0, at)
    writeCampus(rows, at, w, b, shops, first, shops.length - first)
  }
  return {
    rows,
    positions,
    post(data: Float64Array) {
      let job = 0
      for (const [b, pos] of positions) {
        const at = pos.energy - 18
        postCampus(data, at, b, shops, job)
        job += data[at + 53]
      }
    },
  }
}
