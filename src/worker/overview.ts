import { livingStandard } from '../sim/living'
import type { World } from '../sim/types'
import type { Sample } from './types'

export function yearAgo(series: Sample[], day: number | undefined) {
  if (day == null) return
  return series.findLast((s) => s.day === day - 360 && s.closing)
}

// Only the previous closing's comparison values travel with a live frame.
export function overview(w: World, series: Sample[]) {
  const prev = yearAgo(series, w.accountsDay)
  const living: Record<string, number> = {}
  for (const b of Object.values(w.bases)) {
    const v = livingStandard([b])
    if (v) living[b.id] = v.score
  }
  const partners: Record<string, { id: string; value: number }> = {}
  for (const f of Object.values(w.factions)) {
    const last = f.tradeWindow?.at(-1)
    if (!last || last.day !== w.accountsDay) continue
    for (const [id, items] of Object.entries(last.suppliers ?? {})) {
      const value = Object.values(items).reduce((s, v) => s + v, 0)
      if (value > (partners[f.id]?.value ?? 0)) partners[f.id] = { id, value }
    }
  }
  return {
    living,
    partners,
    previous: prev && {
      nation: prev.realGdp?.nation,
      body: prev.realGdp?.body,
      population: prev.population,
      people: Object.fromEntries(
        Object.entries(prev.data).map(([id, d]) => [id, d[0]]),
      ),
    },
  }
}
export type Overview = ReturnType<typeof overview>
