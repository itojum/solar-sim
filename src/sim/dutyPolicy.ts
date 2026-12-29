import { engine as wasm } from '../wasm/engine'
import { settleRelief } from './regionalPolicy'
import { START_DAY, YEAR } from './core'
import type { Faction, World } from './types'

export type TradePeriod = {
  day: number
  balance: number
  gdp: number
  volumes?: Record<string, Record<number, number>>
  suppliers?: Record<string, Record<number, number>>
  incoming: number[]
  made: number[]
  used: number[]
}
export type DutyReview = {
  day: number
  periods: number
  balance: number
  gdp: number
  dependency: number[]
  capacity: number[]
  demand: number[]
  adjustment: number[]
}

// Capture delivered quantities before the uncapped settlement journal is cleared.
// Ledger flows are annualized, whereas plant and shipment units are per closing.
export function collectTradePeriod(w: World) {
  if (w.day <= START_DAY || (w.day - START_DAY) % 30) return
  settleRelief(w)
  const rows: Record<string, TradePeriod> = {}
  for (const f of Object.values(w.factions)) {
    const a = f.accounts
    if (!a || f.mergedInto) continue
    const window = (f.tradeWindow ??= [])
    if (window.at(-1)?.day === w.day) window.pop()
    if (window.length >= 12) window.shift()
    const blank = () => new Array<number>(a.incoming.length).fill(0)
    const row = {
      day: w.day,
      suppliers: {},
      balance: ((a.exports - a.imports) * 30) / YEAR,
      gdp: (a.gdp * 30) / YEAR,
      incoming: blank(),
      made: blank(),
      used: blank(),
    }
    rows[f.id] = row
    window.push(row)
  }
  for (const b of Object.values(w.bases)) {
    const p = b.plant,
      row = rows[b.ownerId]
    if (!row || !p || b.status === 'abandoned') continue
    for (let i = 0; i < row.made.length; i++) {
      row.made[i] += p.made[i]
      row.used[i] += p.used[i]
    }
  }
  for (const d of w.unposted ?? []) {
    if (d.seller === d.buyer || d.quantity <= 0 || !rows[d.buyer]) continue
    const row = rows[d.buyer]
    row.incoming[d.item] += d.quantity
    const volumes = ((row.volumes ??= {})[d.seller] ??= {})
    volumes[d.item] = (volumes[d.item] ?? 0) + d.quantity
    const basket = ((row.suppliers ??= {})[d.seller] ??= {})
    basket[d.item] = (basket[d.item] ?? 0) + d.value
  }
}

