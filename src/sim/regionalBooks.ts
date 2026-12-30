import { defineTable, type Page } from '../storage/soa'
import type { Business } from './types'
import type { Branch } from './firmBranches'

const f64 = Float64Array
const statements = defineTable({
  profit: f64,
  cost: f64,
  capacity: f64,
  earnings: f64,
  turnover: f64,
  revenue: f64,
  losses: f64,
  totalProfit: f64,
  totalCost: f64,
  totalCapacity: f64,
  totalEarnings: f64,
  totalTurnover: f64,
  totalRevenue: f64,
  minLosses: f64,
  hasRevenue: Uint8Array,
  anyRevenue: Uint8Array,
  first: Uint8Array,
})
const factories = defineTable({
  scale: f64,
  normal: f64,
  price: f64,
  lines: f64,
  inputs: f64,
  gap: f64,
  available: f64,
  made: f64,
  fixed: f64,
  materials: f64,
  batch: f64,
  actual: f64,
})
export type RegionPacket = {
  count: number
  branches: number
  statements: Page
  factories: Page
}
export function transfers(packet: RegionPacket) {
  return [packet.statements.buffer, packet.factories.buffer].filter(
    (b): b is ArrayBuffer => b instanceof ArrayBuffer,
  )
}

export function closeRegions(p: RegionPacket) {
  const n = p.branches,
    m = p.count - n
  if (
    !Number.isInteger(n) ||
    n < 0 ||
    n > p.statements.capacity ||
    !Number.isInteger(m) ||
    m < 0 ||
    m > p.factories.capacity
  )
    throw RangeError('invalid regional row count')
  const a = statements.attach(p.statements).columns
  if (n && !a.first[0]) throw Error('missing first branch')
  // The order is the same as the membership index. Keep prefixes so a
  // changed branch never requires subtracting a rounded contribution.
  for (let i = 0; i < n; i++) {
    const first = a.first[i]
    a.totalProfit[i] = (first ? 0 : a.totalProfit[i - 1]) + a.profit[i]
    a.totalCost[i] = (first ? 0 : a.totalCost[i - 1]) + a.cost[i]
    a.totalCapacity[i] = (first ? 0 : a.totalCapacity[i - 1]) + a.capacity[i]
    a.totalEarnings[i] = (first ? 0 : a.totalEarnings[i - 1]) + a.earnings[i]
    a.totalTurnover[i] = (first ? 0 : a.totalTurnover[i - 1]) + a.turnover[i]
    a.totalRevenue[i] = (first ? 0 : a.totalRevenue[i - 1]) + a.revenue[i]
    a.minLosses[i] = first
      ? a.losses[i]
      : Math.min(a.minLosses[i - 1], a.losses[i])
    a.anyRevenue[i] = a.hasRevenue[i] || (first ? 0 : a.anyRevenue[i - 1])
  }
  const f = factories.attach(p.factories).columns
  for (let i = 0; i < m; i++) {
    const scale = f.scale[i],
      normal = f.normal[i],
      lines = f.lines[i],
      inputs = f.inputs[i]
    f.fixed[i] = scale * normal * f.price[i] * 0.012 * lines
    if (Number.isNaN(inputs)) continue
    f.materials[i] = inputs * Math.min(scale * lines * normal, f.gap[i])
    f.batch[i] =
      inputs * Math.min(Math.max(scale * normal, f.available[i]), f.gap[i])
    f.actual[i] = inputs * f.made[i]
  }
}

class Entries {
  private shared =
    typeof SharedArrayBuffer === 'function' &&
    globalThis.crossOriginIsolated === true
  statements = statements.allocate(256, this.shared)
  factories = factories.allocate(64, this.shared)
  packet: RegionPacket = {
    count: 0,
    branches: 0,
    statements: this.statements.page,
    factories: this.factories.page,
  }
  // A rebuilt register has new lists, even if it retains its first shop.
  heads = new WeakMap<Branch[], number>()
  items = new WeakMap<Business, number[]>()
  reset() {
    this.packet.count = this.packet.branches = 0
    this.heads = new WeakMap()
    this.items = new WeakMap()
  }
  restore(p: RegionPacket) {
    if (p !== this.packet) {
      this.statements = statements.attach(p.statements)
      this.factories = factories.attach(p.factories)
      this.packet = p
    }
  }
}

