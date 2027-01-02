import { step } from '../src/sim/index'
import { headquartersLimit } from '../src/sim/companyDivision'
import { START_DAY } from '../src/sim/core'
import { entryYield, sustainedSales } from '../src/sim/entry'
import { upgradeResearchSave } from '../src/sim/researchSave'
import { layOutWorld } from '../src/sim/shapes'
import type { World } from '../src/sim/types'
import type { Save } from '../src/worker/types'

// The same sales floor as the annual review in closeCompanies.
function salesFloor(w: World) {
  let market = 0
  for (const f of Object.values(w.factions))
    if (!f.mergedInto) market += Math.max(0, f.accounts?.gdp ?? 0)
  const monthly = (market * 30) / 365.2425
  return (owner: string, count: number) => {
    const local = ((w.factions[owner]?.accounts?.gdp ?? 0) * 30) / 365.2425
    return Math.min(
      monthly * (count ? 0.006 : 0.003),
      local > 0 ? local * (count ? 0.02 : 0.01) : Infinity,
    )
  }
}

export function audit(save: Save, days: number) {
  const w = save.world
  layOutWorld(w)
  upgradeResearchSave(w, save.version)
  const known = new Set(Object.keys(w.companies ?? {}))
  // First annual review at which a facility met each condition.
  const large = new Map<string, number>()
  const capped = new Map<string, number>()
  const queued = new Map<string, number>()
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
        capped: since(capped),
        queued: since(queued),
      })
    }
    const floor = salesFloor(w)
    for (const b of Object.values(w.bases)) {
      const count = before[b.id] ?? 0
      const minimum = floor(b.ownerId, count)
      for (const name in b.plots) {
        const key = b.id + '|' + name
        const p = b.plots[name]
        const big = p.last === w.day && p.lots[0]?.sales >= minimum
        const ready =
          big && sustainedSales(p, minimum) && entryYield(b, name, w.day) > 1 / 60
        const full = count >= headquartersLimit(b)
        for (const [map, on] of [
          [large, big],
          [capped, ready && full],
          [queued, ready && !full],
        ] as const)
          if (!on) map.delete(key)
          else if (!map.has(key)) map.set(key, w.day)
      }
    }
  }
  return { seed: w.seed, year: (w.day - START_DAY) / 365.25, found }
}
