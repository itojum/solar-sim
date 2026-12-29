import { relationKey } from './core'
import { stock, type Port } from './portQuotes'
import type { World } from './types'

// At most one exporter can exceed 60%. Look up only the leading offer's
// country, and share the history across both markets for this closing.
export function sourceRisk(w: World) {
  const memo = new Map<string, Map<string, number[]>>()
  return function premium(to: Port, seller: string, i: number) {
    const buyer = to.ownerId
    if (buyer === seller || stock(to, i) < 0.15 * to.plant.target[i]) return 0
    const rows = w.factions[buyer].tradeWindow
    if (!rows?.length) return 0
    let partners = memo.get(buyer)
    if (!partners) memo.set(buyer, (partners = new Map()))
    let table = partners.get(seller)
    if (!table) partners.set(seller, (table = []))
    let risk = table[i]
    if (risk === undefined) {
      let used = 0,
        imported = 0,
        supplied = 0
      for (const row of rows) {
        if (!row.volumes) continue
        used += row.used[i] ?? 0
        imported += row.incoming[i] ?? 0
        supplied += row.volumes[seller]?.[i] ?? 0
      }
      const share = imported ? supplied / imported : 0
      risk = table[i] =
        share > 0.6
          ? 0.2 * (share - 0.6) * (imported / Math.max(used, imported))
          : 0
    }
    if (!risk) return 0
    const trust = w.relations[relationKey(buyer, seller)] ?? 0
    return risk * Math.max(0, 1 - Math.max(0, trust) / 60)
  }
}
