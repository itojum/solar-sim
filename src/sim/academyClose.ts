import * as jobFields from './workplaceColumns'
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
const width = 54

function department(rows: number[], x: Business) {
  rows.push(
    jobFields.workers(x) ?? NaN,
    jobFields.trainedLimit(x) ?? Infinity,
    jobFields.jobs(x) ?? Infinity,
    +!!jobFields.jobs(x),
    jobFields.payroll(x) ?? 0,
    jobFields.hours(x) ?? 40,
    0,
    0,
    0,
    0,
    0,
  )
}
function postDepartment(data: Float64Array, i: number, x: Business) {
  x.newHire = undefined
  x.revenue = x.cost = data[i + 7]
  x.profit = x.losses = x.reserves = 0
  x.rate = data[i + 8]
  jobFields.setState(x, states[data[i + 9]])
  x.reason = reasons[data[i + 10]]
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
    const p = b.plant,
      a = b.academy,
      l = b.labor
    if (!a?.active || !p) continue
    if (!rows.length)
      rows.push(trainingThresholds.length, ...trainingThresholds)
    const energy = rows.length + 18
    positions.set(b, { energy, used: energy + 2, inputs: energy + 3 })
    rows.push(
      a.force,
      a.skilled,
      a.engineers,
      a.scientists,
      a.allowance,
      a.training,
      a.scienceSeats ?? 0,
      a.engineeringSeats ?? 0,
      a.professionalStudy ?? 0,
      a.apprenticeship ?? 0,
      b.damage,
      w.factions[b.ownerId].knowledge?.count.automation ?? 1,
      l?.employed ?? 0,
      l?.paidWorkers ?? l?.employed ?? 0,
      l?.payroll ?? 0,
      l?.unemployment ?? 0,
      l?.vacancyRate ?? 0,
      l?.force ?? 0,
      p.stock[2],
      p.price[2],
      p.used[2],
      p.inputs[2],
      p.stock[24],
      p.price[24],
      p.used[24],
      p.inputs[24],
    )
    department(rows, b.businesses!.研究所)
    department(rows, b.businesses!.大学)
    const first = shops.length
    appendSpecialists(shops, b)
    rows.push(0, 0, 0, 0, 0, shops.length - first)
    for (let i = first; i < shops.length; i++) rows.push(jobFields.specialists(shops[i])!)
  }
  return {
    rows,
    positions,
    post(data: Float64Array) {
      let i = 1 + trainingThresholds.length
      let job = 0
      for (const b of positions.keys()) {
        const p = b.plant!,
          a = b.academy!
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
        i += width
        for (let n = 0; n < count; n++) jobFields.setPay(shops[job++], 'specialists', data[i++])
      }
    },
  }
}
