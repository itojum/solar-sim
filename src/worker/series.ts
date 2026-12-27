import { annualSeries, calendarYear } from './annual'
import { gdpSnapshot, tradeSnapshot } from '../sim/accounts'
import { bodyPopulation } from '../sim/bodyStats'
import { fiscalSnapshot } from '../sim/budget'
import { START_DAY, resources } from '../sim/core'
import { cpiSnapshot } from '../sim/cpi'
import { stats } from '../sim/economy'
import { freight } from '../sim/freight'
import { occupationSnapshot } from '../sim/occupations'
import { laborSnapshot } from '../sim/labor'
import { industrySnapshot } from '../sim/nationalAccounts'
import { regionalSnapshot } from '../sim/regionalStats'
import { researchSnapshot } from '../sim/researchHistory'
import type { World } from '../sim/types'
import { captureClosing, type Closing } from './periods'
import type { OutputRow, Sample } from './types'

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
    occupations: closing ? occupationSnapshot(w) : undefined,
    labor: laborSnapshot(w),
    research: closing ? researchSnapshot(w) : undefined,
    trade: closing ? tradeSnapshot(w) : undefined,
    basePopulation: baseCounts(w),
    housing: closing
      ? Object.fromEntries(
          Object.values(w.bases)
            .filter((b) => b.housing && b.status !== 'abandoned')
            .map((b) => [
              b.id,
              [b.housing!.rent, b.housing!.price, b.housing!.vacant],
            ]),
        )
      : undefined,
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
// Keep one cumulative snapshot per year. A new owner gets a separate row,
// so moving or losing a site never rewrites production already booked.
function recordOutput(w: World, series: Sample[], point: Sample) {
  const totals = new Map<string, OutputRow>()
  const previousDay = point.day - 30
  if (
    previousDay > START_DAY &&
    calendarYear(previousDay) === calendarYear(point.day)
  ) {
    // Commands can insert extra samples between two closings.
    const index = series.findLastIndex(
      (s) => s.day === previousDay && s.closing,
    )
    const previous = series[index]
    if (!previous?.output) return // Legacy or incomplete year.
    for (const [id, owner, body, made] of previous.output)
      totals.set([id, owner, body].join('@'), [id, owner, body, made.slice()])
    series[index] = { ...previous }
    delete series[index].output
  }
  for (const b of Object.values(w.bases)) {
    if (b.status === 'abandoned' || !b.plant) continue
    const { id, ownerId, bodyId, plant } = b
    const key = [id, ownerId, bodyId].join('@')
    const row = totals.get(key)
    if (!row) totals.set(key, [id, ownerId, bodyId, plant.made.slice()])
    else
      for (let i = 0; i < plant.made.length; i++)
        row[3][i] = (row[3][i] ?? 0) + plant.made[i]
  }
  point.output = [...totals.values()]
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
  // Keep the rolling detail separate from the raw flow used for annual totals.
  // Use each period's membership, even if a site has since changed hands.
  const regions = (point.regions = regionalSnapshot(w))
  point.regionPeriod = {}
  point.movements = {}
  recordOutput(w, series, point)
  for (const id in w.bases) {
    const b = w.bases[id]
    const v = b.demography?.recent.at(-1)
    if (v) point.movements[id] = [v[0], v[1] + v[2] + v[3], v[4], v[5]]
  }
  for (const id in regions) {
    const key = 'region:' + id
    const sum = regions[id]
    point.regionPeriod[id] = closings.at(-1)![key] = sum.slice()
    let n = 1
    for (let k = closings.length - 2; k >= 0; k--) {
      const row = closings[k][key]
      if (!row || row.length !== sum.length) break
      for (let i = 0; i < sum.length; i++) sum[i] += row[i]
      n++
    }
    for (let i = 0; i < sum.length; i++) sum[i] /= n
  }
  const year = calendarYear(w.day)
  if (year === calendarYear(w.day - 30)) return series
  // Compact only entire calendar years. Never split January from its year.
  const split = series.findIndex((s) => calendarYear(s.day) >= year - 10)
  if (split <= 0) return series
  const old = series.slice(0, split)
  const opening = old.filter((s) => s.day <= START_DAY)
  return [...opening, ...annualSeries(old, w.day), ...series.slice(split)]
}
