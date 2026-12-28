import { relationKey } from './core'
import { stock, type Port } from './portQuotes'
import type { World } from './types'

// Built only for contested spot orders. Each country/item's history is
// reduced once in a clearing, never once per pair or per simulated day.
export function sourceRisk(w: World) {
  const memo = new Map<
    string,
    Map<number, { owner: string; share: number; exposure: number }>
  >()
  return function premium(to: Port, seller: string, i: number) {
    const buyer = to.ownerId
    if (buyer === seller || stock(to, i) < 0.15 * to.plant.target[i]) return 0
    const rows = w.factions[buyer].tradeWindow
    if (!rows?.length) return 0
    let country = memo.get(buyer)
    if (!country) memo.set(buyer, (country = new Map()))
    let risk = country.get(i)
    if (!risk) {
      const totals: Record<string, number> = {}
      let used = 0,
        imported = 0,
        top = 0,
        owner = ''
      for (const row of rows) {
        if (!row.volumes) continue
        used += row.used[i] ?? 0
        imported += row.incoming[i] ?? 0
        for (const id in row.volumes) {
          const n = row.volumes[id][i]
          if (!n) continue
          const total = (totals[id] = (totals[id] ?? 0) + n)
          if (total > top) {
            owner = id
            top = total
          }
        }
      }
      risk = {
        owner,
        share: imported ? top / imported : 0,
        exposure: imported ? imported / Math.max(used, imported) : 0,
      }
      country.set(i, risk)
    }
    if (seller !== risk.owner || risk.share <= 0.6) return 0
    const trust = w.relations[relationKey(buyer, seller)] ?? 0
    return (
      0.2 *
      (risk.share - 0.6) *
      risk.exposure *
      Math.max(0, 1 - Math.max(0, trust) / 60)
    )
  }
}
