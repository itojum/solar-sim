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
export type RegionPacket = {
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
}
export function transfers(packet: RegionPacket) {
  const buffers = [packet.statements.buffer]
  if (packet.input?.jobs) buffers.push(packet.input.jobs.mask.buffer)
  if (packet.skills) buffers.push(packet.skills.buffer)
  if (packet.offers) buffers.push(packet.offers.buffer)
  return buffers.filter((b): b is ArrayBuffer => b instanceof ArrayBuffer)
}

export function closeRegions(p: RegionPacket) {
  const n = p.branches
  if (
    !Number.isInteger(n) ||
    n < 0 ||
    !Number.isInteger(p.groups) ||
    p.groups < 0 ||
    p.groups > p.statements.capacity ||
    !p.input ||
    n > p.input.ids.length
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
  packet: RegionPacket = {
    branches: 0,
    groups: 0,
    statements: this.statements.page,
  }
  // The input IDs stay on the progression side. Reuse unchanged ranges
  // when this page comes around again, even after ownership transfer.
  ranges: { ids: Uint32Array; offset: number }[] = []
  reset() {
    this.skills = this.packet.skills = undefined
    this.jobs.reset()
    this.packet.offers = undefined
    this.packet.branches = this.packet.groups = 0
  }
  restore(p: RegionPacket) {
    if (this.skills && p.skills) this.skills.result = p.skills
    if (p.offers && p.offers.capacity === this.jobs.count)
      this.jobs.result = offers.attach(p.offers)
    if (p !== this.packet) {
      this.statements = statements.attach(p.statements)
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
    this.branchesReused += list.length
    return group.result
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
