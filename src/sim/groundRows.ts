import { defineTable, type Page } from '../storage/soa'

// A depot has one physical lot on either side of the current item. Linked
// lots never share balances even when their price and policy are identical.
const lots = defineTable({
  left: Float64Array,
  budget: Float64Array,
  cash: Float64Array,
  fundsAt: Float64Array,
})
const prices = defineTable({
  price: Float64Array,
  unit: Float64Array,
  landed: Float64Array,
  assessed: Float64Array,
  net: Float64Array,
})

// Handles move in priority queues. Their IDs do not move. Grow the column
// directory in place so every outstanding handle sees the new storage.
type Table<C> = { page: Page; columns: C }
function rows<C extends Record<string, Float64Array>>(
  schema: {
    allocate(size: number): Table<C>
    grow(table: Table<C>, capacity: number): Table<C>
  },
  capacity: number,
) {
  let size = 0
  const table = schema.allocate(capacity)
  const { columns } = table
  return () => {
    if (size === table.page.capacity) {
      const next = schema.grow(table, Math.max(1, size * 2))
      table.page = next.page
      Object.assign(columns, next.columns)
    }
    return { columns, id: size++ }
  }
}
export const lotRows = (capacity = 32) => rows(lots, capacity)
export const priceRows = (capacity = 32) => rows(prices, capacity)
export type LotRow = ReturnType<ReturnType<typeof lotRows>>
export type PriceRow = ReturnType<ReturnType<typeof priceRows>>
