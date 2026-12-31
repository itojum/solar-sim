import * as jobFields from './workplaceColumns'
import { plantLines } from './pitLines'
import type { World } from './types'
import { methodGroups, retrofitRate } from './methods'
import { YEAR } from './core'
// Preserve historical ownership on the sample itself. Store additive
// numerators so mergers, weighting and partial years stay well-defined.
export type ResearchPoint = [
  owner: string,
  body: string,
  staff: number,
  spending: number,
  gdp: number,
  modern: number,
  capacity: number,
  freight: number,
  goods: number,
  imports: number,
  population?: [number, number, number, number, number, number],
  health?: [
    lifeCentiyears: number,
    healthyCentiyears: number,
    deathsPerMillion: number,
  ],
  medical?: [
    need: number,
    ordered: number,
    served: number,
    insured: number,
    periods?: number,
  ],
]
export function researchSnapshot(w: World) {
  const result: Record<string, ResearchPoint> = {}
  for (const id in w.bases) {
    const b = w.bases[id]
    if (b.status === 'abandoned') continue
    let modern = 0,
      capacity = 0,
      freight = 0,
      goods = 0
    for (const name in b.equipment) {
      const shop = b.businesses?.[name]
      if (!shop || jobFields.state(shop) === '閉鎖') continue
      const units = (b.industry ?? 1) * plantLines(b, shop)
      capacity += units
      const levels = b.equipment[name].levels
      if (
        jobFields.state(shop) !== '休止' &&
        methodGroups(name).some((t) => levels[t] > 1)
      )
        modern +=
          units * (shop.rate ?? 1) * retrofitRate(b, name) * (1 - b.damage)
    }
    const p = b.plant
    if (p)
      for (let i = 0; i < p.used.length; i++) {
        const use = p.used[i]
        if (use > 0) {
          goods += use * p.price[i]
          freight += use * (p.embeddedFreight?.[i] ?? 0)
        }
      }
    const d = b.demography,
      r = d?.trend
    const medical = b.serviceMarket?.医療
    result[id] = [
      b.ownerId,
      b.bodyId,
      b.academy?.researchers ?? 0,
      ((b.academy?.spent ?? 0) * YEAR) / 30,
      b.accounts?.gdp ?? 0,
      modern,
      capacity,
      freight,
      goods,
      b.accounts?.imports ?? 0,
      d && r?.length
        ? [
            Math.round(b.population),
            Math.round(b.population * d.elder),
            Math.round(r[0]),
            Math.round(r[1] + r[2] + r[3]),
            r[4],
            r[5],
          ]
        : undefined,
      d?.lifeExpectancy != null &&
      d.healthyLife != null &&
      d.standardMortality != null
        ? [
            Math.round(d.lifeExpectancy * 100),
            Math.round(d.healthyLife * 100),
            Math.round(d.standardMortality * 1e6),
          ]
        : undefined,
      medical?.need && b.insurance && b.population
        ? [
            Math.round(medical.need),
            Math.round(medical.orders),
            Math.round(medical.served),
            Math.round(b.insurance.coverage * b.population),
            d?.recent.length ?? 0,
          ]
        : undefined,
    ]
  }
  return result
}
export function researchTotals(
  rows: Record<string, ResearchPoint>,
  scope: string,
  id: string,
) {
  let researchers = 0,
    cost = 0,
    gdp = 0,
    modern = 0,
    capacity = 0,
    freight = 0,
    goods = 0,
    imports = 0,
    count = 0
  for (const key in rows) {
    const v = rows[key]
    if (
      (scope === 'nation' && id !== v[0]) ||
      (scope === 'body' && id !== v[1]) ||
      (scope === 'base' && id !== key)
    )
      continue
    researchers += v[2]
    cost += v[3]
    gdp += v[4]
    modern += v[5]
    capacity += v[6]
    freight += v[7]
    goods += v[8]
    imports += v[9]
    count++
  }
  const ratio = (a: number, b: number) => (b > 0 ? (100 * a) / b : null)
  return [
    count ? researchers : null,
    ratio(cost, gdp),
    ratio(modern, capacity),
    ratio(freight, goods),
    ratio(imports, gdp),
  ]
}

// The existing closing tuple carries historical ownership and body IDs.
export function populationFlows(
  rows: Record<string, ResearchPoint>,
  scope: string,
  id: string,
) {
  let population = 0,
    elder = 0,
    births = 0,
    deaths = 0,
    arrivals = 0,
    departures = 0,
    observed = 0,
    expectancy = 0,
    healthy = 0,
    adjusted = 0
  for (const key in rows) {
    const [nation, body] = rows[key],
      v = rows[key][10]
    if (
      !v ||
      (scope === 'nation' && nation !== id) ||
      (scope === 'body' && body !== id) ||
      (scope === 'base' && key !== id)
    )
      continue
    population += v[0]
    elder += v[1]
    births += v[2]
    deaths += v[3]
    arrivals += v[4]
    departures += v[5]
    const health = rows[key][11]
    if (health) {
      observed += v[0]
      expectancy += health[0] * v[0]
      healthy += health[1] * v[0]
      adjusted += health[2] * v[0]
    }
  }
  return population
    ? [
        births - deaths,
        arrivals - departures,
        births,
        deaths,
        arrivals,
        departures,
        (elder * 100) / population,
        observed ? expectancy / observed / 100 : null,
        observed ? healthy / observed / 100 : null,
        observed ? adjusted / observed / 1000 : null,
      ]
    : Array<number | null>(10).fill(null)
}

// Only aggregate the additional medical fields when this page is visible.
// Do not turn a pre-insurance save into zero access.
export function healthFlows(
  rows: Record<string, ResearchPoint>,
  scope: string,
  id: string,
) {
  let need = 0,
    ordered = 0,
    served = 0,
    covered = 0,
    people = 0,
    deaths = 0,
    exposure = 0,
    observed = 0,
    life = 0,
    healthy = 0,
    adjusted = 0
  for (const key in rows) {
    const row = rows[key],
      p = row[10],
      m = row[12]
    if (
      !p?.[0] ||
      (scope === 'nation' && row[0] !== id) ||
      (scope === 'body' && row[1] !== id) ||
      (scope === 'base' && key !== id)
    )
      continue
    const health = row[11]
    if (health) {
      observed += p[0]
      life += p[0] * health[0]
      healthy += p[0] * health[1]
      adjusted += p[0] * health[2]
    }
    if (!m) continue
    exposure += p[0] * 30 * (m[4] ?? 12)
    need += m[0]
    ordered += m[1]
    served += m[2]
    covered += m[3]
    people += p[0]
    deaths += p[3]
  }
  return [
    need ? (served * 100) / need : null,
    need ? ((need - ordered) * 100) / need : null,
    need ? ((ordered - served) * 100) / need : null,
    people ? (covered * 100) / people : null,
    observed ? life / observed / 100 : null,
    observed ? healthy / observed / 100 : null,
    exposure ? (deaths * 1000 * YEAR) / exposure : null,
    observed ? adjusted / observed / 1000 : null,
  ]
}
