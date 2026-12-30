import { ageResidents, lifeTable, type PopulationPlan } from './monthlyPopulation'
import { localMemory, observeLocal, type AutonomyStudy } from './autonomyStudy'
import { environments } from '../data/environments'
import { healthTech } from './healthTech'
import { layOutDemography } from './shapes'
import { efficiencyGrade } from '../data/efficiency'
import { clamp, YEAR } from './core'
import type { Base, Faction } from './types'
import { engine } from '../wasm/engine'
import { careers } from './pension'
import { ageMonth, mortality, baseHazard, initializeAges } from './mortality'
import { serviceAccess } from './services'
import { localTech } from './localTech'
// 0–19, 20–39, 40–64, 65+. Migration moves cohorts, not synthetic residents.
export type Demography = {
  groundMove?: { to: string; people: number; cause: string }
  ages?: number[]
  workYears?: number[]
  pensionOrigins?: Record<string, number>
  pensionClaim?: number
  pensionSupport?: number
  hazards?: number[]
  lifeExpectancy?: number
  healthyLife?: number
  laborPressure?: number
  seniorParticipation?: number
  standardMortality?: number
  young: number
  adult: number
  mature: number
  elder: number
  dailyBirth: number
  dailyDeath: number
  dailyWar: number
  incoming: number
  outgoing: number
  births: number
  deaths: number
  war: number
  crisis: number
  recent: number[][]
  trend: number[]
  stress: number
  transition: number
  // Ten-year averages of prosperity and of the current burden on families.
  prosperity?: number
  strain?: number
  usualMeans?: number
}
export function census(b: Base): Demography {
  return (b.demography ??= layOutDemography({
    young: 0.31,
    adult: 0.29,
    mature: 0.28,
    elder: 0.12,
    dailyBirth: 0,
    dailyDeath: 0,
    dailyWar: 0,
    incoming: 0,
    outgoing: 0,
    births: 0,
    deaths: 0,
    war: 0,
    crisis: 0,
    recent: [],
    trend: [],
    stress: 0,
    transition: 0,
  }))
}
// Additional labour-force share of the resident population. At the opening
// census the historical 48% calibration already covers existing senior work.
// A healthy-life improvement makes later retirement feasible, not compulsory.
function reviewParticipation(b: Base, d: Demography) {
  const l = b.labor
  const shortage = l?.force
    ? clamp(((l.vacancyRate ?? 0) - l.unemployment) / 0.16, 1)
    : 0
  // Change admission and retirement decisions more slowly than monthly bids.
  const pressure = d.laborPressure ?? 0
  d.laborPressure = pressure + (shortage - pressure) * 0.16
  const ages = d.ages!
  const available = ages[13] * 0.44 + ages[14] * 0.25 + ages[15] * 0.08
  const health = clamp(((d.healthyLife ?? 65) - 65) / 12, 1)
  const target = available * health * (0.48 + 0.52 * d.laborPressure)
  const senior = d.seniorParticipation ?? 0
  d.seniorParticipation = Math.min(available, senior + (target - senior) * 0.12)
}

