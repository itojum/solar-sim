import { numericRow } from './numericRows'
import { products } from './products'
import type { Base, World } from './types'

// Which countries made the goods in a base's store, by product. Shares are
// kept by the ID of the producer, followed by '>' and the seller if the goods
// were bought from a third country. '' is stock from before the record began.
// The record is only shown to the user and never read by the simulation.
export type Mix = Record<string, number>
export type Origins = { stock: number[]; mix: Mix[] }

const least = 0.0005

// These synchronous passes only retain producer IDs and numbers. Take
// each dynamic property once, preserving its original enumeration order.
const keys: string[] = []
const amounts: number[] = []
const items: number[] = []
const makers: string[] = []
const volumes: number[] = []

// Opening stock and the first delivery start with an empty pool. Only
// subsequent lots need a lookup of the previous amount for each producer.
function blend(share: Mix | undefined, quantity: number, pool?: Mix): Mix {
  const result: Mix = pool ?? {}
  if (!(quantity > 0)) return result
  let sum = 0
  let n = 0
  for (const id in share) {
    keys[n] = id
    const amount = share[id]
    amounts[n++] = amount
    sum += amount
  }
  if (!(sum > 0)) result[''] = (result[''] ?? 0) + quantity
  else if (!pool) {
    for (let i = 0; i < n; i++) result[keys[i]] = (quantity * amounts[i]) / sum
  } else {
    for (let i = 0; i < n; i++) {
      const id = keys[i]
      result[id] = (result[id] ?? 0) + (quantity * amounts[i]) / sum
    }
  }
  return result
}

// Convert an outgoing lot to absolute quantities before changing any
// store. Resale groups the same maker's lots before the division. Keep
// the first occurrence of each country in the original enumeration order.
function splitLot(mix: Mix | undefined, seller: string | undefined) {
  let n = 0
  for (const key in mix) {
    // Keep one keyed load site for both first and repeated producers.
    const amount = mix[key]
    let id = key
    if (seller !== undefined) {
      const separator = key.indexOf('>')
      const maker = separator < 0 ? key : key.slice(0, separator)
      id = !maker || maker === seller ? maker : maker + '>' + seller
      let i = 0
      while (i < n && keys[i] !== id) i++
      if (i < n) {
        amounts[i] += amount
        continue
      }
    }
    keys[n] = id
    amounts[n++] = amount
  }
  return n
}

// The pool is private to this closing. Once all deliveries have been
// applied it can become the saved mix without copying its dynamic keys.
function shares(pool: Mix): Mix {
  let sum = 0
  let n = 0
  for (const id in pool) {
    const amount = pool[id]
    keys[n] = id
    amounts[n++] = amount
    sum += amount
  }
  for (let i = 0; i < n; i++) {
    const share = Math.round((1e4 * amounts[i]) / sum) / 1e4
    if (share >= least) pool[keys[i]] = share
    else delete pool[keys[i]]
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

type Store = {
  plant: NonNullable<Base['plant']>
  opening: (Mix | undefined)[]
}

function openingStores(w: World) {
  const stores = new Map<string, Store>()
  for (const id in w.bases) {
    const b = w.bases[id],
      p = b.plant
    if (!p || b.status === 'abandoned') continue
    const old = p.origins
    const opening: (Mix | undefined)[] = []
    for (let i = 0; i < products.length; i++) {
      const before = old
        ? old.stock[i]
        : Math.max(0, p.stock[i] + p.used[i] - p.made[i])
      const made = p.made[i]
      if (!(before > 0 || made > 0)) {
        opening.push(undefined)
        continue
      }
      const pool = blend(old?.mix[i], before)
      if (made > 0) pool[b.ownerId] = (pool[b.ownerId] ?? 0) + made
      opening.push(pool)
    }
    stores.set(id, { plant: p, opening })
  }
  return stores
}

function distributeLots(w: World, stores: Map<string, Store>) {
  // Freeze only the dispatched quantities. All sales see opening stock,
  // even when the very same item also arrives earlier in the journal.
  const arrivals: Store[] = []
  for (const d of w.unposted ?? []) {
    const i = d.item
    const to = stores.get(d.to)
    if (!to || !(d.quantity > 0) || d.from === d.to || !products[i]) continue
    const pool = stores.get(d.from)?.opening[i]
    const mix = d.origins ?? pool ?? w.bases[d.from]?.plant?.origins?.mix[i]
    const n =
      d.seller !== d.buyer
        ? splitLot(mix, d.seller)
        : splitLot(pool ?? mix, undefined)
    let sum = 0
    for (let j = 0; j < n; j++) sum += amounts[j]
    const count = sum > 0 ? n : 1
    for (let j = 0; j < count; j++) {
      const k = arrivals.length
      arrivals.push(to)
      items[k] = i
      makers[k] = sum > 0 ? keys[j] : ''
      volumes[k] = sum > 0 ? (d.quantity * amounts[j]) / sum : d.quantity
    }
  }
  for (let j = 0; j < arrivals.length; j++) {
    const pool = (arrivals[j].opening[items[j]] ??= {})
    const id = makers[j]
    pool[id] = (pool[id] ?? 0) + volumes[j]
  }
}

// Called once per closing, before the invoices of the period are cleared.
// Goods of one kind mix in the store: what was there, what the base made and
// what arrived. Deliveries carry the mix of the port that sent them, so a
// reseller does not count as the producer.
export function traceOrigins(w: World) {
  const stores = openingStores(w)
  distributeLots(w, stores)
  for (const { plant, opening } of stores.values()) {
    const last = plant.origins?.mix
    const mix: Mix[] = []
    for (let i = 0; i < products.length; i++) {
      const pool = opening[i]
      mix.push(pool ? shares(pool) : (last?.[i] ?? {}))
    }
    const stock = numericRow(plant.stock.length)
    for (let i = 0; i < stock.length; i++) stock[i] = Math.max(0, plant.stock[i])
    plant.origins = { stock, mix }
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
