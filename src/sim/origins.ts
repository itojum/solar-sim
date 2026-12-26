import { products } from './products'
import type { Base, World } from './types'

// Which countries made the goods in a base's store, by product. Shares are
// kept by country ID; '' is stock from before the record began. The record is
// only shown to the user and never read by the simulation.
export type Mix = Record<string, number>
export type Origins = { stock: number[]; mix: Mix[] }

const least = 0.0005

function add(pool: Mix, share: Mix | undefined, quantity: number) {
  if (!(quantity > 0)) return
  let sum = 0
  for (const id in share) sum += share[id]
  if (!(sum > 0)) pool[''] = (pool[''] ?? 0) + quantity
  else
    for (const id in share)
      pool[id] = (pool[id] ?? 0) + (quantity * share[id]) / sum
}

function shares(pool: Mix): Mix {
  let sum = 0
  for (const id in pool) sum += pool[id]
  const mix: Mix = {}
  for (const id in pool) {
    const share = Math.round((1e4 * pool[id]) / sum) / 1e4
    if (share >= least) mix[id] = share
  }
  return mix
}

// Called once per closing, before the invoices of the period are cleared.
// Goods of one kind mix in the store: what was there, what the base made and
// what arrived. Deliveries carry the mix of the port that sent them, so a
// reseller does not count as the producer.
export function traceOrigins(w: World) {
  const pools = new Map<string, Mix[]>()
  for (const id in w.bases) {
    const b = w.bases[id],
      p = b.plant
    if (!p || b.status === 'abandoned') continue
    const old = p.origins
    pools.set(
      id,
      products.map((_, i) => {
        const pool: Mix = {}
        // Without a record, today's stock is of unknown origin.
        const before = old
          ? old.stock[i]
          : Math.max(0, p.stock[i] + p.used[i] - p.made[i])
        add(pool, old?.mix[i], before)
        add(pool, { [b.ownerId]: 1 }, p.made[i])
        return pool
      }),
    )
  }
  const arrivals: [Mix, Mix | undefined, number][] = []
  for (const d of w.unposted ?? []) {
    const to = pools.get(d.to)?.[d.item]
    if (!to || !(d.quantity > 0) || d.from === d.to) continue
    const pool = pools.get(d.from)?.[d.item]
    const from = pool && Object.keys(pool).length ? { ...pool } : undefined
    arrivals.push([
      to,
      from ?? w.bases[d.from]?.plant?.origins?.mix[d.item],
      d.quantity,
    ])
  }
  for (const [to, from, quantity] of arrivals) add(to, from, quantity)
  for (const [id, pool] of pools) {
    const p = w.bases[id].plant!
    const last = p.origins?.mix
    p.origins = {
      stock: p.stock.map((n) => Math.max(0, n)),
      // An empty store keeps the last mix for what is used later.
      mix: pool.map((x, i) =>
        Object.keys(x).length ? shares(x) : (last?.[i] ?? {}),
      ),
    }
  }
}

// Splits the consumption of some bases by the country that made the goods.
// A merged country counts as its successor.
export function consumedFrom(w: World, bases: readonly Base[], item: number) {
  const made: Mix = {}
  let total = 0
  for (const b of bases) {
    const used = b.plant?.used[item] ?? 0
    if (b.status === 'abandoned' || !(used > 0) || !Number.isFinite(used))
      continue
    total += used
    add(made, b.plant!.origins?.mix[item], used)
  }
  let unknown = 0
  const countries: Mix = {}
  for (const key in made) {
    let id = key
    while (w.factions[id]?.mergedInto) id = w.factions[id].mergedInto!
    if (!w.factions[id]) unknown += made[key]
    else countries[id] = (countries[id] ?? 0) + made[key]
  }
  const rows = Object.entries(countries)
    .map(([id, qty]) => ({ f: w.factions[id], qty, share: qty / total }))
    .sort((a, b) => b.qty - a.qty)
  return { total, unknown, rows }
}