export function participation(b: Base) {
  const d = b.demography
  const unpaidCare =
    d && d.trend.length
      ? 0.13 * d.young * (1 - serviceAccess(b, '保育')) +
        0.16 * d.elder * (1 - serviceAccess(b, '介護'))
      : 0
  const base =
    d && b.kind === 'city'
      ? (0.48 * (d.adult + d.mature)) / 0.57 - unpaidCare
      : 0.48
  return clamp(base + (d?.seniorParticipation ?? 0), 0.6, 0.3)
}
function development(b: Base, f: Faction) {
  const tech = localTech(b, f)
  return clamp(
    ((b.academy?.education ?? 0.52) - 0.52) * 0.64 +
      0.12 * (efficiencyGrade(tech.automation) - 1) +
      0.07 * (tech.medicine - 1),
    1,
  )
}
// How well off residents are, from 0 to 1. Technology also raises incomes, so
// the parts are averaged instead of each lowering births on its own.
function prosperity(b: Base, d: Demography) {
  const h = b.households
  // Average income at the poverty line counts as 0, six times it as 1.
  // Benefits worth a whole poverty line count as 1.
  const living = clamp(((h?.means ?? 3.5) - 1) / 5, 1)
  const support = clamp(h?.support ?? 0.5, 1)
  return 0.5 * d.transition + 0.25 * living + 0.25 * support
}
// Yearly births per resident aged 20–39. Multiply by 40 for the total
// fertility rate, since half are women and the bracket spans 20 years.
function perAdult(b: Base, d: Demography, wealth: number, space: number) {
  // Childcare and free homes ease the decline of a rich society.
  const relief = 0.25 * serviceAccess(b, '保育') + 0.25 * clamp(space / 0.32, 1)
  // Families wait out a crisis, but get used to lasting poverty.
  const shock = Math.max(0, d.stress - (d.strain ?? d.stress))
  // Current household receipts relative to the locally priced poverty line.
  // Take the larger shock: lost wages are already a channel of unemployment.
  const means = b.households?.means
  const loss =
    d.usualMeans && means != null ? clamp(1 - means / d.usualMeans, 1) : 0
  return (
    0.064 -
    0.024 * wealth * (1 - relief) -
    Math.max(0.014 * shock, 0.021 * loss)
  )
}
export function populationRow(
  b: Base,
  f: Faction,
  space: number,
  drugAvailability: number,
  safety: number,
  attrition: number,
) {
  const row = Array<number>(79)
  writePopulation(row, 0, b, f, space, drugAvailability, safety, attrition)
  return row
}

