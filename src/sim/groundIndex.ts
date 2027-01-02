import { defineTable } from '../storage/soa'
import type { Faction } from './types'
import type { Agreement } from './agreements'
import type { Depot, Request, Supply } from './ground'

// Only routing and precedence are immutable. The agreement itself remains
// authoritative for quantities, renegotiation, escrow and delivery.
const routes = defineTable({
  from: Uint32Array,
  to: Uint32Array,
  item: Uint32Array,
  start: Float64Array,
  due: Float64Array,
  position: Uint32Array,
})
type Route = { agreement: Agreement; groundId?: number }
// Record at most a small batch of due IDs. Once the batch overflows,
// visiting the already sorted bucket avoids sorting the whole book again.
const smallBatch = 64
type Bucket = { ids: number[]; added: number[]; removed: boolean; due: number; batch: number[] }
const lexical = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// Lifetime follows the ledger's live entries. Neither IDs nor depot
// references cross a save boundary. Each clearing owns its depot array.
export class GroundIndex {
  private table = routes.allocate(64)
  private ports = new Map<string, number>()
  private names: string[] = []
  private terms: (Agreement | undefined)[] = []
  private free: number[] = []
  private buckets: Bucket[]
  private round = 0

  constructor(items: number) {
    this.buckets = Array.from({ length: items }, () => ({
      ids: [],
      added: [],
      removed: false,
      due: 0,
      batch: [],
    }))
  }

  private port(name: string) {
    let id = this.ports.get(name)
    if (id === undefined) {
      id = this.names.length
      this.names.push(name)
      this.ports.set(name, id)
    }
    return id
  }

  begin() {
    this.round++
  }

  mark(entry: Route, position: number) {
    const a = entry.agreement
    let id = entry.groundId
    if (id === undefined) {
      id = entry.groundId = this.free.pop() ?? this.terms.length
      if (id === this.table.page.capacity)
        this.table = routes.grow(this.table, id * 2)
      this.terms[id] = a
      const c = this.table.columns
      c.from[id] = this.port(a.from)
      c.to[id] = this.port(a.to)
      c.item[id] = a.item
      c.start[id] = a.start
      this.buckets[a.item].added.push(id)
    }
    const c = this.table.columns
    const bucket = this.buckets[a.item]
    if (bucket.due !== this.round) {
      bucket.due = this.round
      bucket.batch.length = 0
    }
    if (bucket.batch.length <= smallBatch && c.due[id] !== this.round)
      bucket.batch.push(id)
    c.due[id] = this.round
    c.position[id] = position
  }

  retire(entry: Route) {
    const id = entry.groundId
    if (id === undefined) return
    this.buckets[this.table.columns.item[id]].removed = true
    this.terms[id] = undefined
    entry.groundId = undefined
  }

  private compare = (a: number, b: number) => {
    const c = this.table.columns
    return (
      c.start[a] - c.start[b] ||
      lexical(this.names[c.from[a]], this.names[c.from[b]]) ||
      lexical(this.names[c.to[a]], this.names[c.to[b]]) ||
      c.position[a] - c.position[b]
    )
  }

  // A released ID cannot be issued again until it has left its old bucket.
  private compact(ids: number[]) {
    let kept = 0
    for (const id of ids) {
      if (this.terms[id]) ids[kept++] = id
      else this.free.push(id)
    }
    ids.length = kept
  }

  // Merge only new routes. Normally a later start puts the entire sorted
  // batch at the end. A resumed or backdated route can precede old terms.
  private update(bucket: Bucket) {
    const { ids, added } = bucket
    if (bucket.removed) {
      this.compact(ids)
      this.compact(added)
      bucket.removed = false
    }
    if (!added.length) return
    if (added.length > 1) added.sort(this.compare)
    if (!ids.length || this.compare(ids[ids.length - 1], added[0]) <= 0) {
      for (const id of added) ids.push(id)
      added.length = 0
      return
    }
    let i = ids.length - 1
    let j = added.length - 1
    ids.length += added.length
    while (j >= 0) {
      const k = i + j + 1
      ids[k] =
        i >= 0 && this.compare(ids[i], added[j]) > 0 ? ids[i--] : added[j--]
    }
    added.length = 0
  }

  resolve(nodes: Map<string, Depot>) {
    for (const bucket of this.buckets) this.update(bucket)
    return this.names.map((name) => nodes.get(name))
  }

  // Run after opening lots, before spot clearing. Earlier fills can exhaust
  // a buyer or a seller, so test the live lots immediately before each quote.
  visit(
    item: number,
    ports: (Depot | undefined)[],
    fill: (item: number, a: Agreement, source: Supply, order: Request) => void,
  ) {
    const c = this.table.columns
    const bucket = this.buckets[item]
    if (bucket.due !== this.round) return
    const batch = bucket.batch
    // A few dozen due routes can still be a small fraction of one item.
    // Bound both the sort size and the share of the full sorted index.
    const sparse = batch.length <= smallBatch && 4 * batch.length < bucket.ids.length
    if (sparse && batch.length > 1) batch.sort(this.compare)
    const candidates = sparse ? batch : bucket.ids
    for (const id of candidates) {
      if (c.due[id] !== this.round || !this.terms[id]) continue
      const to = ports[c.to[id]]
      if (!to?.order || to.order.resale || !(to.order.columns.left[to.order.id] > 0)) continue
      const from = ports[c.from[id]]
      if (!from?.offer || from.b.bodyId !== to.b.bodyId) continue
      fill(item, this.terms[id]!, from.offer, to.order)
    }
  }
}

// Even a zero-distance shipment has to pay this much freight.
// Keep the grouping used in localFreight, including at an exact tie.
export function deliveredFloor(ask: number, baseFreight: number) {
  return ask >= 0 ? ask + (baseFreight + ask * 0.008) : ask
}

export function screenSellers(
  sellers: Supply[],
  orders: Request[],
) {
  let highest = -Infinity
  for (const order of orders) highest = Math.max(highest, order.bid)
  let kept = 0
  for (const seller of sellers)
    if (seller.floor < highest) sellers[kept++] = seller
  sellers.length = kept
}

// Only a single clearing owns these revisions. A bank draw can change
// another port's limit even if the ports belong to different countries.
export type Funding = { revision: number }
export class SpotFunding {
  private revisions = new Map<object, Funding>()

  forOwner(owner: Faction) {
    const key = owner.bank ?? owner
    let funds = this.revisions.get(key)
    if (!funds) this.revisions.set(key, (funds = { revision: 0 }))
    return funds
  }
}

export function invalidateFunds(buyer: Funding, seller: Funding) {
  buyer.revision++
  if (seller !== buyer) seller.revision++
}

// A spot buyer with no ordinary budget can only spend supplemental credit.
// That credit covers a shortfall above approved funds. Even the largest
// possible fill cannot create one here. Never use an expired bank quote.
export function noSpotFunds(
  order: Request,
  supply: Supply,
  unit: number,
  settlement: number,
) {
  const { columns, id } = order
  return (
    columns.budget[id] <= 0 &&
    columns.fundsAt[id] === settlement &&
    !order.depot.closed &&
    columns.cash[id] >= Math.min(columns.left[id], supply.columns.left[supply.id]) * unit
  )
}
