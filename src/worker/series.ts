import { gdpSnapshot, tradeSnapshot } from '../sim/accounts'
import { bodyPopulation } from '../sim/bodyStats'
import { fiscalSnapshot } from '../sim/budget'
import { resources } from '../sim/core'
import { cpiSnapshot } from '../sim/cpi'
import { stats } from '../sim/economy'
import { freight } from '../sim/freight'
import { laborSnapshot } from '../sim/labor'
import { industrySnapshot } from '../sim/nationalAccounts'
import { regionalSnapshot } from '../sim/regionalStats'
import { researchSnapshot } from '../sim/researchHistory'
import type { World } from '../sim/types'
import { captureClosing, type Closing } from './periods'
import type { Sample } from './types'

// 統計画面の履歴。アプリのWorkerと `npm run simulate` が同じ形で記録する。
export function baseCounts(w: World) {
  return Object.fromEntries(
    Object.values(w.bases).map((b) => [b.id, Math.round(b.population)]),
  )
}
export function recordSample(w: World, series: Sample[], after = false) {
  const closing = !after && w.accountsDay === w.day
  const point: Sample = {
    closing,
    mix: closing ? industrySnapshot(w) : undefined,
    cpi: closing ? cpiSnapshot(w) : undefined,
    day: w.day + (after ? 0.00001 : 0),
    gdp: gdpSnapshot(w),
    realGdp: gdpSnapshot(w, 'real'),
    fiscal: fiscalSnapshot(w),
    labor: laborSnapshot(w),
    research: closing ? researchSnapshot(w) : undefined,
    trade: closing ? tradeSnapshot(w) : undefined,
    basePopulation: baseCounts(w),
    population: bodyPopulation(w),
    freight: freight(w),
    prices: Object.fromEntries(
      Object.entries(w.markets ?? {}).map(([key, m]) => [
        key,
        resources.map((r) => m.prices[r]),
      ]),
    ),
    data: Object.fromEntries(
      Object.keys(w.factions)
        .filter((id) => !w.factions[id].mergedInto)
        .map((id) => [id, stats(w, id)]),
    ),
  }
  if (series.at(-1)?.day === point.day) series.pop()
  series.push(point)
  return point
}
// 決算日に呼ぶ。直近10年より古い記録を年次に間引いた履歴を返す。
export function recordClosing(
  w: World,
  series: Sample[],
  closings: Closing[],
): Sample[] {
  if (closings.length >= 12) closings.shift()
  closings.push(captureClosing(w))
  const point = recordSample(w, series)
  // Store a trailing year of flows at every closing. The one retained point
  // per historical year then represents twelve periods rather than one month.
  // Use each period's membership, even if a site has since changed hands.
  const regions = (point.regions = regionalSnapshot(w))
  for (const id in regions) {
    const key = 'region:' + id
    const sum = regions[id]
    closings.at(-1)![key] = sum.slice()
    let n = 1
    for (let k = closings.length - 2; k >= 0; k--) {
      const row = closings[k][key]
      if (!row || row.length !== sum.length) break
      for (let i = 0; i < sum.length; i++) sum[i] += row[i]
      n++
    }
    for (let i = 0; i < sum.length; i++) sum[i] /= n
  }
  const year = (day: number) =>
    new Date(946728000000 + day * 86400000).getUTCFullYear()
  if (year(w.day) === year(w.day - 30)) return series
  let lastYear = -Infinity
  return series.filter((s) => {
    if (s.day > w.day - 3653) return true
    if (s.closing === false) return false
    const y = year(s.day)
    if (y === lastYear) return false
    lastYear = y
    return true
  })
}
