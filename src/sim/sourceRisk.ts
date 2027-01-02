import { products } from './products'
import { relationKey } from './core'
import { stock, type Port } from './portQuotes'
import { knownRow, packTrade, rowCount } from './tradeRows'
import type { World } from './types'
import type { TradePeriod } from './dutyPolicy'

// Add up every partner of one importer in a single pass over its closed
// periods. Each cell still sums its periods in chronological order.
function concentration(rows: TradePeriod[]) {
  const size = products.length
  const used = new Float64Array(size), imported = new Float64Array(size)
  const tables = []
  for (const row of rows) {
    if (!row.volumes) continue
    tables.push(packTrade(row.volumes))
    for (let i = 0; i < size; i++) {
      used[i] += row.used[i] ?? 0
      imported[i] += row.incoming[i] ?? 0
    }
  }
  const supplied = new Float64Array(rowCount() * size)
  for (const { rows: partners, ends, items, values } of tables)
    for (let j = 0, k = 0; j < partners.length; j++) {
      const start = partners[j] * size
      for (; k < ends[j]; k++) supplied[start + items[k]] += values[k]
    }
  return { used, imported, supplied }
}

function exposure(book: ReturnType<typeof concentration>, seller: string, i: number) {
  const row = knownRow(seller), imported = book.imported[i]
  if (row === undefined || !imported) return 0
  // A seller numbered after this book was added up has no row in it.
  const share = (book.supplied[row * products.length + i] ?? 0) / imported
  return share > 0.6
    ? 0.2 * (share - 0.6) * (imported / Math.max(book.used[i], imported))
    : 0
}

export function sourceRisk(w: World) {
  const memo = new Map<string, ReturnType<typeof concentration>>()
  return function premium(to: Port, seller: string, i: number) {
    const buyer = to.ownerId
    if (buyer === seller || stock(to, i) < 0.15 * to.plant.target[i]) return 0
    const rows = w.factions[buyer].tradeWindow
    if (!rows?.length) return 0
    let partners = memo.get(buyer)
    if (!partners) memo.set(buyer, (partners = concentration(rows)))
    const risk = exposure(partners, seller, i)
    if (!risk) return 0
    const trust = w.relations[relationKey(buyer, seller)] ?? 0
    return risk * Math.max(0, 1 - Math.max(0, trust) / 60)
  }
}
