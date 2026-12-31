import { defineTable } from '../storage/soa'
import type { Deal } from './accounts'
import { regionalBooks } from './regionalBooks'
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
  incoming: number[] | Float64Array
  made: number[] | Float64Array
  used: number[] | Float64Array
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

const quantities = defineTable({
  incoming: Float64Array,
  made: Float64Array,
  used: Float64Array,
})
type Quantities = {
  incoming: Float64Array
  made: Float64Array
  used: Float64Array
}
type TradeRows = Record<string, TradePeriod>

// The twelve published slots stay in chronological order for readers. Rotate
// the evicted columns into the next closing, never overwrite a visible row.
// Keying the spare by the window isolates reloads and country mergers.
const spare = new WeakMap<TradePeriod[], Quantities>()
function tradeColumns(f: Faction, size: number) {
  if (!regionalBooks) {
    const blank = () => new Array<number>(size).fill(0)
    return { incoming: blank(), made: blank(), used: blank() }
  }
  const rows = f.tradeWindow
  const slot = rows && spare.get(rows)
  if (!rows || !slot || slot.made.length !== size)
    return quantities.allocate(size).columns
  spare.delete(rows)
  slot.incoming.fill(0)
  slot.made.fill(0)
  slot.used.fill(0)
  return slot
}

export function beginTradePeriod(w: World) {
  if (w.day <= START_DAY || (w.day - START_DAY) % 30) return
  const rows: TradeRows = {}
  for (const f of Object.values(w.factions)) {
    if (!f.accounts || f.mergedInto) continue
    const { incoming, made, used } = tradeColumns(f, f.accounts.incoming.length)
    rows[f.id] = {
      day: w.day,
      suppliers: {},
      balance: 0,
      gdp: 0,
      incoming,
      made,
      used,
    }
  }
  return rows
}

// International receipts only. Ledger values are annualized elsewhere.
export function recordDelivery(row: TradePeriod | undefined, d: Deal) {
  if (!row || d.quantity <= 0) return
  row.incoming[d.item] += d.quantity
  const volumes = ((row.volumes ??= {})[d.seller] ??= {})
  volumes[d.item] = (volumes[d.item] ?? 0) + d.quantity
  const basket = ((row.suppliers ??= {})[d.seller] ??= {})
  basket[d.item] = (basket[d.item] ?? 0) + d.value
}

export function finishTradePeriod(
  w: World,
  rows: TradeRows,
  hasFreight = true,
) {
  settleRelief(w, hasFreight)
  for (const id in rows) {
    const f = w.factions[id]
    const a = f.accounts!
    const row = rows[id]
    row.balance = ((a.exports - a.imports) * 30) / YEAR
    row.gdp = (a.gdp * 30) / YEAR
    const window = (f.tradeWindow ??= [])
    const old =
      window.at(-1)?.day === w.day
        ? window.pop()
        : window.length >= 12
          ? window.shift()
          : undefined
    if (
      old &&
      old.incoming instanceof Float64Array &&
      old.made instanceof Float64Array &&
      old.used instanceof Float64Array
    )
      spare.set(window, {
        incoming: old.incoming,
        made: old.made,
        used: old.used,
      })
    window.push(row)
  }
}

// Standalone and Wasm closings don't visit each receipt in TypeScript.
export function collectTradePeriod(w: World) {
  const rows = beginTradePeriod(w)
  if (!rows) return
  for (const b of Object.values(w.bases)) {
    const p = b.plant,
      row = rows[b.ownerId]
    if (!row || !p || b.status === 'abandoned') continue
    for (let i = 0; i < row.made.length; i++) {
      row.made[i] += p.made[i]
      row.used[i] += p.used[i]
    }
  }
  for (const d of w.unposted ?? [])
    if (d.seller !== d.buyer) recordDelivery(rows[d.buyer], d)
  finishTradePeriod(w, rows)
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
    // Reuse the output arrays as scratch until all periods have been read.
    for (let i = 0; i < capacity.length; i++) {
      dependency[i] += row.incoming[i]
      adjustment[i] += row.made[i]
      demand[i] += row.used[i]
    }
  }
  // A deficit exerts continuous pressure, saturating at 8% of period GDP.
  const pressure =
    balance >= 0 ? 0 : gdp > 0 ? Math.min(1, -balance / (0.08 * gdp)) : 1
  for (let i = 0; i < capacity.length; i++) {
    let imports = dependency[i],
      made = adjustment[i]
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
