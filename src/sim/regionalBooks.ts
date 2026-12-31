import { calculateSkills, type SkillBatch, type SkillInput } from './skillPlans'
import { BranchLedger, branchRow, facts, present } from './branchLedger'
import { defineTable, type Page } from '../storage/soa'
import { JobPlans, offerMargin, offers, wageHeadroom } from './jobPlans'
import type { Base, Business } from './types'
import type { Branch } from './firmBranches'

const f64 = Float64Array
const statements = defineTable({
  end: Uint32Array,
  totalProfit: f64,
  totalCost: f64,
  totalCapacity: f64,
  totalEarnings: f64,
  totalTurnover: f64,
  totalRevenue: f64,
  minLosses: f64,
  anyRevenue: Uint8Array,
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
  groups: number
  input?: {
    skills?: SkillInput
    facts: Page
    ids: Uint32Array
    jobs?: ReturnType<JobPlans['request']>
  }
  skills?: Float64Array
  offers?: Page
  statements: Page
  factories: Page
}
export function transfers(packet: RegionPacket) {
  const buffers = [packet.statements.buffer, packet.factories.buffer]
  if (packet.input?.jobs) buffers.push(packet.input.jobs.mask.buffer)
  if (packet.skills) buffers.push(packet.skills.buffer)
  if (packet.offers) buffers.push(packet.offers.buffer)
  return buffers.filter((b): b is ArrayBuffer => b instanceof ArrayBuffer)
}

export function closeRegions(p: RegionPacket) {
  const n = p.branches,
    m = p.count - n
  if (
    !Number.isInteger(n) ||
    n < 0 ||
    !Number.isInteger(p.groups) ||
    p.groups < 0 ||
    p.groups > p.statements.capacity ||
    !p.input ||
    n > p.input.ids.length ||
    !Number.isInteger(m) ||
    m < 0 ||
    m > p.factories.capacity
  )
    throw RangeError('invalid regional row count')
  const a = statements.attach(p.statements).columns
  const { ids, facts: page, jobs } = p.input
  if (
    jobs &&
    (!Number.isInteger(jobs.count) ||
      jobs.count <= 0 ||
      jobs.count > n ||
      jobs.mask.length !== Math.ceil(n / 32))
  )
    throw RangeError('invalid offer request')
  // Allocate compact reply columns on the worker, never ship empty results.
  const result = jobs && offers.allocate(jobs.count)
  p.offers = result?.page
  let slot = 0
  const b = facts.attach(page).columns
  // A structured clone of the inputs (or a shared view) is request-only.
  if (p.input.skills) p.skills = calculateSkills(p.input.skills)
  p.input = undefined
  let cursor = 0
  for (let i = 0; i < p.groups; i++) {
    const end = a.end[i]
    if (end <= cursor || end > n) throw RangeError('invalid branch range')
    let profit = 0,
      cost = 0,
      capacity = 0,
      earnings = 0,
      turnover = 0,
      revenue = 0,
      losses = Infinity,
      any = 0
    while (cursor < end) {
      const j = ids[cursor++]
      if (j >= page.capacity) throw RangeError('invalid branch id')
      const flags = b.present[j]
      const sales = flags & present.revenue ? b.revenue[j] : 0
      const net = b.profit[j]
      const expense = flags & present.cost ? b.cost[j] : 0
      const trend = flags & present.earningsTrend ? b.earningsTrend[j] : net
      const demand = flags & present.turnoverTrend ? b.turnoverTrend[j] : sales
      if (jobs && jobs.mask[(cursor - 1) >>> 5] & (1 << ((cursor - 1) & 31))) {
        const out = result!.columns
        out.margin[slot] = offerMargin(net, sales, expense)
        out.headroom[slot] = wageHeadroom(trend, demand)
        slot++
      }
      profit += net
      cost += expense
      capacity += flags & present.capacity ? b.capacity[j] : 0
      earnings += trend
      turnover += demand
      if (flags & present.revenue) {
        revenue += sales
        any = 1
      }
      losses = Math.min(losses, b.losses[j])
    }
    a.totalProfit[i] = profit
    a.totalCost[i] = cost
    a.totalCapacity[i] = capacity
    a.totalEarnings[i] = earnings
    a.totalTurnover[i] = turnover
    a.totalRevenue[i] = revenue
    a.minLosses[i] = losses
    a.anyRevenue[i] = any
  }
  if (jobs && slot !== jobs.count) throw RangeError('invalid offer count')
  if (cursor !== n) throw RangeError('incomplete branch range')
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
  skills?: SkillBatch
  jobs = new JobPlans()
  // Only the inactive page is writable. The worker reads IDs until reply
  // and late replies are discarded together with their entire page.
  allocateIds(length: number) {
    return this.shared
      ? new Uint32Array(new SharedArrayBuffer(length * Uint32Array.BYTES_PER_ELEMENT))
      : new Uint32Array(length)
  }
  ids = this.allocateIds(256)
  statements = statements.allocate(256, this.shared)
  factories = factories.allocate(64, this.shared)
  packet: RegionPacket = {
    count: 0,
    branches: 0,
    groups: 0,
    statements: this.statements.page,
    factories: this.factories.page,
  }
  // The input IDs stay on the progression side. Reuse unchanged ranges
  // when this page comes around again, even after ownership transfer.
  ranges: { ids: Uint32Array; offset: number }[] = []
  // Absolute positions make stale slots precede the current page, even
  // when a plant skipped a month or changed its product mix.
  firstFactory = 0
  readonly items = new WeakMap<Business, number[]>()
  reset() {
    this.skills = this.packet.skills = undefined
    this.jobs.reset()
    this.packet.offers = undefined
    this.firstFactory += this.packet.count - this.packet.branches
    this.packet.count = this.packet.branches = this.packet.groups = 0
  }
  restore(p: RegionPacket) {
    if (this.skills && p.skills) this.skills.result = p.skills
    if (p.offers && p.offers.capacity === this.jobs.count)
      this.jobs.result = offers.attach(p.offers)
    if (p !== this.packet) {
      this.statements = statements.attach(p.statements)
      this.factories = factories.attach(p.factories)
      this.packet = p
    }
  }
}

export class RegionalBooks {
  ledger: BranchLedger
  constructor(ledger = new BranchLedger()) {
    this.ledger = ledger
  }
  current = new Entries()
  prior = new Entries()
  busy = false
  reused = 0
  branchesReused = 0
  checks = 0
  skipOpening() {
    if (this.busy) throw Error('regional books in flight')
    this.ledger.begin()
    this.current.ranges.length = 0
    this.current.reset()
    this.prior.reset()
  }
  begin() {
    if (this.busy) throw Error('regional books in flight')
    this.busy = true
    this.reused = 0
    this.branchesReused = 0
    this.checks = 0
    const old = this.prior
    this.prior = this.current
    this.current = old
    old.reset()
    this.prior.ranges.length = this.prior.packet.groups
    this.prior.packet.input = {
      skills: this.prior.skills?.input,
      facts: this.ledger.begin(),
      ids: this.prior.ids,
      jobs: this.prior.jobs.request(this.prior.packet.branches),
    }
    return this.prior.packet
  }
  complete(p: RegionPacket) {
    if (!this.busy) throw Error('no outstanding regional request')
    this.prior.restore(p)
    this.busy = false
  }
  record(list: Branch[]) {
    if (this.busy) throw Error('regional books in flight')
    const e = this.current,
      p = e.packet,
      i = p.groups++
    const group = this.ledger.record(list)
    // The group is settled in one pass after the prior totals have been used.
    group.changed = this.ledger.generation
    if (i === p.statements.capacity) {
      e.statements = statements.grow(e.statements, i * 2)
      p.statements = e.statements.page
    }
    if (p.branches + list.length > e.ids.length) {
      const next = e.allocateIds(
        Math.max(e.ids.length * 2, p.branches + list.length),
      )
      next.set(e.ids)
      e.ids = next
    }
    const range = e.ranges[i]
    if (!range || range.ids !== group.ids || range.offset !== p.branches) {
      e.ids.set(group.ids, p.branches)
      if (range) {
        range.ids = group.ids
        range.offset = p.branches
      } else e.ranges[i] = { ids: group.ids, offset: p.branches }
    }
    e.jobs.record(list, group.ids, p.branches)
    p.count += list.length
    p.branches += list.length
    e.statements.columns.end[i] = p.branches
    group.result = i
    // Newly reserved IDs become authoritative only at the next opening.
    return group.created < this.ledger.generation ? group.ids : undefined
  }
  offerIndex(site: Base, shop: Business) {
    return this.offerRow(site, branchRow(shop))
  }
  offerRow(site: Base, row: ReturnType<typeof branchRow>) {
    if (
      !row ||
      row.ledger !== this.ledger ||
      this.busy ||
      row.group.active !== this.ledger.generation - 1 ||
      row.group.changed === this.ledger.generation ||
      !this.prior.jobs.result
    )
      return -1
    return this.prior.jobs.index(site, row.id)
  }
  start(list: Branch[], known?: ReturnType<BranchLedger['previous']>) {
    if (this.busy) throw Error('regional books in flight')
    if (!this.prior.packet.groups) return -1
    const group = known ?? this.ledger.previous(list)
    if (!group || group.list !== list) return -1
    this.checks++
    if (group.changed === this.ledger.generation) return -1
    this.reused += list.length
    this.branchesReused += list.length
    return group.result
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
    items[item] = e.firstFactory + k
    const a = e.factories.columns
    a.scale[k] = scale
    a.normal[k] = normal
    a.price[k] = price
    a.lines[k] = lines
    a.inputs[k] = NaN
    const j = (this.prior.items.get(head)?.[item] ?? -1) - this.prior.firstFactory,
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
