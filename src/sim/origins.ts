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

// Producers are country IDs (f...) or the empty label. Keep first-seen
// order, including on resale, but only create dynamic keys for the final
// rounded shares. Intermediate amounts never escape the synchronous pass.
class Pool {
  ids: string[] = []
  amounts: number[] = []
  count = 0
  received?: Pool
  single?: Mix

  // The opening quantities must also be available to later sellers in
  // this period. Only a store that actually takes delivery needs a copy.
  destination() {
    const target = (this.received ??= new Pool())
    if (target.count === 0) {
      for (let i = 0; i < this.count; i++) {
        target.ids[i] = this.ids[i]
        target.amounts[i] = this.amounts[i]
      }
      target.count = this.count
    }
    return target
  }

  add(id: string, amount: number) {
    for (let i = 0; i < this.count; i++) {
      if (this.ids[i] === id) {
        this.amounts[i] += amount
        return
      }
    }
    this.ids[this.count] = id
    this.amounts[this.count++] = amount
  }

  load(mix?: Mix) {
    this.count = 0
    let sum = 0
    for (const id in mix) {
      this.ids[this.count] = id
      const amount = mix[id]
      this.amounts[this.count++] = amount
      sum += amount
    }
    return sum
  }

  total() {
    let sum = 0
    for (let i = 0; i < this.count; i++) sum += this.amounts[i]
    return sum
  }

  blend(mix: Mix | undefined, quantity: number) {
    this.count = 0
    if (this.received) this.received.count = 0
    this.single = undefined
    if (!(quantity > 0)) return
    const sum = this.load(mix)
    if (this.count === 1 && this.amounts[0] === 1) {
      this.single = mix
      this.amounts[0] = quantity
      return
    }
    if (!(sum > 0)) {
      this.count = 0
      this.add('', quantity)
      return
    }
    for (let i = 0; i < this.count; i++)
      this.amounts[i] = (quantity * this.amounts[i]) / sum
  }

  // Only reuse a recorded share if no second producer joined and
  // rounding still gives it exactly 100%. Departure manifests are copies.
  closing(previous?: Mix): Mix {
    const closing = this.received?.count ? this.received : this
    if (!closing.count) return previous ?? {}
    if (this.single && closing.count === 1) {
      const n = closing.amounts[0]
      if (Math.round((1e4 * n) / n) === 1e4) return this.single
    }
    return closing.shares()
  }

  shares(): Mix {
    const result: Mix = {}
    const sum = this.total()
    for (let i = 0; i < this.count; i++) {
      const share = Math.round((1e4 * this.amounts[i]) / sum) / 1e4
      if (share >= least) result[this.ids[i]] = share
    }
    return result
  }

  resoldBy(seller: string, result: Pool) {
    if (this.count === 1 && (!this.ids[0] || this.ids[0] === seller)) return this
    result.count = 0
    for (let i = 0; i < this.count; i++) {
      const key = this.ids[i]
      const separator = key.indexOf('>')
      const maker = separator < 0 ? key : key.slice(0, separator)
      result.add(
        !maker || maker === seller ? maker : maker + '>' + seller,
        this.amounts[i],
      )
    }
    return result
  }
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
  const pool = new Pool()
  pool.blend(old?.mix[item], before)
  pool.add(b.ownerId, made)
  return pool.shares()
}

type Store = {
  plant: NonNullable<Base['plant']>
  opening: Pool[]
}

const working = new WeakMap<Store['plant'], Store>()

function openingStores(w: World) {
  const stores = new Map<string, Store>()
  for (const id in w.bases) {
    const b = w.bases[id],
      p = b.plant
    if (!p || b.status === 'abandoned') continue
    const old = p.origins
    let store = working.get(p)
    if (!store) {
      store = { plant: p, opening: products.map(() => new Pool()) }
      working.set(p, store)
    }
    for (let i = 0; i < products.length; i++) {
      const before = old
        ? old.stock[i]
        : Math.max(0, p.stock[i] + p.used[i] - p.made[i])
      const made = p.made[i]
      const pool = store.opening[i]
      pool.blend(old?.mix[i], before)
      if (made > 0) pool.add(b.ownerId, made)
    }
    stores.set(id, store)
  }
  return stores
}

function distributeLots(w: World, stores: Map<string, Store>) {
  // Append to the receiving store in journal order. All seller lookups
  // still read opening stock, even after a delivery to the same store.
  const outside = new Pool(),
    resale = new Pool()
  for (const d of w.unposted ?? []) {
    const i = d.item
    const to = stores.get(d.to)
    if (!to || !(d.quantity > 0) || d.from === d.to || !products[i]) continue
    const local = stores.get(d.from)?.opening[i]
    const foreign = d.seller !== d.buyer
    const source = local?.count && !(foreign && d.origins) ? local : outside
    if (source === outside)
      outside.load(d.origins ?? w.bases[d.from]?.plant?.origins?.mix[i])
    const lot = foreign ? source.resoldBy(d.seller, resale) : source
    const sum = lot.total()
    const target = to.opening[i].destination()
    if (sum > 0) {
      for (let j = 0; j < lot.count; j++)
        target.add(lot.ids[j], (d.quantity * lot.amounts[j]) / sum)
    } else target.add('', d.quantity)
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
    const mix = new Array<Mix>(products.length)
    for (let i = 0; i < products.length; i++)
      mix[i] = opening[i].closing(last?.[i])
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
    const made = new Pool()
    made.blend(b.plant!.origins?.mix[item], used)
    for (let i = 0; i < made.count; i++) {
      const key = made.ids[i]
      const [maker, seller] = key.split('>').map(now)
      if (!w.factions[maker]) {
        unknown += made.amounts[i]
        continue
      }
      const row = (makers[maker] ??= { qty: 0, via: {} })
      row.qty += made.amounts[i]
      if (w.factions[seller] && seller !== maker && seller !== b.ownerId)
        row.via[seller] = (row.via[seller] ?? 0) + made.amounts[i]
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
