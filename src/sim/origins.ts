import { products } from './products'
import type { Base, World } from './types'

// Which countries made the goods in a base's store, by product. Shares are
// kept by the ID of the producer, followed by '>' and the seller if the goods
// were bought from a third country. '' is stock from before the record began.
// The record is only shown to the user and never read by the simulation.
export type Mix = Record<string, number>
export type Origins = { stock: number[]; mix: Mix[] }

const least = 0.0005

// Opening stock and the first delivery start with an empty pool. Only
// subsequent lots need a lookup of the previous amount for each producer.
function blend(share: Mix | undefined, quantity: number, pool?: Mix): Mix {
  const result: Mix = pool ?? {}
  if (!(quantity > 0)) return result
  let sum = 0
  for (const id in share) sum += share[id]
  if (!(sum > 0)) result[''] = (result[''] ?? 0) + quantity
  else if (!pool)
    for (const id in share) result[id] = (quantity * share[id]) / sum
  else
    for (const id in share)
      result[id] = (result[id] ?? 0) + (quantity * share[id]) / sum
  return result
}

// Crossing a border, goods take on the seller as the country they came through.
// Only the last one is kept, so the number of entries stays small.
function resold(mix: Mix | undefined, seller: string) {
  const next: Mix = {}
  for (const key in mix) {
    const separator = key.indexOf('>')
    const maker = separator < 0 ? key : key.slice(0, separator)
    const id = !maker || maker === seller ? maker : maker + '>' + seller
    next[id] = (next[id] ?? 0) + mix[key]
  }
  return next
}

// The pool is private to this closing. Once all deliveries have been
// applied it can become the saved mix without copying its dynamic keys.
function shares(pool: Mix): Mix {
  let sum = 0
  for (const id in pool) sum += pool[id]
  for (const id in pool) {
    const share = Math.round((1e4 * pool[id]) / sum) / 1e4
    if (share >= least) pool[id] = share
    else delete pool[id]
  }
  return pool
}

// Freeze the origin mix at loading. A voyage can outlive the source stock
// or even the country that sold it. Do not mutate the port's saved record.
export function departureMix(b: Base, item: number): Mix | undefined {
  const p = b.plant
  if (!p) return
  const old = p.origins
  const before =
    old?.stock[item] ?? Math.max(0, p.stock[item] + p.used[item] - p.made[item])
  const made = p.made[item]
  if (!(made > 0)) return old?.mix[item] ? { ...old.mix[item] } : {}
  const pool = blend(old?.mix[item], before)
  pool[b.ownerId] = (pool[b.ownerId] ?? 0) + made
  return shares(pool)
}

// Called once per closing, before the invoices of the period are cleared.
// Goods of one kind mix in the store: what was there, what the base made and
// what arrived. Deliveries carry the mix of the port that sent them, so a
// reseller does not count as the producer.
export function traceOrigins(w: World) {
  type Pools = (Mix | undefined)[]
  const pools = new Map<string, Pools>()
  for (const id in w.bases) {
    const b = w.bases[id],
      p = b.plant
    if (!p || b.status === 'abandoned') continue
    const old = p.origins
    pools.set(
      id,
      products.map((_, i) => {
        // Without a record, today's stock is of unknown origin.
        const before = old
          ? old.stock[i]
          : Math.max(0, p.stock[i] + p.used[i] - p.made[i])
        const made = p.made[i]
        // No quantity to blend. Keep the old shares unless a delivery arrives.
        if (!(before > 0 || made > 0)) return
        const pool = blend(old?.mix[i], before)
        if (made > 0) pool[b.ownerId] = (pool[b.ownerId] ?? 0) + made
        return pool
      }),
    )
  }
  // Freeze all outbound mixes before applying any imports. A cross-border
  // sale already gets its own copy when the seller is recorded.
  const arrivals: [Pools, number, Mix | undefined, number][] = []
  for (const d of w.unposted ?? []) {
    const to = pools.get(d.to)
    if (!to || !(d.quantity > 0) || d.from === d.to || !products[d.item])
      continue
    const pool = pools.get(d.from)?.[d.item]
    const mix =
      d.origins ?? pool ?? w.bases[d.from]?.plant?.origins?.mix[d.item]
    const sent =
      d.seller !== d.buyer ? resold(mix, d.seller) : pool ? { ...pool } : mix
    arrivals.push([to, d.item, sent, d.quantity])
  }
  for (const [to, item, from, quantity] of arrivals)
    to[item] = blend(from, quantity, to[item])
  for (const [id, pool] of pools) {
    const p = w.bases[id].plant!
    const last = p.origins?.mix
    p.origins = {
      stock: p.stock.map((n) => Math.max(0, n)),
      // An empty store keeps the last mix for what is used later.
      mix: pool.map((x, i) => (x ? shares(x) : (last?.[i] ?? {}))),
    }
  }
}

// Splits the consumption of some bases by the country that made the goods, and
// names the countries that resold them. A merged country counts as its
// successor.
export function consumedFrom(w: World, bases: readonly Base[], item: number) {
  const now = (id: string) => {
    while (w.factions[id]?.mergedInto) id = w.factions[id].mergedInto!
    return id
  }
  const makers: Record<string, { qty: number; via: Mix }> = {}
  let total = 0,
    unknown = 0
  for (const b of bases) {
    const used = b.plant?.used[item] ?? 0
    if (b.status === 'abandoned' || !(used > 0) || !Number.isFinite(used))
      continue
    total += used
    const made = blend(b.plant!.origins?.mix[item], used)
    for (const key in made) {
      const [maker, seller] = key.split('>').map(now)
      if (!w.factions[maker]) {
        unknown += made[key]
        continue
      }
      const row = (makers[maker] ??= { qty: 0, via: {} })
      row.qty += made[key]
      if (w.factions[seller] && seller !== maker && seller !== b.ownerId)
        row.via[seller] = (row.via[seller] ?? 0) + made[key]
    }
  }
  const rows = Object.entries(makers)
    .map(([id, { qty, via }]) => ({
      f: w.factions[id],
      qty,
      share: qty / total,
      via: Object.entries(via)
        .map(([seller, qty]) => ({ f: w.factions[seller], qty }))
        .sort((a, b) => b.qty - a.qty),
    }))
    .sort((a, b) => b.qty - a.qty)
  return { total, unknown, rows }
}
