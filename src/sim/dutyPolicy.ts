import type { Deal } from './accounts'
import { engine as wasm } from '../wasm/engine'
import { numericRow } from './numericRows'
import { baseIndex } from './baseIndex'
import { openRelief } from './regionalPolicy'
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
export function openTradePeriod(w: World, owners: readonly Faction[]) {
  if (w.day <= START_DAY || (w.day - START_DAY) % 30) return
  const relief = openRelief(w)
  const rows: Record<string, TradePeriod> = Object.create(null)
  for (const f of owners) {
    const a = f.accounts
    if (!a || f.mergedInto) continue
    const n = a.incoming.length
    rows[f.id] = {
      day: w.day,
      suppliers: {},
      balance: 0,
      gdp: 0,
      incoming: numericRow(n),
      made: numericRow(n),
      used: numericRow(n),
    }
  }
  const post = (d: Deal, foreign = d.seller !== d.buyer) => {
    if (!foreign) {
      relief?.domestic(d)
      return
    }
    if (d.quantity <= 0) return
    const row = rows[d.buyer]
    if (!row) return
    row.incoming[d.item] += d.quantity
    const volumes = ((row.volumes ??= {})[d.seller] ??= {})
    volumes[d.item] = (volumes[d.item] ?? 0) + d.quantity
    const basket = ((row.suppliers ??= {})[d.seller] ??= {})
    basket[d.item] = (basket[d.item] ?? 0) + d.value
  }
  // Margins and CPI must close before subsidy payments and the monthly snapshot.
  const finish = () => {
    relief?.finish()
    for (const f of owners) {
      const row = rows[f.id]
      if (!row) continue
      const a = f.accounts!
      row.balance = ((a.exports - a.imports) * 30) / YEAR
      row.gdp = (a.gdp * 30) / YEAR
      const window = (f.tradeWindow ??= [])
      if (window.at(-1)?.day === w.day) window.pop()
      if (window.length >= 12) window.shift()
      window.push(row)
    }
  }
  return { rows, post, finish }
}

// Also used when the Wasm world has already posted domestic and trade entries.
export function collectTradePeriod(w: World) {
  const period = openTradePeriod(w, Object.values(w.factions))
  if (!period) return
  const { rows } = period
  for (const b of baseIndex(w).all) {
    const p = b.plant,
      row = rows[b.ownerId]
    if (!row || !p || b.status === 'abandoned') continue
    for (let i = 0; i < row.made.length; i++) {
      row.made[i] += p.made[i]
      row.used[i] += p.used[i]
    }
  }
  for (const d of w.unposted ?? []) period.post(d)
  period.finish()
}

// One pass over all sites per review, regardless of the number of states.
export function nationalCapacity(w: World) {
  const result: Record<string, number[]> = {}
  for (const b of baseIndex(w).all) {
    if (b.status === 'abandoned' || b.blockade || !b.plant) continue
    const available = b.plant.available ?? b.plant.made
    const total = (result[b.ownerId] ??= numericRow(available.length))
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
  const blank = () => numericRow(rows[0].made.length)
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
    for (let j = 0; j < periods; j++) {
      const row = rows[j]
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
