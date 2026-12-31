import { defineTable } from '../storage/soa'
import type { Base } from './types'
import type { Branch } from './firmBranches'

// Only these two factors depend exclusively on the completed statement.
export function offerMargin(profit: number, revenue: number, cost: number) {
  return Math.max(-1, Math.min(1, profit / Math.max(0.001, revenue, cost)))
}

export function wageHeadroom(trend: number, sales: number) {
  const pressure = trend < 0 ? -trend / (Math.max(0, sales) - trend + 0.001) : 0
  return 1 / (1 + 5 * pressure)
}

export const offers = defineTable({
  margin: Float64Array,
  headroom: Float64Array,
})

// The mask follows the existing branch order, not the potentially sparse
// ledger IDs. The reverse lookup and site identities never leave progression.
export class JobPlans {
  due = new Set<Base>()
  private mask = new Uint32Array(8)
  private slots = new Uint32Array(256)
  private sites: Base[] = []
  count = 0
  result?: ReturnType<typeof offers.allocate>

  reset() {
    this.due.clear()
    this.mask.fill(0)
    this.slots.fill(0)
    this.sites.length = 0
    this.count = 0
    this.result = undefined
  }

  record(list: Branch[], ids: Uint32Array, start: number) {
    if (!this.due.size) return
    const words = Math.ceil((start + list.length) / 32)
    if (words > this.mask.length) {
      const next = new Uint32Array(words * 2)
      next.set(this.mask)
      this.mask = next
    }
    for (let i = 0; i < list.length; i++) {
      const site = list[i].site
      if (!this.due.has(site)) continue
      const id = ids[i]
      if (id >= this.slots.length) {
        const next = new Uint32Array((id + 1) * 2)
        next.set(this.slots)
        this.slots = next
      }
      const bit = start + i
      this.mask[bit >>> 5] |= 1 << (bit & 31)
      this.sites[this.count] = site
      this.slots[id] = ++this.count
    }
  }

  request(branches: number) {
    if (!this.count) return
    return {
      mask: this.mask.slice(0, Math.ceil(branches / 32)),
      count: this.count,
    }
  }

  index(site: Base, id: number) {
    const slot = this.slots[id] - 1
    return this.sites[slot] === site ? slot : -1
  }
}