export class RegionalBooks {
  current = new Entries()
  prior = new Entries()
  busy = false
  reused = 0
  branchesReused = 0
  begin() {
    if (this.busy) throw Error('regional books in flight')
    this.busy = true
    this.reused = 0
    this.branchesReused = 0
    const old = this.prior
    this.prior = this.current
    this.current = old
    old.reset()
    return this.prior.packet
  }
  complete(p: RegionPacket) {
    if (!this.busy) throw Error('no outstanding regional request')
    this.prior.restore(p)
    this.busy = false
  }
  post(x: Business, first?: Branch[]) {
    if (this.busy) throw Error('regional books in flight')
    const e = this.current,
      p = e.packet,
      i = p.branches++
    p.count++
    if (i === p.statements.capacity) {
      e.statements = statements.grow(e.statements, i * 2)
      p.statements = e.statements.page
    }
    if (first) e.heads.set(first, i)
    const a = e.statements.columns
    a.first[i] = Number(!!first)
    a.profit[i] = x.profit
    a.cost[i] = x.cost ?? 0
    a.capacity[i] = x.capacity ?? 0
    a.earnings[i] = x.earningsTrend ?? x.profit
    a.turnover[i] = x.turnoverTrend ?? x.revenue ?? 0
    a.revenue[i] = x.revenue ?? 0
    a.losses[i] = x.losses
    a.hasRevenue[i] = Number(x.revenue !== undefined)
  }
  start(list: Branch[]) {
    if (this.busy) throw Error('regional books in flight')
    return this.prior.heads.get(list) ?? -1
  }
  valid(i: number, x: Business, first: boolean) {
    const a = this.prior.statements.columns
    if (
      i < 0 ||
      i >= this.prior.packet.branches ||
      a.first[i] !== Number(first) ||
      a.profit[i] !== x.profit ||
      a.cost[i] !== (x.cost ?? 0) ||
      a.capacity[i] !== (x.capacity ?? 0) ||
      a.earnings[i] !== (x.earningsTrend ?? x.profit) ||
      a.turnover[i] !== (x.turnoverTrend ?? x.revenue ?? 0) ||
      a.revenue[i] !== (x.revenue ?? 0) ||
      a.losses[i] !== x.losses ||
      a.hasRevenue[i] !== Number(x.revenue !== undefined)
    )
      return false
    this.reused++
    this.branchesReused++
    return true
  }
  factory(
    head: Business,
    item: number,
    scale: number,
    normal: number,
    price: number,
    lines: number,
  ) {
    if (this.busy) throw Error('regional books in flight')
    const e = this.current,
      p = e.packet,
      k = p.count++ - p.branches
    if (k === p.factories.capacity) {
      e.factories = factories.grow(e.factories, k * 2)
      p.factories = e.factories.page
    }
    let items = e.items.get(head)
    if (!items) e.items.set(head, (items = []))
    items[item] = k
    const a = e.factories.columns
    a.scale[k] = scale
    a.normal[k] = normal
    a.price[k] = price
    a.lines[k] = lines
    a.inputs[k] = NaN
    const j = this.prior.items.get(head)?.[item] ?? -1,
      r = this.prior.factories.columns
    const hit =
      j >= 0 &&
      r.scale[j] === scale &&
      r.normal[j] === normal &&
      r.price[j] === price &&
      r.lines[j] === lines
    if (hit) this.reused++
    return { k, j: hit ? j : -1, fixed: hit ? r.fixed[j] : undefined }
  }
  materials(
    { k, j }: { k: number; j: number },
    inputs: number,
    gap: number,
    available: number,
    made: number,
  ) {
    const a = this.current.factories.columns,
      r = this.prior.factories.columns
    a.inputs[k] = inputs
    a.gap[k] = gap
    a.available[k] = available
    a.made[k] = made
    if (j < 0 || r.inputs[j] !== inputs) return
    const same = r.gap[j] === gap && r.available[j] === available
    return {
      materials: same ? r.materials[j] : undefined,
      batch: same ? r.batch[j] : undefined,
      made: r.made[j] === made ? r.actual[j] : undefined,
    }
  }
}
// Only the closing step can see a completed page. Neither the world nor
// its saved representation owns worker state.
export let regionalBooks: RegionalBooks | undefined
export function withRegionalBooks(books: RegionalBooks, run: () => void) {
  const previous = regionalBooks
  regionalBooks = books
  try {
    run()
  } finally {
    regionalBooks = previous
  }
}
