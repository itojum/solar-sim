import { engine } from '../wasm/engine'
import type { liveWorld } from '../wasm/live'
import { products } from './products'
import { relationKey } from './core'
import { stock, type Port } from './portQuotes'
import type { World } from './types'
import type { TradePeriod } from './dutyPolicy'

// At most one exporter can exceed 60%. Look up only the leading offer's
// country, and share the history across both markets for this closing.
export function sourceRisk(w: World) {
  if (engine?.world) return riskBook(w, engine.world)
  const memo = new Map<string, Map<string, number[]>>()
  return function premium(to: Port, seller: string, i: number) {
    const buyer = to.ownerId
    if (buyer === seller || stock(to, i) < 0.15 * to.plant.target[i]) return 0
    // At 60 the multiplier is exactly zero, regardless of trade history.
    // Check the live relationship on every quote, never cache this waiver.
    const trust = w.relations[relationKey(buyer, seller)] ?? 0
    if (trust >= 60) return 0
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
    return risk * Math.max(0, 1 - Math.max(0, trust) / 60)
  }
}

type Live = ReturnType<typeof liveWorld>
type Market = Map<string, Map<string, Pair>>
type Pair = {
  key: string
  trust: number
  items: number[]
  slots: number[]
  exposure: number[]
  premium: number[]
}

function snapshot(w: World, live: Live) {
  const markets: Market = new Map()
  const goods = products.length
  const batches: {
    periods: TradePeriod[]
    deliveries: number[]
    count: number
    partners: Map<string, Pair>
  }[] = []
  let words = 1
  for (const buyer in w.factions) {
    const periods = w.factions[buyer].tradeWindow?.filter((p) => p.volumes)
    if (!periods?.length) continue
    const partners = new Map<string, Pair>()
    const deliveries: number[] = []
    let count = 0
    for (const p of periods) {
      for (const seller in p.volumes) {
        if (buyer === seller) continue
        const basket = p.volumes[seller]
        let pair = partners.get(seller)
        if (!pair) {
          const key = relationKey(buyer, seller)
          pair = {
            key,
            trust: w.relations[key] ?? 0,
            items: [],
            slots: [],
            exposure: [],
            premium: [],
          }
          partners.set(seller, pair)
        }
        for (const key in basket) {
          const item = Number(key)
          if (!Number.isInteger(item) || item < 0 || item >= goods) continue
          if (pair.slots[item] === undefined) {
            pair.slots[item] = count++
            pair.items.push(item)
          }
          deliveries.push(pair.slots[item], basket[item])
        }
      }
    }
    if (!count) continue
    markets.set(buyer, partners)
    batches.push({ periods, deliveries, count, partners })
    words +=
      3 + 2 * goods * (1 + periods.length) + 4 * count + deliveries.length
  }
  if (!markets.size) return markets
  const data = live.ledger(239, words, (d) => {
    d[0] = goods
    let k = 1
    for (const { periods, deliveries, count, partners } of batches) {
      d[k++] = periods.length
      d[k++] = count
      d[k++] = deliveries.length / 2
      k += 2 * goods
      for (const p of periods) {
        for (let i = 0; i < goods; i++) d[k++] = p.used[i] ?? 0
        for (let i = 0; i < goods; i++) d[k++] = p.incoming[i] ?? 0
      }
      for (const pair of partners.values())
        for (const i of pair.items) {
          const offset = k + 4 * pair.slots[i]
          pair.slots[i] = offset
          d[offset] = i
          d[offset + 1] = pair.trust
        }
      k += 4 * count
      d.set(deliveries, k)
      k += deliveries.length
    }
  })
  for (const partners of markets.values())
    for (const pair of partners.values())
      for (const i of pair.items) {
        pair.exposure[i] = data[pair.slots[i] + 2]
        pair.premium[i] = data[pair.slots[i] + 3]
      }
  return markets
}

// Ground and orbital auctions share the same closure. Read the actual
// stock on every bid because earlier sales can trigger the emergency waiver.
function riskBook(w: World, live: Live) {
  let markets: Market | undefined
  return function premium(to: Port, seller: string, i: number) {
    if (to.ownerId === seller || stock(to, i) < 0.15 * to.plant.target[i])
      return 0
    const pair = (markets ??= snapshot(w, live)).get(to.ownerId)?.get(seller)
    if (!pair?.exposure[i]) return 0
    const trust = w.relations[pair.key] ?? 0
    if (trust !== pair.trust) {
      const out = live.ledger(239, 1 + 3 * pair.items.length, (d) => {
        d[0] = 0
        for (const [j, item] of pair.items.entries()) {
          d[1 + 3 * j] = pair.exposure[item]
          d[2 + 3 * j] = trust
        }
      })
      for (const [j, item] of pair.items.entries())
        pair.premium[item] = out[3 + 3 * j]
      pair.trust = trust
    }
    return pair.premium[i]
  }
}
