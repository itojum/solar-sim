import { products } from './products'
import { relationKey } from './core'
import { stock, type Port } from './portQuotes'
import type { World } from './types'
import type { TradePeriod } from './dutyPolicy'

// Most sellers never reach the head of a bid queue. Build only the
// requested cells. All sellers share the buyer's denominators per item.
function concentration() {
  return {
    used: new Float64Array(products.length),
    imported: new Float64Array(products.length).fill(NaN),
    sellers: new Map<string, Float64Array>(),
  }
}

function exposure(cache: ReturnType<typeof concentration>, rows: TradePeriod[], seller: string, i: number) {
  let risks = cache.sellers.get(seller)
  if (!risks) cache.sellers.set(seller, risks = new Float64Array(products.length).fill(NaN))
  if (!Number.isNaN(risks[i])) return risks[i]
  let supplied = 0
  if (Number.isNaN(cache.imported[i])) {
    let used = 0, imported = 0
    for (const row of rows) {
      if (!row.volumes) continue
      used += row.used[i] ?? 0
      imported += row.incoming[i] ?? 0
      supplied += row.volumes[seller]?.[i] ?? 0
    }
    cache.used[i] = used
    cache.imported[i] = imported
  } else {
    for (const row of rows) supplied += row.volumes?.[seller]?.[i] ?? 0
  }
  const imported = cache.imported[i]
  const share = imported ? supplied / imported : 0
  return risks[i] = share > 0.6
    ? 0.2 * (share - 0.6) * (imported / Math.max(cache.used[i], imported))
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
    if (!partners) memo.set(buyer, (partners = concentration()))
    const risk = exposure(partners, rows, seller, i)
    if (!risk) return 0
    const trust = w.relations[relationKey(buyer, seller)] ?? 0
    return risk * Math.max(0, 1 - Math.max(0, trust) / 60)
  }
}
