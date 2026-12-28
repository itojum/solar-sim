import { orbitResidents } from './bodyStats'
import type { Row } from './longRun'
import type { World } from './types'

type Kind = 'zeroBirths' | 'citiesDestroyed' | 'noShips' | 'negativeGdpCr'
type Episode = {
  kind: Kind
  startYear: number
  lastYear: number
  closings: number
  worst: number
  worstYear: number
}

// 決算時のみ。継続中の警告を各種1件だけ保持し、解消時か計算終了時に出力する。
export function warningTracker(seed: number, emit: (row: Row) => void) {
  const active = new Map<Kind, Episode>()
  let count = 0
  function output(e: Episode, recoveredYear: number | null) {
    count++
    emit({ type: 'warning', seed, ...e, recoveredYear })
  }
  function check(kind: Kind, year: number, value: number | null) {
    const e = active.get(kind)
    if (value === null) {
      if (e) {
        output(e, year)
        active.delete(kind)
      }
    } else if (!e) {
      active.set(kind, {
        kind,
        startYear: year,
        lastYear: year,
        closings: 1,
        worst: value,
        worstYear: year,
      })
    } else {
      e.lastYear = year
      e.closings++
      if (value < e.worst) {
        e.worst = value
        e.worstYear = year
      }
    }
  }
  function observe(w: World, year: number) {
    let births = 0
    let records = 0
    let cities = 0
    let destroyed = 0
    let inSpace = false
    for (const id in w.bases) {
      const b = w.bases[id]
      if (b.unmanned || b.status === 'abandoned' || b.population <= 0) continue
      const row = b.demography?.recent.at(-1)
      if (row) {
        records++
        births += row[0]
      }
      if (b.kind === 'city') {
        cities++
        if (b.damage === 1) destroyed++
      }
      if (b.bodyId !== 'earth' || b.kind === 'station') inSpace = true
    }
    let gdp = 0
    for (const id in w.factions) {
      const f = w.factions[id]
      if (!f.mergedInto) gdp += f.accounts?.gdp ?? 0
    }
    const stranded = (inSpace || orbitResidents(w) > 0) && !hasShips(w)
    check('zeroBirths', year, records && births === 0 ? 0 : null)
    check('citiesDestroyed', year, cities && cities === destroyed ? 1 : null)
    check('noShips', year, stranded ? 0 : null)
    check('negativeGdpCr', year, gdp < 0 ? gdp * (w.usdPerCr ?? 1) : null)
  }
  function finish() {
    for (const e of active.values()) output(e, null)
    active.clear()
    return count
  }
  return { observe, finish }
}

function hasShips(w: World) {
  for (const id in w.bases) if (w.bases[id].parked?.length) return true
  for (const id in w.ships) if (w.ships[id]) return true
  return false
}
