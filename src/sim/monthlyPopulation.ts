import { environments } from '../data/environments'
import { efficiencyGrade } from '../data/efficiency'
import { engine } from '../wasm/engine'
import { writePopulation, type Demography } from './demography'
import { gravityPenalty } from './frontier'
import { healthTech } from './healthTech'
import { insuredShare } from './insurance'
import { localTech } from './localTech'
import { postCareer } from './pension'
import { prepareCare, serviceAccess } from './services'
import type { Base, Business, Faction } from './types'

type Monthly = NonNullable<typeof engine>['production']
export type PopulationPlan = {
  data: Float64Array
  sites: Base[]
  monthly: Monthly
  run: number
}

// Site in monthlyPopulation.zig. Appointments are followed by an immutable
// census, the life table and the post-ageing shares and pension years.
export const careWidth = 19
export const person = 16 + 3 * careWidth
const years = person + 79, table = years + 21, aged = table + 30
const width = aged + 49
export function populationWords(sites: number) {
  return width * sites
}

export function preparePopulation(
  sites: Base[], owner: Faction, monthly: Monthly, expansion: (shop: Business) => number,
) {
  let data: Float64Array | undefined
  for (let i = 0; i < sites.length; i++) {
    const b = sites[i], d = b.demography
    // A first census must still be created at its usual point, not while
    // preparing a possible forecast for a new or abandoned settlement.
    if (!b.population || b.unmanned || b.status === 'abandoned' ||
        !b.serviceMarket || !b.labor || !b.plant || !b.businesses ||
        d?.ages?.length !== 21) continue
    const row = (data ??= monthly.allocate(populationWords(sites.length)).fill(0))
    const at = i * width
    row[at] = 1
    row[at + 1] = b.serviceDemand ?? 0
    row[at + 2] = insuredShare(b)
    if (b.kind === 'colony') {
      row[at + 3] = 0.008 + Math.max(0, 55 - (b.stability ?? 32)) * 0.00036
      row[at + 4] = gravityPenalty(b)
    }
    row[at + 5] = b.labor.employed
    row[at + 6] = d.seniorParticipation ?? 0
    if (d.workYears?.length === 21) {
      row[at + 7] = 1
      row.set(d.workYears, at + years)
    }
    row[at + 8] = d.mature
    row[at + 9] = d.young
    row[at + 10] = d.births
    row[at + 11] = d.deaths
    row[at + 12] = d.war
    row[at + 13] = d.crisis
    row[at + 14] = d.incoming
    row[at + 15] = d.outgoing
    row[at + aged + 47] = +!!d.trend.length
    prepareCare(b, row, at + 16, expansion)
    writePopulation(row, at + person, b, owner, 0, 0, 0, b.kind === 'city' ? 0.008 : 0)
  }
  if (data) return { data, sites, monthly, run: monthly.runs + 1 }
}

// A report belongs to one invocation and its Wasm views only. A retry,
// a reload, a replacement engine or memory growth invalidates every row.
export function populationSite(plan: PopulationPlan, b: Base, stage: number) {
  const { data, sites, monthly } = plan
  if (engine?.production !== monthly || monthly.runs !== plan.run ||
      data.buffer !== engine.memory.buffer) return
  const i = sites.indexOf(b)
  if (i < 0 || data[i * width] !== stage) return
  data[i * width] = stage + 1
  return i * width
}

// Birth decisions still depend on this month's actual means and housing.
// Mortality instead depends on the fulfilled care, hazards and local mix.
export function lifeTable(
  plan: PopulationPlan, b: Base, f: Faction, d: Demography,
  drugs: number, attrition: number,
) {
  const at = populationSite(plan, b, 3)
  if (at === undefined) return
  const row = plan.data, x = at + person, result = at + table
  row[at] = 0
  const t = localTech(b, f), health = healthTech(b, f)
  if (d.stress !== row[result + 25] || b.population !== row[x + 42] ||
      +(b.kind === 'city') !== row[x + 45] || +(b.kind === 'station') !== row[x + 46] ||
      +(b.kind === 'colony') !== row[x + 47] ||
      efficiencyGrade(t.automation) !== row[x + 50] || t.energy !== row[x + 52] ||
      t.life !== row[x + 53] || serviceAccess(b, '医療') !== row[x + 55] ||
      serviceAccess(b, '介護') !== row[x + 56] || drugs !== row[x + 58] ||
      health.sanitation !== row[x + 59] || health.treatment !== row[x + 60] ||
      health.longevity !== row[x + 61] || health.adaptation !== row[x + 62] ||
      (b.utilization ?? 0.75) !== row[x + 63] ||
      (b.households?.hardship ?? 0) !== row[x + 64] ||
      (b.basicCoverage ?? 1) !== row[x + 65] || b.damage !== row[x + 66] ||
      (environments[b.bodyId]?.radiation ?? 2) !== row[x + 67] ||
      (b.ring?.service ?? 0) !== row[x + 68] || attrition !== row[x + 69] ||
      d.ages?.length !== 21) return
  for (let i = 0; i < 21; i++) if (d.ages[i] !== row[x + i]) return
  const hazards = (d.hazards ??= Array<number>(21))
  for (let i = 0; i < 21; i++) hazards[i] = row[result + i]
  d.standardMortality = row[result + 21]
  d.lifeExpectancy = row[result + 22]
  d.healthyLife = row[result + 23]
  row[at] = 4
  return row[result + 27]
}

// Relocations and crew changes occur after the first population refresh.
// Check all opening cohorts and career years before publishing any change.
export function ageResidents(plan: PopulationPlan, b: Base, d: Demography) {
  const at = populationSite(plan, b, 4)
  if (at === undefined) return false
  const row = plan.data, x = at + person, result = at + aged
  if (!row[at + 7] || b.labor?.employed !== row[at + 5] ||
      (d.seniorParticipation ?? 0) !== row[at + 6] ||
      d.mature !== row[at + 8] || d.young !== row[at + 9] ||
      d.births !== row[at + 10] || d.deaths !== row[at + 11] ||
      d.incoming !== row[at + 14] || d.outgoing !== row[at + 15] ||
      b.population !== row[x + 42] || d.adult !== row[x + 43] ||
      d.elder !== row[x + 44] || +(b.kind === 'station') !== row[x + 46] ||
      d.ages?.length !== 21 || d.workYears?.length !== 21 || d.hazards?.length !== 21) return false
  for (let i = 0; i < 21; i++) {
    if (d.ages[i] !== row[x + i] || d.workYears[i] !== row[at + years + i] ||
        d.hazards[i] !== row[at + table + i]) return false
  }
  postCareer(b, d, row[result + 42])
  for (let i = 0; i < 21; i++) {
    d.ages[i] = row[result + i]
    d.workYears[i] = row[result + 21 + i]
  }
  d.young = row[result + 43]
  d.adult = row[result + 44]
  d.mature = row[result + 45]
  d.elder = row[result + 46]
  return true
}
