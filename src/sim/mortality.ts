import * as jobFields from './workplaceColumns'
import { earnYears } from './pension'
import { efficiencyGrade } from '../data/efficiency'
import { environments } from '../data/environments'
import type { Base, Faction } from './types'
import type { Demography } from './demography'
import { serviceAccess } from './services'
import { healthTech } from './healthTech'
import { localTech } from './localTech'
import { clamp, YEAR } from './core'

// Scenario parameters, annual continuous hazards for 0–4, 5–9, …, 100+.
// The last group is open-ended. These are not measured future mortality rates.
export const baseHazard = [
  0.0066, 0.0006, 0.0005, 0.00085, 0.001, 0.0012, 0.00155, 0.002, 0.0027,
  0.0037, 0.005, 0.0075, 0.011, 0.016, 0.024, 0.038, 0.063, 0.105, 0.174, 0.27,
  0.42,
]
const bands = [0, 4, 8, 13, 21]
const within = [
  0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.22, 0.21, 0.2, 0.19, 0.18,
  0.35, 0.26, 0.19, 0.114, 0.058, 0.02, 0.0065, 0.0015,
]
function split(groups: number[]) {
  const a: number[] = []
  for (let k = 0; k < 4; k++)
    for (let i = bands[k]; i < bands[k + 1]; i++) a.push(groups[k] * within[i])
  return a
}
const reference = split([0.31, 0.29, 0.28, 0.12])
const migrant = split([0.18, 0.59, 0.2, 0.03])
// Station crews are working adults, relieved in turns.
const crew = split([0, 0.5, 0.5, 0])
export function initializeAges(d: Demography) {
  d.ages = split([d.young, d.adult, d.mature, d.elder])
  return d.ages
}

export function mortality(
  b: Base,
  f: Faction,
  d: Demography,
  drugs: number,
  attrition: number,
) {
  const ages = d.ages ?? initializeAges(d)
  const hazards = (d.hazards ??= Array<number>(21))
  const tech = localTech(b, f)
  const health = healthTech(b, f)
  const clinic = serviceAccess(b, '医療')
  const nursing = serviceAccess(b, '介護')
  const industry = clamp(b.utilization ?? 0.75, 1)
  const hardship = clamp(b.households?.hardship ?? 0, 1)
  const nutrition = 1 - clamp(b.basicCoverage ?? 1, 1)
  const pollution = industry * (1 - 0.15 * (tech.energy - 1))
  const injury =
    0.00009 *
    industry *
    (1 - 0.17 * (efficiencyGrade(jobFields.automation(tech)) - 1)) *
    (1 + b.damage * 3)
  // Public measures help even without a visit. Treatment requires local
  // equipment, visits and medication. Medicines cannot replace a consultation.
  const access = clinic * (0.58 + 0.42 * clamp(drugs, 1))
  const sanitation = health.sanitation
  const treatment = health.treatment * access
  const longevity = health.longevity * access * (0.65 + 0.35 * nursing)
  const radiation =
    b.kind === 'city'
      ? 0
      : (b.kind === 'station' ? 2 : (environments[b.bodyId]?.radiation ?? 2)) *
        0.00022 *
        (1 - 0.14 * (tech.life - 1)) *
        (b.ring ? 1 - 0.7 * b.ring.service : 1)
  // The economic model includes an ordinary 8‰ baseline for colonies.
  const excess = b.kind === 'colony' ? Math.max(0, attrition - 0.008) : 0
  const environment = (radiation + excess) * (1 - 0.66 * health.adaptation)
  const stress =
    1 +
    0.14 * (1 - access) +
    0.16 * hardship +
    0.26 * nutrition +
    0.08 * d.stress +
    0.035 * pollution
  // Four response groups, calibrated against WPP 2024 world life tables.
  // Beyond 2100 these elasticities are scenario assumptions, not forecasts.
  const child =
    (stress + 0.35 * nutrition) *
    Math.exp(-1.95 * sanitation - 0.55 * treatment)
  const young = stress * Math.exp(-0.62 * sanitation - 0.95 * treatment)
  const mature = stress * Math.exp(-0.29 * sanitation - 1.27 * treatment)
  const old =
    (stress + 0.1 * (1 - nursing)) *
    Math.exp(-0.16 * sanitation - 0.68 * treatment - 0.6 * longevity)
  let mortality = 0,
    standard = 0,
    survival = 1,
    life = 0,
    healthy = 0
  for (let i = 0; i < 21; i++) {
    const older = i >= 13
    const risk = i < 3 ? child : i < 9 ? young : older ? old : mature
    const h =
      baseHazard[i] * risk + (i >= 3 && i < 13 ? injury : 0) + environment
    hazards[i] = h
    mortality += ages[i] * h
    standard += reference[i] * h
    const remaining = i === 20 ? 0 : survival * Math.exp(-5 * h)
    const years = (survival - remaining) / h
    life += years
    healthy +=
      years *
      (1 -
        clamp(
          0.046 +
            0.00058 * i * i +
            0.06 * (1 - clinic) +
            0.04 * hardship +
            nutrition * 0.08 +
            (older ? 0.09 * (1 - nursing) : 0) -
            0.024 * treatment,
          0.8,
        ))
    survival = remaining
  }
  d.standardMortality = standard
  d.lifeExpectancy = life
  d.healthyLife = healthy
  return mortality
}

export function ageMonth(b: Base, d: Demography) {
  const ages = d.ages ?? initializeAges(d)
  const hazards = d.hazards ?? baseHazard
  const years = earnYears(b, d)
  let carriedYears = 0
  const net = d.incoming - d.outgoing
  const n = Math.max(1, b.population - net - d.births + d.deaths)
  let expected = 0
  for (let i = 0; i < 21; i++) expected += ages[i] * hazards[i]
  const deaths = d.deaths / Math.max(0.000001, expected)
  let carry = d.births,
    total = 0
  for (let i = 0; i < 21; i++) {
    const alive = Math.max(0, ages[i] * (n - hazards[i] * deaths))
    // Estimate the number reaching the next boundary from the survival
    // curve inside the five-year group, instead of treating all ages as
    // equally frequent. With constant birth flow B and hazard h, occupancy
    // is B*(1-exp(-5h))/h and the exit flow is B*exp(-5h), exactly matching
    // the period life table at equilibrium. Age 100+ stays open-ended.
    const h = hazards[i]
    const graduates =
      i === 20
        ? 0
        : Math.min(
            alive,
            ages[i] * n * (30 / YEAR) * (h > 0 ? h / Math.expm1(5 * h) : 0.2),
          )
    // A relieved crew leaves at its own ages, not at those of its successors.
    const moved =
      b.kind === 'station'
        ? crew[i] * d.incoming - ages[i] * d.outgoing
        : migrant[i] * net
    const retained = alive - graduates
    const next = retained + carry
    const graduatingYears = years[i]
    years[i] = next > 0 ? (retained * years[i] + carriedYears) / next : years[i]
    carriedYears = graduates * graduatingYears
    ages[i] = Math.max(0, next + moved)
    total += ages[i]
    carry = graduates
  }
  if (total <= 0) {
    initializeAges(d)
    return
  }
  for (let i = 0; i < 21; i++) ages[i] /= total
  d.young = ages[0] + ages[1] + ages[2] + ages[3]
  d.adult = ages[4] + ages[5] + ages[6] + ages[7]
  d.mature = ages[8] + ages[9] + ages[10] + ages[11] + ages[12]
  d.elder = 0
  for (let i = 13; i < 21; i++) d.elder += ages[i]
}
