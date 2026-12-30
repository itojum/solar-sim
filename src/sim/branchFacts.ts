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

// Plain businesses keep ordinary named stores. A single numeric routine
// handles changed columns without indexing either object by a string.
type Row = NonNullable<ReturnType<typeof branchRow>>
function update(
  row: Row,
  values: Float64Array,
  bit: number,
  value: number | undefined,
) {
  const { ledger, group, id } = row
  const flags = ledger.table.columns.present
  if (value === undefined) {
    if (!(flags[id] & bit)) return
    flags[id] &= ~bit
  } else {
    if (
      group.changed !== ledger.generation &&
      flags[id] & bit &&
      Object.is(values[id], value)
    )
      return
    values[id] = value
    flags[id] |= bit
  }
  if (group.changed !== ledger.generation) group.changed = ledger.generation
}

export function setProfit(shop: Business, value: number) {
  const row = branchRow(shop)
  if (row) update(row, row.ledger.table.columns.profit, present.profit, value)
  else shop.profit = value
  return value
}

export function setLosses(shop: Business, value: number) {
  const row = branchRow(shop)
  if (row) update(row, row.ledger.table.columns.losses, present.losses, value)
  else shop.losses = value
  return value
}

export function setRevenue(shop: Business, value: number | undefined) {
  const row = branchRow(shop)
  if (row) update(row, row.ledger.table.columns.revenue, present.revenue, value)
  else shop.revenue = value
  return value
}

export function setCapacity(shop: Business, value: number) {
  const row = branchRow(shop)
  if (row)
    update(row, row.ledger.table.columns.capacity, present.capacity, value)
  else shop.capacity = value
  return value
}

export function setCost(shop: Business, value: number) {
  const row = branchRow(shop)
  if (row) update(row, row.ledger.table.columns.cost, present.cost, value)
  else shop.cost = value
  return value
}

export function setEarningsTrend(shop: Business, value: number | undefined) {
  const row = branchRow(shop)
  if (row)
    update(
      row,
      row.ledger.table.columns.earningsTrend,
      present.earningsTrend,
      value,
    )
  else shop.earningsTrend = value
  return value
}

export function setTurnoverTrend(shop: Business, value: number | undefined) {
  const row = branchRow(shop)
  if (row)
    update(
      row,
      row.ledger.table.columns.turnoverTrend,
      present.turnoverTrend,
      value,
    )
  else shop.turnoverTrend = value
  return value
}
