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
  const mask = flags[id]
  if (value === undefined) {
    if (!(mask & bit)) return
    flags[id] = mask & ~bit
  } else {
    if (mask & bit) {
      if (Object.is(values[id], value)) return
    } else flags[id] = mask | bit
    values[id] = value
  }
  group.changed = ledger.generation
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

// One caller-owned scratch row per scan. Unbound businesses already have
// this layout. Consume the result before reading the next shop or posting.
type Statement = Pick<
  Business,
  | 'profit'
  | 'losses'
  | 'earningsTrend'
  | 'turnoverTrend'
  | 'capacity'
  | 'revenue'
  | 'cost'
>
export function scratch(): Statement {
  return {
    profit: 0,
    losses: 0,
    earningsTrend: undefined,
    turnoverTrend: undefined,
    capacity: undefined,
    revenue: undefined,
    cost: undefined,
  }
}
export function read(shop: Business, out?: Statement): Readonly<Statement> {
  const row = branchRow(shop)
  if (!row) return shop
  out ??= scratch()
  const a = row.ledger.table.columns,
    i = row.id,
    flags = a.present[i]
  out.profit = a.profit[i]
  out.losses = a.losses[i]
  out.earningsTrend =
    flags & present.earningsTrend ? a.earningsTrend[i] : undefined
  out.turnoverTrend =
    flags & present.turnoverTrend ? a.turnoverTrend[i] : undefined
  out.capacity = flags & present.capacity ? a.capacity[i] : undefined
  out.revenue = flags & present.revenue ? a.revenue[i] : undefined
  out.cost = flags & present.cost ? a.cost[i] : undefined
  return out
}

// Plot allocation never needs losses, costs or either trend.
type Output = Pick<Statement, 'profit' | 'capacity' | 'revenue'>
export function readOutput(shop: Business, out?: Output): Readonly<Output> {
  const row = branchRow(shop)
  if (!row) return shop
  out ??= scratch()
  const a = row.ledger.table.columns, i = row.id, flags = a.present[i]
  out.profit = a.profit[i]
  out.capacity = flags & present.capacity ? a.capacity[i] : undefined
  out.revenue = flags & present.revenue ? a.revenue[i] : undefined
  return out
}

function smooth(previous: number | undefined, value: number) {
  return (previous ?? value) * 0.85 + value * 0.15
}

// Both trends use the same closing. Return earnings for the cash settlement.
export function updateTrends(shop: Business) {
  const row = branchRow(shop)
  if (!row) {
    shop.earningsTrend = smooth(shop.earningsTrend, shop.profit)
    shop.turnoverTrend = smooth(shop.turnoverTrend, shop.revenue ?? 0)
    return shop.profit
  }
  const a = row.ledger.table.columns,
    i = row.id,
    flags = a.present[i]
  const profit = a.profit[i],
    sales = flags & present.revenue ? a.revenue[i] : 0
  update(
    row,
    a.earningsTrend,
    present.earningsTrend,
    smooth(
      flags & present.earningsTrend ? a.earningsTrend[i] : undefined,
      profit,
    ),
  )
  update(
    row,
    a.turnoverTrend,
    present.turnoverTrend,
    smooth(
      flags & present.turnoverTrend ? a.turnoverTrend[i] : undefined,
      sales,
    ),
  )
  return profit
}

// Return pre-invoice profit for the caller's tax adjustment.
export function chargeClient(
  shop: Business,
  paid: number,
  adjustTrend: boolean,
) {
  const row = branchRow(shop)
  if (!row) {
    const profit = shop.profit
    if (adjustTrend && shop.earningsTrend != null)
      shop.earningsTrend -= 0.15 * paid
    shop.cost = (shop.cost ?? 0) + paid
    shop.profit = profit - paid
    return profit
  }
  const a = row.ledger.table.columns,
    i = row.id,
    flags = a.present[i]
  const profit = a.profit[i]
  // One invoice changes up to three columns. After the first change the
  // entire group is already ineligible for reuse until the next opening.
  const cost = (flags & present.cost ? a.cost[i] : 0) + paid
  const net = profit - paid
  const adjust = adjustTrend && (flags & present.earningsTrend) !== 0
  const earnings = adjust ? a.earningsTrend[i] - 0.15 * paid : 0
  const required = present.cost | present.profit
  if (
    row.group.changed !== row.ledger.generation &&
    ((flags & required) !== required ||
      !Object.is(cost, a.cost[i]) ||
      !Object.is(net, profit) ||
      (adjust && !Object.is(earnings, a.earningsTrend[i])))
  )
    row.group.changed = row.ledger.generation
  if (adjust) a.earningsTrend[i] = earnings
  a.cost[i] = cost
  a.profit[i] = net
  if ((flags & required) !== required) a.present[i] = flags | required
  return profit
}

export function postRevenue(shop: Business, sales: number) {
  const row = branchRow(shop)
  if (!row) {
    shop.revenue = sales
    return shop.capacity ?? 0
  }
  const a = row.ledger.table.columns
  update(row, a.revenue, present.revenue, sales)
  return a.present[row.id] & present.capacity ? a.capacity[row.id] : 0
}
