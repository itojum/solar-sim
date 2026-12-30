import type { Business } from './types'
import { branchRow, present } from './branchLedger'

// Mixed callers also receive independent firms, pooled accounts and
// pre-migration shops. Keep numeric reads monomorphic per column.
export function profit(shop: Business): number
export function profit(shop?: Business): number | undefined
export function profit(shop?: Business) {
  if (!shop) return undefined
  const row = branchRow(shop)
  if (!row) return shop.profit
  const a = row.ledger.table.columns
  return a.profit[row.id]
}
export function losses(shop: Business): number
export function losses(shop?: Business): number | undefined
export function losses(shop?: Business) {
  if (!shop) return undefined
  const row = branchRow(shop)
  if (!row) return shop.losses
  const a = row.ledger.table.columns
  return a.losses[row.id]
}
export function capacity(shop?: Business) {
  if (!shop) return undefined
  const row = branchRow(shop)
  if (!row) return shop.capacity
  const a = row.ledger.table.columns
  return a.present[row.id] & present.capacity ? a.capacity[row.id] : undefined
}
export function revenue(shop?: Business) {
  if (!shop) return undefined
  const row = branchRow(shop)
  if (!row) return shop.revenue
  const a = row.ledger.table.columns
  return a.present[row.id] & present.revenue ? a.revenue[row.id] : undefined
}
export function cost(shop?: Business) {
  if (!shop) return undefined
  const row = branchRow(shop)
  if (!row) return shop.cost
  const a = row.ledger.table.columns
  return a.present[row.id] & present.cost ? a.cost[row.id] : undefined
}
export function earningsTrend(shop?: Business) {
  if (!shop) return undefined
  const row = branchRow(shop)
  if (!row) return shop.earningsTrend
  const a = row.ledger.table.columns
  return a.present[row.id] & present.earningsTrend
    ? a.earningsTrend[row.id]
    : undefined
}
export function turnoverTrend(shop?: Business) {
  if (!shop) return undefined
  const row = branchRow(shop)
  if (!row) return shop.turnoverTrend
  const a = row.ledger.table.columns
  return a.present[row.id] & present.turnoverTrend
    ? a.turnoverTrend[row.id]
    : undefined
}

// Non-batched adjustments, including settlements outside the regional pass.
// Each group needs at most one invalidation between two opening dates.
export function write(
  shop: Business,
  key: keyof typeof present,
  value: number,
): number
export function write(
  shop: Business,
  key: keyof typeof present,
  value: number | undefined,
): number | undefined
export function write(
  shop: Business,
  key: keyof typeof present,
  value: number | undefined,
) {
  const row = branchRow(shop)
  if (!row) return ((shop as Partial<Business>)[key] = value)
  const { ledger, group, id } = row
  const a = ledger.table.columns
  const bit = present[key]
  if (value === undefined) {
    if (!(a.present[id] & bit)) return
    a.present[id] &= ~bit
  } else {
    if (
      group.changed !== ledger.generation &&
      a.present[id] & bit &&
      Object.is(a[key][id], value)
    )
      return value
    a[key][id] = value
    a.present[id] |= bit
  }
  if (group.changed !== ledger.generation) group.changed = ledger.generation
  return value
}