// One pass over all sites per review, regardless of the number of states.
export function nationalCapacity(w: World) {
  const result: Record<string, number[]> = {}
  for (const b of Object.values(w.bases)) {
    if (b.status === 'abandoned' || b.blockade || !b.plant) continue
    const available = b.plant.available ?? b.plant.made
    const total = (result[b.ownerId] ??= new Array<number>(
      available.length,
    ).fill(0))
    for (let i = 0; i < total.length; i++) total[i] += available[i]
  }
  return result
}
export function assessDuties(
  w: World,
  f: Faction,
  available: number[] | undefined,
  standard: (f: Faction, i: number) => number,
  limit: (i: number) => number,
) {
  const rows = f.tradeWindow
  if (!rows?.length || f.duties?.day === w.day) return
  const batch = wasm?.world ? ([] as number[]) : undefined
  const periods = rows.length
  const blank = () => new Array<number>(rows[0].made.length).fill(0)
  const capacity = available ?? blank(),
    demand = blank(),
    dependency = blank(),
    adjustment = blank()
  let balance = 0,
    gdp = 0
  for (const row of rows) {
    balance += row.balance
    gdp += row.gdp
  }
  // A deficit exerts continuous pressure, saturating at 8% of period GDP.
  const pressure =
    balance >= 0 ? 0 : gdp > 0 ? Math.min(1, -balance / (0.08 * gdp)) : 1
  for (let i = 0; i < capacity.length; i++) {
    let imports = 0,
      made = 0
    for (const row of rows) {
      imports += row.incoming[i]
      made += row.made[i]
      demand[i] += row.used[i]
    }
    dependency[i] = imports > 0 ? imports / (imports + made) : 0
    demand[i] /= periods
    imports /= periods
    made /= periods
    const base = standard(f, i)
    if (batch) {
      batch.push(
        balance,
        gdp,
        dependency[i],
        demand[i],
        imports,
        made,
        capacity[i],
        base,
        w.regionalPolicy?.byOwner[f.id]?.shortage[i] ?? 0,
        f.duties?.adjustment[i] ?? 0,
        limit(i),
      )
      continue
    }
    // Reserve current output and cover unmet consumption before assigning spare
    // capacity to import substitution. Avoid taxing unavailable essentials.
    const need = Math.max(demand[i], imports)
    const spare = Math.max(0, capacity[i] - Math.max(made, need - imports))
    const replaceable = imports > 0 ? Math.min(1, spare / imports) : 0
    const shortage = need > 0 ? Math.max(0, 1 - capacity[i] / need) : 0
    // Installed capacity can hide a shortage when output was sold abroad.
    // A shortage also warrants opening a first import route.
    const unmet = w.regionalPolicy?.byOwner[f.id]?.shortage[i] ?? 0
    const target = Math.min(
      dependency[i] * (0.2 * pressure * replaceable - 0.85 * base * shortage),
      unmet > 0 ? -0.85 * base * unmet : Infinity,
    )
    const previous = f.duties?.adjustment[i] ?? 0
    const next = Math.max(previous - 0.03, Math.min(previous + 0.03, target))
    adjustment[i] = Math.max(-base, Math.min(limit(i) - base, next))
  }
  if (batch?.length) {
    const values = wasm!.world!.run(5, batch, capacity.length)
    for (let i = 0; i < capacity.length; i++) adjustment[i] = values[i]
  }
  f.duties = {
    day: w.day,
    periods,
    balance,
    gdp,
    dependency,
    capacity,
    demand,
    adjustment,
  }
}

// Review every eligible country in one ledger. Keep sites in enumeration
// order and periods in settlement order for identical floating point totals.
export function reviewDuties(
  live: ReturnType<typeof import('../wasm/live').liveWorld>,
  w: World,
  members: Faction[],
  standard: (f: Faction, i: number) => number,
  ceiling: number,
) {
  const capacity = new Map<string, number[][]>()
  for (const b of Object.values(w.bases)) {
    if (b.status === 'abandoned' || b.blockade || !b.plant) continue
    let sites = capacity.get(b.ownerId)
    if (!sites) capacity.set(b.ownerId, (sites = []))
    sites.push(b.plant.available ?? b.plant.made)
  }
  const reviews: {
    f: Faction
    rows: TradePeriod[]
    n: number
    sites: number[][]
    start: number
  }[] = []
  let words = 0
  for (const f of members) {
    const rows = f.tradeWindow
    if (!rows?.length || f.duties?.day === w.day) continue
    const n = rows[0].made.length
    const sites = capacity.get(f.id) ?? []
    reviews.push({ f, rows, n, sites, start: words })
    words += 6 + n * 9 + rows.length * (2 + 3 * n) + sites.length * n
  }
  if (!words) return
  const data = live.ledger(105, words, (d) => {
    let k = 0
    for (const { f, rows, n, sites } of reviews) {
      d[k] = n
      d[k + 1] = rows.length
      d[k + 2] = sites.length
      d[k + 5] = ceiling
      k += 6
      const unmet = w.regionalPolicy?.byOwner[f.id]?.shortage
      for (let i = 0; i < n; i++) {
        d[k] = standard(f, i)
        d[k + 1] = unmet?.[i] ?? 0
        d[k + 2] = f.duties?.adjustment[i] ?? 0
        k += 9
      }
      for (const row of rows) {
        d[k++] = row.balance
        d[k++] = row.gdp
        for (const values of [row.incoming, row.made, row.used]) {
          d.set(values, k)
          k += n
        }
      }
      for (const values of sites) {
        d.set(values, k)
        k += n
      }
    }
  })
  for (const { f, rows, n, start } of reviews) {
    const column = (offset: number) =>
      Array.from({ length: n }, (_, i) => data[start + 6 + 9 * i + offset])
    f.duties = {
      day: w.day,
      periods: rows.length,
      balance: data[start + 3],
      gdp: data[start + 4],
      dependency: column(7),
      capacity: column(3),
      demand: column(6),
      adjustment: column(8),
    }
  }
}
