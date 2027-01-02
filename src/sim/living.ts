import { workplaces } from './workplaces'
import { residentialCoverage } from './housing'
import type { Base } from './types'
import { clamp } from './core'
import { serviceAccess, services } from './services'

export function regularHours(b: Base) {
  // All regular workplaces follow the same hours rule. Sample the previous
  // closing once; grant-funded schools have a separate schedule.
  for (const { name, shop } of workplaces(b.businesses))
    if (shop.workers && shop.hours && name !== '研究所' && name !== '大学')
      return shop.hours
  return 40
}

// Dimensionless multiples of a reference basket. Extra purchasing power
// remains useful above one basket but its marginal benefit decreases.
export function purchasingPower(ratio: number) {
  const x = Math.max(0, ratio)
  return x / (x + 0.5)
}

function quality(x = 1) {
  return x > 0 ? x / (x + 1 / 3) : 0
}

function careValue(b: Base, name: '医療' | '介護') {
  const m = b.serviceMarket?.[name]
  return m?.need ? serviceAccess(b, name) * quality(m.quality) : undefined
}

// A small floor on each non-essential axis avoids treating a missing
// amenity like a total loss of water. Remove it after taking the mean.
const logValue = (x: number) => Math.log(0.05 + 0.95 * clamp(x, 1))

// The opening calibration clears period flows after copying households.
// Preserve what residents actually received at the last closing.
export function settleAmenities(b: Base) {
  const medical = careValue(b, '医療')
  const nursing = careValue(b, '介護')
  const care =
    medical == null
      ? (nursing ?? quality())
      : nursing == null
        ? medical
        : Math.sqrt(medical * nursing)
  const p = b.plant
  let variety = 0
  // Clothing, prepared meals and household equipment. Count each
  // category once, excluding inputs and spoiled inventory.
  for (let i = 30; i <= 32; i++) {
    if (
      !p ||
      !b.households ||
      (i === 32 && b.households.groups.some((g) => (g.durables ?? 0) > 0)) ||
      p.used[i] > p.inputs[i] + (p.spoiled?.[i] ?? 0)
    )
      variety += quality(p?.quality?.[i]) / 3
  }
  const coverage = b.households?.serviceCoverage ?? 1
  let visits = 0,
    value = 0
  if (b.serviceMarket)
    for (const name of services) {
      const m = b.serviceMarket[name]
      if (!m?.served) continue
      visits += m.served
      value += m.served * quality(m.quality)
    }
  const goods =
    0.6 * clamp(p?.welfare ?? b.welfare ?? 1, 1) * variety +
    0.4 * coverage * (visits ? value / visits : quality())
  const careHours =
    20 *
    ((b.demography?.young ?? 0.31) * (1 - serviceAccess(b, '保育')) +
      (b.demography?.elder ?? 0.12) * (1 - serviceAccess(b, '介護')))
  const leisure = clamp(0.75 + (40 - regularHours(b) - careHours) / 80, 1)
  return { care, goods, leisure }
}

export function livingFactors(b: Base) {
  const housing =
    quality(
      ((b.capacity + (b.works?.ringSeats ?? 0)) * residentialCoverage(b)) /
        Math.max(1, b.population + (b.visitors ?? 0)),
    ) * clamp(b.maintenancePaid ?? 1, 1)
  const { care, goods, leisure } = b.households?.amenities ?? settleAmenities(b)
  const safety =
    clamp(1 - b.unrest / 100, 1) *
    clamp(1 - b.damage, 1) *
    (b.blockade ? 0.4 : 1)
  const logSum =
    0.15 * logValue(housing) +
    0.2 * logValue(care) +
    0.2 * logValue(goods) +
    0.1 * logValue(leisure) +
    0.15 * logValue(safety)
  return {
    basic: clamp(b.basicCoverage ?? 1, 1),
    housing,
    care,
    goods,
    leisure,
    safety,
    logSum,
  }
}

export function livingScore(
  f: ReturnType<typeof livingFactors>,
  realized: number,
  income: number,
) {
  const mean = Math.exp(f.logSum + 0.2 * logValue(income))
  return 100 * f.basic * clamp(realized, 1) * clamp((mean - 0.05) / 0.95, 1)
}

function localIncome(b: Base) {
  let pay = 0
  const l = b.labor
  // Household earning power is net real pay per participant. Use the
  // opening benchmark until the first payroll has been settled.
  if (b.households) pay = b.households.income
  else if (l && l.force) {
    const net =
      (l.payroll - l.incomeTax - (b.insurance?.premiums ?? 0)) /
      Math.max(1, l.contractedWorkers ?? l.paidWorkers ?? l.employed)
    pay = purchasingPower(
      ((1 - l.unemployment) * net) / Math.max(1e-9, l.reference),
    )
  } else pay = purchasingPower(1)
  return pay
}

// The migration model only reads this one score. Retain the multiplication
// and division of the population-weighted index, including their rounding.
export function localLivingScore(b: Base) {
  const n = b.population
  if (b.unmanned || b.status === 'abandoned' || !(n > 0)) return 0
  const score = livingScore(
    livingFactors(b),
    b.households?.realized ?? 1,
    localIncome(b),
  )
  return (n * score) / n
}

// Descriptive index only. Each constituent already affects the economy,
// so feeding this aggregate into growth or unrest would double count it.
export function livingStandard(bases: Base[]) {
  let score = 0,
    residents = 0,
    essentials = 0,
    goods = 0,
    demand = 0,
    covered = 0,
    city = 0,
    tech = 0,
    service = 0,
    housing = 0,
    income = 0,
    care = 0,
    leisure = 0,
    safety = 0
  for (const b of bases) {
    const n = b.population
    if (b.unmanned || b.status === 'abandoned' || !(n > 0)) continue
    residents += n
    const pay = localIncome(b)
    const f = livingFactors(b)
    const realized = b.households?.realized ?? 1
    score += n * livingScore(f, realized, pay)
    income += n * pay
    essentials += n * realized * f.basic
    goods += n * f.goods
    housing += n * f.housing
    care += n * f.care
    leisure += n * f.leisure
    safety += n * f.safety
    const target = b.households?.aspirations
    if (target && b.households?.serviceCoverage != null) {
      covered += n
      demand += target.factor * n
      city += target.urban * n
      tech += target.technology * n
      service += b.households.serviceCoverage * n
    }
  }
  if (!residents) return
  return {
    needs: covered
      ? {
          factor: demand / covered,
          urban: city / covered,
          technology: tech / covered,
          service: service / covered,
        }
      : undefined,
    score: score / residents,
    income: income / residents,
    essential: essentials / residents,
    goods: goods / residents,
    housing: housing / residents,
    care: care / residents,
    leisure: leisure / residents,
    safety: safety / residents,
  }
}
