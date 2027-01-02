import { START_DAY } from './core'
import { numericRow } from './numericRows'
import { products } from './products'
import type { Deal } from './accounts'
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
  originalCount = 0
  period?: object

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
    this.originalCount = 0
    if (!(quantity > 0)) return
    const sum = this.load(mix)
    if (this.count === 1 && this.amounts[0] === 1) {
      this.originalCount = 1
      this.amounts[0] = quantity
      return
    }
    if (!(sum > 0)) {
      this.count = 0
      this.add('', quantity)
      return
    }
    this.originalCount = this.count
    for (let i = 0; i < this.count; i++)
      this.amounts[i] = (quantity * this.amounts[i]) / sum
  }

  // Additions never change the order of existing producers. If the set
  // is unchanged, compare rounded shares before allocating a replacement.
  closing(previous?: Mix): Mix {
    const closing = this.received?.count ? this.received : this
    if (!closing.count) return previous ?? {}
    if (previous && this.originalCount === closing.count) {
      if (closing.count === 1) {
        const n = closing.amounts[0]
        if (previous[closing.ids[0]] === 1 && Math.round((1e4 * n) / n) === 1e4)
          return previous
      } else return closing.shares(previous)
    }
    return closing.shares()
  }

  shares(previous?: Mix): Mix {
    const sum = this.total()
    let result: Mix | undefined
    for (let i = 0; i < this.count; i++) {
      const id = this.ids[i]
      const share = Math.round((1e4 * this.amounts[i]) / sum) / 1e4
      if (!result) {
        if (previous && share >= least && previous[id] === share) continue
        result = {}
        // Only an exact prefix can have been skipped.
        for (let j = 0; j < i; j++) result[this.ids[j]] = previous![this.ids[j]]
      }
      if (share >= least) result[id] = share
    }
    return result ?? previous ?? {}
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

const departure = new Pool()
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
  departure.blend(old?.mix[item], before)
  departure.add(b.ownerId, made)
  return departure.shares()
}

// With a longer interval each closing updates only some of the ports. The
// output and deliveries of that month then stand for the whole interval. A
// port without a record starts one at once.
function due(w: World, b: Base, interval: number) {
  const month = Math.round((w.day - START_DAY) / 30)
  return !b.plant!.origins || (month + Number(b.id.slice(1))) % interval === 0
}

type Plant = NonNullable<Base['plant']>
const working = new WeakMap<Plant, Pool[]>()

// Only stores referenced in the journal need simultaneous opening and
// receiving pools. Old entries are valid for exactly one closing, even
// if a test closes the books twice at the same date.
function opening(b: Base, plant: Plant, i: number, period: object, interval: number) {
  let items = working.get(plant)
  if (!items) {
    items = []
    working.set(plant, items)
  }
  const pool = (items[i] ??= new Pool())
  if (pool.period !== period) {
    const old = plant.origins
    const made = plant.made[i]
    const before = old
      ? old.stock[i]
      : Math.max(0, plant.stock[i] + plant.used[i] - made)
    pool.blend(old?.mix[i], before)
    if (made > 0) pool.add(b.ownerId, made * (old ? interval : 1))
    pool.period = period
  }
  return pool
}

// Record each movement alongside its invoice. The close is delayed until
// all dispatches have drawn from the opening mix, including simultaneous
// purchases and sales at the same port.
function originJournal(w: World, interval: number) {
  const period = {}
  const outside = new Pool(),
    resale = new Pool()
  function post(d: Deal, from: Base, to: Base) {
    const i = d.item
    if (
      !to?.plant || to.status === 'abandoned' ||
      !(d.quantity > 0) || d.from === d.to || !products[i] ||
      !due(w, to, interval)
    ) return
    const foreign = d.seller !== d.buyer
    let source = outside
    if (!(foreign && d.origins) && from?.plant && from.status !== 'abandoned' && due(w, from, interval)) {
      const local = opening(from, from.plant, i, period, interval)
      if (local.count) source = local
    }
    if (source === outside)
      outside.load(d.origins ?? from?.plant?.origins?.mix[i])
    const lot = foreign ? source.resoldBy(d.seller, resale) : source
    const sum = lot.total()
    const target = opening(to, to.plant, i, period, interval).destination()
    const quantity = d.quantity * (to.plant.origins ? interval : 1)
    if (sum > 0) {
      for (let j = 0; j < lot.count; j++)
        target.add(lot.ids[j], (quantity * lot.amounts[j]) / sum)
    } else target.add('', quantity)
  }
  return { post, finish: () => closeMix(w, period, interval) }
}

export function traceOrigins(w: World, interval = 1) {
  const journal = originJournal(w, interval)
  for (const d of w.unposted ?? [])
    journal.post(d, w.bases[d.from], w.bases[d.to])
  journal.finish()
}

// Complete all dispatches first. An untraded item needs only one short-lived
// calculation, and an empty store with no output keeps the last known mix.
function closeMix(w: World, period: object, interval: number) {
  const local = new Pool()
  for (const id in w.bases) {
    const b = w.bases[id],
      p = b.plant
    if (!p || b.status === 'abandoned' || !due(w, b, interval)) continue
    const traded = working.get(p)
    const old = p.origins
    const mix = new Array<Mix>(products.length)
    const stock = numericRow(p.stock.length)
    for (let i = 0; i < products.length; i++) {
      const previous = old?.mix[i]
      const pool = traded?.[i]
      if (pool?.period === period) mix[i] = pool.closing(previous)
      else {
        const made = p.made[i]
        const before = old
          ? old.stock[i]
          : Math.max(0, p.stock[i] + p.used[i] - made)
        if (!(before > 0 || made > 0)) mix[i] = previous ?? {}
        else {
          local.blend(previous, before)
          if (made > 0) local.add(b.ownerId, made * (old ? interval : 1))
          mix[i] = local.closing(previous)
        }
      }
      if (i < stock.length) stock[i] = Math.max(0, p.stock[i])
    }
    for (let i = products.length; i < stock.length; i++)
      stock[i] = Math.max(0, p.stock[i])
    p.origins = { stock, mix }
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
