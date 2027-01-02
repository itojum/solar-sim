import { earthCountries } from '../data/earthCountries'
import type { Base, World } from './types'
import type { TradePeriod } from './dutyPolicy'
import {
  updateInterest,
  type InterestFacts,
  type InterestIndex,
} from './diplomaticIncidents'

const areas = new Map(
  earthCountries.flatMap((c) =>
    c.cities.map((city) => [city.id, city.area] as const),
  ),
)
export const earthRegions = [...new Set(areas.values())]
export function areaOf(b: Base) {
  return b.bodyId === 'earth' && b.kind !== 'station' && b.cityId
    ? areas.get(b.cityId)
    : undefined
}
export function regionOfSite(b: Base) {
  return areaOf(b) ?? b.bodyId
}

// 買い手には出荷元、売り手には納入先の地域を記録する。金額は実績Cr。
export function recordRegionalTrade(
  row: TradePeriod | undefined,
  other: Base,
  value: number,
) {
  if (!row || value <= 0) return
  const totals = (row.regions ??= {})
  const region = regionOfSite(other)
  totals[region] = (totals[region] ?? 0) + value
}

// 事件の直前と外交詳細の照会時だけ再構築する。拠点の喪失、属国化、
// 入植船の帰還を毎日全地域へ配信する必要はない。
export function interestRegions(w: World, only?: string) {
  const facts = new Map<string, Map<string, InterestFacts>>()
  function row(id: string, region: string) {
    let sites = facts.get(id)
    if (!sites) facts.set(id, (sites = new Map()))
    let r = sites.get(region)
    if (!r) sites.set(region, (r = {}))
    return r
  }
  for (const id in w.bases) {
    const b = w.bases[id]
    if (b.status === 'abandoned') continue
    const f = w.factions[b.ownerId]
    if (!f || f.mergedInto) continue
    const region = regionOfSite(b)
    if (!only || only === f.id) {
      const r = row(f.id, region)
      if (f.capitalId === id) r.capital = true
      if (b.population > 0) r.inhabited = true
      else r.unoccupiedBase = true
    }
    if (f.overlordId && b.population > 0 && (!only || only === f.overlordId))
      row(f.overlordId, region).subjectSettlement = true
  }
  for (const id in w.ships) {
    const s = w.ships[id]
    if (
      s.kind === 'colony' &&
      !s.returning &&
      s.route &&
      (!only || only === s.ownerId)
    )
      row(s.ownerId, s.route.to).approvedColony = true
  }
  for (const id in w.factions) {
    if (only && only !== id) continue
    const f = w.factions[id]
    if (f.mergedInto || !f.tradeWindow) continue
    let total = 0
    const sums: Record<string, number> = {}
    for (const period of f.tradeWindow)
      for (const region in period.regions) {
        const amount = period.regions[region]
        total += amount
        sums[region] = (sums[region] ?? 0) + amount
      }
    for (const region in sums)
      row(id, region).trade = { regional: sums[region], total }
  }
  const index: InterestIndex = new Map()
  for (const [id, sites] of facts)
    for (const [region, r] of sites) updateInterest(index, region, id, r)
  return index
}