// The monthly census is already backed by Wasm memory. Write each field
// directly instead of assembling a temporary array and copying it again.
export function writePopulation(
  row: Float64Array | number[],
  at: number,
  b: Base,
  f: Faction,
  space: number,
  drugAvailability: number,
  safety: number,
  attrition: number,
) {
  const d = census(b)
  const t = localTech(b, f),
    health = healthTech(b, f),
    h = b.households
  const ages = d.ages ?? initializeAges(d)
  for (let i = 0; i < 21; i++) {
    row[at + i] = ages[i]
    row[at + 21 + i] = baseHazard[i]
  }
  row[at + 42] = b.population
  row[at + 43] = d.adult
  row[at + 44] = d.elder
  row[at + 45] = +(b.kind === 'city')
  row[at + 46] = +(b.kind === 'station')
  row[at + 47] = +(b.kind === 'colony')
  row[at + 48] = +!!b.blockade
  row[at + 49] = b.academy?.education ?? 0.52
  row[at + 50] = efficiencyGrade(t.automation)
  row[at + 51] = t.medicine
  row[at + 52] = t.energy
  row[at + 53] = t.life
  row[at + 54] = f.bonuses['指導者'] || 0
  row[at + 55] = serviceAccess(b, '医療')
  row[at + 56] = serviceAccess(b, '介護')
  row[at + 57] = serviceAccess(b, '保育')
  row[at + 58] = drugAvailability
  row[at + 59] = health.sanitation
  row[at + 60] = health.treatment
  row[at + 61] = health.longevity
  row[at + 62] = health.adaptation
  row[at + 63] = b.utilization ?? 0.75
  row[at + 64] = h?.hardship ?? 0
  row[at + 65] = b.basicCoverage ?? 1
  row[at + 66] = b.damage
  row[at + 67] = environments[b.bodyId]?.radiation ?? 2
  row[at + 68] = b.ring?.service ?? 0
  row[at + 69] = attrition
  row[at + 70] = b.labor?.unemployment ?? 0
  row[at + 71] = b.unrest
  row[at + 72] = space
  row[at + 73] = safety
  row[at + 74] = h?.means ?? 3.5
  row[at + 75] = h?.means != null ? (d.usualMeans ?? 0) : 0
  row[at + 76] = h?.support ?? 0.5
  row[at + 77] = d.prosperity ?? -1
  row[at + 78] = d.strain ?? -1
}
export function postPopulation(b: Base, out: Float64Array) {
  const d = b.demography!
  const hazards = (d.hazards ??= Array<number>(21))
  for (let i = 0; i < 21; i++) hazards[i] = out[i]
  d.standardMortality = out[21]
  d.lifeExpectancy = out[22]
  d.healthyLife = out[23]
  d.transition = out[24]
  d.stress = out[25]
  d.dailyBirth = out[26]
  d.dailyDeath = out[27]
  d.dailyWar = out[28]
  b.growth = out[29]
}
export function planPopulation(
  b: Base,
  f: Faction,
  space: number,
  drugAvailability: number,
  safety: number,
  attrition: number,
  plan?: PopulationPlan,
) {
  if (b.unmanned || b.status === 'abandoned') {
    b.growth = 0
    return
  }
  const d = census(b)
  if (engine?.world) {
    postPopulation(
      b,
      engine.world.run(
        38,
        populationRow(b, f, space, drugAvailability, safety, attrition),
        30,
      ),
    )
    return
  }
  d.transition = development(b, f)
  const burden = clamp(
    1.5 * (b.labor?.unemployment ?? 0) +
      (b.households?.hardship ?? 0) * 0.4 +
      // Missed visits add to family strain, especially where more
      // residents rely on elder care. Long-run adaptation uses d.strain.
      0.15 * (1 - serviceAccess(b, '医療')) +
      0.15 * clamp(d.elder / 0.12, 1) * (1 - serviceAccess(b, '介護')) +
      b.unrest * 0.003 +
      0.8 * (1 - (b.basicCoverage ?? 1)),
    1,
  )
  d.stress = burden
  const birthRate =
    d.adult * safety * perAdult(b, d, d.prosperity ?? prosperity(b, d), space)
  const deaths = plan && lifeTable(plan, b, f, d, drugAvailability, attrition)
  d.dailyBirth =
    (b.population * birthRate * (1 + 0.012 * (f.bonuses['指導者'] || 0))) / YEAR
  d.dailyDeath = deaths ?? (b.population * mortality(b, f, d, drugAvailability, attrition)) / YEAR
  d.dailyWar = b.blockade
    ? (b.population * (b.kind === 'city' ? 0.003 : 0.02)) / YEAR
    : 0
  b.growth = d.dailyBirth - d.dailyDeath - d.dailyWar
}
export function demographicMonth(b: Base, plan?: PopulationPlan) {
  if (engine?.world) return closeDemography([b])
  const d = b.demography
  if (!d || !b.population || b.unmanned) return
  const row = [d.births, d.deaths, d.war, d.crisis, d.incoming, d.outgoing]
  const old = d.recent.length >= 12 ? d.recent.shift() : undefined
  d.recent.push(row)
  for (let i = 0; i < 6; i++)
    d.trend[i] = (d.trend[i] ?? 0) + row[i] - (old?.[i] ?? 0)
  // Cohort shares are normalized to the actual census. Losses from shortages
  // are age-neutral. A move carries more early-career adults than retirees.
  if (!plan || !ageResidents(plan, b, d)) ageMonth(b, d)
  const means = b.households?.means
  if (means != null && Number.isFinite(means) && means >= 0) {
    const previous = d.usualMeans ?? means
    d.usualMeans = previous + (means - previous) / 36
  }
  const now = prosperity(b, d)
  d.prosperity = (d.prosperity ?? now) + (now - (d.prosperity ?? now)) / 120
  d.strain = (d.strain ?? d.stress) + (d.stress - (d.strain ?? d.stress)) / 120
  reviewParticipation(b, d)
  d.births = d.deaths = d.war = d.crisis = d.incoming = d.outgoing = 0
}

