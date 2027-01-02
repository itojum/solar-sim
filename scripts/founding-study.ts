import { createWorld, step } from '../src/sim/index'
import { START_DAY } from '../src/sim/core'
import { availableCash } from '../src/sim/branchCash'
import {
  entryYield,
  founder,
  foundingReserve,
  foundingShare,
  smallestScale,
  sustainedSales,
  typicalSales,
} from '../src/sim/entry'
import { foundingUnits } from '../src/sim/plotRecords'
import { investable } from '../src/sim/investmentCash'
import { upgradeResearchSave } from '../src/sim/researchSave'
import { layOutWorld } from '../src/sim/shapes'
import type { Base, World } from '../src/sim/types'
import type { Save } from '../src/worker/types'

// The same sales floor as the annual review in closeCompanies.
function salesFloor(w: World) {
  let market = 0
  for (const f of Object.values(w.factions))
    if (!f.mergedInto) market += Math.max(0, f.accounts?.gdp ?? 0)
  const monthly = (market * 30) / 365.2425
  const country = (owner: string) =>
    ((w.factions[owner]?.accounts?.gdp ?? 0) * 30) / 365.2425
  const smallest = (owner: string) => smallestScale(monthly, country(owner))
  const floor = (owner: string, count: number) => {
    const local = country(owner)
    return Math.min(
      monthly * (count ? 0.006 : 0.003),
      local > 0 ? local * (count ? 0.02 : 0.01) : Infinity,
    )
  }
  return { floor, smallest }
}

// The first condition of the annual review that a large facility fails.
function obstacle(w: World, b: Base, name: string, minimum: number, scale: number) {
  const p = b.plots![name],
    x = b.businesses?.[name]
  if (!x) return '事業所なし'
  if (p.streak < 24) return '黒字24期未満'
  if (p.pledged) return '担保'
  const l = founder(p)
  if (!l) return '組合の区画なし・停止'
  if ((p.track?.years.length ?? 0) < 2) return '実績2年未満'
  if (!sustainedSales(p, minimum)) return '過去の売上不足'
  const cost = p.book * (foundingUnits(foundingShare(l, scale)) / 10)
  if (!(cost > 0)) return '簿価なし'
  const reserves = p.lots.length > 1 ? l.employer!.reserves : x.reserves
  const payroll = (p.lots.length > 1 ? l.employer!.payroll : x.payroll) ?? 0
  if (reserves < cost + foundingReserve * payroll) return '給与の余力不足'
  if (investable(x) < cost || (p.lots.length > 1 && availableCash(x, l, p) < cost))
    return '出資できる現金不足'
  if (!(entryYield(b, name, w.day, scale) > 1 / 60)) return '60期で回収不可'
  return '拠点で年1社の順番待ち'
}

export function audit(source: Save | number, days: number) {
  const w = typeof source === 'number' ? createWorld(source) : source.world
  if (typeof source !== 'number') {
    layOutWorld(w)
    upgradeResearchSave(w, source.version)
  }
  const known = new Set(Object.keys(w.companies ?? {}))
  // First annual review at which a facility met each condition.
  const large = new Map<string, number>()
  const queued = new Map<string, number>()
  const delays = new Map<string, Record<string, number>>()
  const totals: Record<string, number> = {}
  let fresh: Record<string, unknown>[] = []
  const found: Record<string, unknown>[] = []
  for (let i = 0; i < days; i++) {
    const live = () => Object.values(w.companies ?? {}).filter((c) => !c.closed)
    const annual = (w.day + 1 - START_DAY) % 360 === 0
    const before: Record<string, number> = {}
    if (annual) for (const c of live()) before[c.home] = (before[c.home] ?? 0) + 1
    step(w)
    // A company first reports at the closing after its founding.
    if (fresh.length && w.companyDay === w.day) {
      const all = live().filter((c) => c.reports?.day === w.day)
      const workers = all.map((c) => c.reports!.workers).sort((a, b) => b - a)
      const sales = all.map((c) => c.reports!.flows.at(-1)![0]).sort((a, b) => b - a)
      for (const row of fresh) {
        const c = w.companies![row.id as string]
        if (!c.reports?.flows.length) continue
        row.workers = Math.round(c.reports.workers)
        row.rankWorkers = 1 + workers.indexOf(c.reports.workers)
        row.rankSales = 1 + sales.indexOf(c.reports.flows.at(-1)![0])
        row.companies = all.length
        found.push(row)
      }
      fresh = []
    }
    if (!annual) continue
    for (const c of live()) {
      if (known.has(c.id)) continue
      known.add(c.id)
      const key = c.home + '|' + c.specialty
      const since = (m: Map<string, number>) =>
        m.has(key) ? (w.day - m.get(key)!) / 360 : 0
      fresh.push({
        id: c.id,
        year: Math.round((w.day - START_DAY) / 365.25),
        home: c.home,
        specialty: c.specialty,
        split: !!c.parentCompany,
        population: Math.round(w.bases[c.home].population),
        large: since(large),
        queued: since(queued),
        delays: delays.get(key) ?? {},
      })
    }
    const { floor, smallest } = salesFloor(w)
    const typical = typicalSales(live(), w.day)
    for (const b of Object.values(w.bases)) {
      const count = before[b.id] ?? 0
      const minimum = floor(b.ownerId, count)
      const scale = Math.max(typical, smallest(b.ownerId))
      for (const name in b.plots) {
        const key = b.id + '|' + name
        const p = b.plots[name]
        const big = p.last === w.day && p.lots[0]?.sales >= minimum
        const ready =
          big && sustainedSales(p, minimum) && entryYield(b, name, w.day, scale) > 1 / 60
        if (big && p.lots.every((l) => !l.owner)) {
          const why = obstacle(w, b, name, minimum, scale)
          const row = delays.get(key) ?? {}
          row[why] = (row[why] ?? 0) + 1
          delays.set(key, row)
          totals[why] = (totals[why] ?? 0) + 1
        } else if (!big) delays.delete(key)
        for (const [map, on] of [
          [large, big],
          [queued, ready],
        ] as const)
          if (!on) map.delete(key)
          else if (!map.has(key)) map.set(key, w.day)
      }
    }
  }
  // How today's largest companies started, and how much they bought since.
  const ranked = Object.values(w.companies ?? {})
    .filter((c) => !c.closed && c.reports?.flows.length)
    .sort((a, b) => b.reports!.flows.at(-1)![0] - a.reports!.flows.at(-1)![0])
  const stake = (id: string, r: { base: string; name: string }) =>
    w.bases[r.base]?.plots?.[r.name]?.lots.find((l) => l.owner === id)?.units ?? 0
  const top = ranked.slice(0, 10).map((c) => ({
    id: c.id,
    specialty: c.specialty,
    founded: Math.round(((c.founded ?? 0) - START_DAY) / 365.25),
    split: !!c.parentCompany,
    rankAtFounding: found.find((r) => r.id === c.id)?.rankSales,
    workers: Math.round(c.reports!.workers),
    purchases: c.purchases,
    branches: c.branches.length,
    home: stake(c.id, { base: c.home, name: c.specialty }),
  }))
  return { top, seed: w.seed, year: (w.day - START_DAY) / 365.25, totals, found }
}
