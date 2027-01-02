import { companyBudget } from './companyCapital'
import { marketAccess } from './tradeAccess'
import type { OrbitFunding } from './orbitalAccess'
import type { World } from './types'

// Only price profitable candidates. Recompute at award because another
// system can already have drawn on the same head office this closing.
export function orbitFunding(
  w: World,
  host: string,
  capital: number,
  reserve: number,
): OrbitFunding | undefined {
  if (w.orbitCompanies === false || !w.companies || !(capital > 0)) return
  const offers = []
  for (const f of Object.values(w.companies)) {
    const units = Math.floor((25 * companyBudget(f)) / capital)
    if (units < 1 || !w.factions[f.country] || w.factions[f.country].mergedInto)
      continue
    const access = marketAccess(w, f.country, host)
    if (access === '全面禁輸' || access === '経済制裁') continue
    offers.push({ id: f.id, units, local: Number(f.country === host) })
  }
  offers.sort((a, b) => b.local - a.local || b.units - a.units)
  const [first, second] = offers
  if (!first) return
  const n = Math.min(100, first.units)
  const companies: Record<string, number> = { [first.id]: n }
  if (n < 100 && second) companies[second.id] = Math.min(100 - n, second.units)
  return { reserve, companies }
}