// Each settlement owns its cohorts. No settlement consumes a neighbour's
// result between the closing of migration and the next policy review.
export function closeDemography(sites: Base[], study?: AutonomyStudy, plans?: Map<Base, PopulationPlan>) {
  const live = engine?.world
  if (!live) {
    if (study) for (const b of sites) observeLocal(study, b)
    for (const b of sites) demographicMonth(b, plans?.get(b))
    return
  }
  const rows = [0]
  const memories = []
  if (study)
    for (const b of sites) {
      const site = localMemory(study, b)
      if (!site) continue
      memories.push(site)
      rows.push(
        b.population,
        b.demography?.incoming ?? 0,
        b.demography?.births ?? 0,
        b.basicCoverage ?? 1,
        +!!b.blockade,
        site.interrupted,
        site.blockade,
        site.arrivals,
        site.adjustment,
        site.largestChangeAfterMove,
        site.reviews,
      )
    }
  rows[0] = memories.length
  const batch = []
  for (const b of sites) {
    const d = b.demography
    if (!d || !b.population || b.unmanned) continue
    const l = b.labor,
      h = b.households
    const old = d.recent.length >= 12 ? d.recent[0] : undefined
    const ages = d.ages ?? initializeAges(d)
    const k = rows.length
    rows.push(
      ...ages,
      ...(d.hazards ?? baseHazard),
      ...careers(d),
      d.young,
      d.adult,
      d.mature,
      d.elder,
      b.population,
      +(b.kind === 'station'),
      l?.employed ?? -1,
    )
    for (let i = 0; i < 6; i++) rows.push(d.trend[i] ?? 0)
    rows.push(d.births, d.deaths, d.war, d.crisis, d.incoming, d.outgoing)
    for (let i = 0; i < 6; i++) rows.push(old?.[i] ?? 0)
    rows.push(
      h?.means ?? 3.5,
      d.usualMeans ?? -1,
      h?.support ?? 0.5,
      d.transition,
      d.prosperity ?? -1,
      d.stress,
      d.strain ?? d.stress,
      l?.force ? (l.vacancyRate ?? 0) : 0,
      l?.force ? l.unemployment : 0,
      d.laborPressure ?? 0,
      d.healthyLife ?? 65,
      d.seniorParticipation ?? 0,
    )
    const origins = b.labor
      ? (d.pensionOrigins ??= { [b.ownerId]: 1 })
      : undefined
    const keys =
      origins && origins[b.ownerId] !== 1 ? Object.keys(origins) : undefined
    if (keys && origins![b.ownerId] === undefined) keys.push(b.ownerId)
    rows.push(keys?.length ?? 0, keys?.indexOf(b.ownerId) ?? 0)
    const origin = rows.length
    if (keys) for (const id of keys) rows.push(origins![id] ?? 0)
    batch.push({ b, d, k, keys, origin })
  }
  if (rows.length === 1) return
  const out = live.ledger(37, rows.length, (data) => data.set(rows))
  for (const [i, site] of memories.entries()) {
    const k = 1 + 11 * i
    site.interrupted = out[k + 5]
    site.blockade = out[k + 6]
    site.arrivals = out[k + 7]
    site.adjustment = out[k + 8]
    site.largestChangeAfterMove = out[k + 9]
    site.reviews = out[k + 10]
  }
  for (const { b, d, k, keys, origin } of batch) {
    for (let i = 0; i < 21; i++) {
      d.ages![i] = out[k + i]
      d.workYears![i] = out[k + 21 + i]
    }
    if (keys && out[k + 42] > 0 && d.pensionOrigins![b.ownerId] !== 1) {
      const weights = d.pensionOrigins!
      for (const [i, id] of keys.entries()) {
        const value = out[origin + i]
        if (value) weights[id] = value
        else delete weights[id]
      }
    }
    d.young = out[k + 43]
    d.adult = out[k + 44]
    d.mature = out[k + 45]
    d.elder = out[k + 46]
    for (let i = 0; i < 6; i++) d.trend[i] = out[k + 47 + i]
    if (d.recent.length >= 12) d.recent.shift()
    d.recent.push([d.births, d.deaths, d.war, d.crisis, d.incoming, d.outgoing])
    const means = b.households?.means
    if (means != null && Number.isFinite(means) && means >= 0)
      d.usualMeans = out[k + 53]
    d.prosperity = out[k + 54]
    d.strain = out[k + 55]
    d.laborPressure = out[k + 56]
    d.seniorParticipation = out[k + 57]
    d.births = d.deaths = d.war = d.crisis = d.incoming = d.outgoing = 0
  }
}
