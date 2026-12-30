import { defineTable } from '../storage/soa'
import type { Business } from './types'
import type { Branch } from './firmBranches'

export const facts = defineTable({
  profit: Float64Array,
  cost: Float64Array,
  capacity: Float64Array,
  earningsTrend: Float64Array,
  turnoverTrend: Float64Array,
  revenue: Float64Array,
  losses: Float64Array,
  present: Uint8Array,
})

const fields = [
  'profit',
  'cost',
  'capacity',
  'earningsTrend',
  'turnoverTrend',
  'revenue',
  'losses',
] as const
export const present = Object.fromEntries(
  fields.map((key, i) => [key, 1 << i]),
) as Record<(typeof fields)[number], number>
const binding = Symbol('branch row')
type Shop = Business & { [binding]?: Row }
type Row = { ledger: BranchLedger; id: number; group: Group }
type Group = { ids: Uint32Array; changed: number; active: number }

// Existing consumers, structuredClone and JSON all see the same enumerable
// properties. Only the column holds a value. Undefined is distinct from zero.
const views: PropertyDescriptorMap = {}
for (const [bit, key] of fields.entries()) {
  const flag = 1 << bit
  views[key] = {
    configurable: true,
    enumerable: true,
    get(this: Shop) {
      const { ledger, id } = this[binding]!
      const a = ledger.table.columns
      return a.present[id] & flag ? a[key][id] : undefined
    },
    set(this: Shop, value: number | undefined) {
      const { ledger, id, group } = this[binding]!
      const a = ledger.table.columns
      if (value === undefined) {
        if (!(a.present[id] & flag)) return
        a.present[id] &= ~flag
      } else {
        if (a.present[id] & flag && Object.is(a[key][id], value)) return
        a[key][id] = value
        a.present[id] |= flag
      }
      group.changed = ledger.generation
    },
  }
}

export class BranchLedger {
  table = facts.allocate(
    256,
    typeof SharedArrayBuffer === 'function' &&
      globalThis.crossOriginIsolated === true,
  )
  generation = 0
  migrated = 0
  private size = 0
  private free: number[] = []
  private groups = new Map<Branch[], Group>()

  private release(shop: Shop) {
    const row = shop[binding]!
    for (const key of fields)
      Object.defineProperty(shop, key, {
        value: shop[key],
        writable: true,
        enumerable: true,
        configurable: true,
      })
    delete shop[binding]
    this.free.push(row.id)
  }

  private bind(shop: Shop, group: Group) {
    const old = shop[binding]
    if (old?.ledger === this) {
      old.group = group
      return old.id
    }
    if (old) old.ledger.release(shop)
    this.migrated++
    const id = this.free.pop() ?? this.size++
    if (id === this.table.page.capacity)
      this.table = facts.grow(this.table, id * 2)
    const a = this.table.columns
    a.present[id] = 0
    for (const [bit, key] of fields.entries()) {
      const value = shop[key]
      if (value !== undefined) {
        a[key][id] = value
        a.present[id] |= 1 << bit
      }
    }
    Object.defineProperty(shop, binding, {
      value: { ledger: this, id, group },
      configurable: true,
    })
    Object.defineProperties(shop, views)
    return id
  }

  record(list: Branch[]) {
    let group = this.groups.get(list)
    if (!group || group.active < this.generation - 1) {
      group = {
        ids: new Uint32Array(list.length),
        changed: -1,
        active: this.generation,
      }
      for (let i = 0; i < list.length; i++)
        group.ids[i] = this.bind(list[i].shop, group)
      this.groups.set(list, group)
    }
    group.active = this.generation
    return group
  }

  // Retire vanished groups only after all moves between groups have completed.
  begin() {
    for (const [list, group] of this.groups) {
      if (group.active === this.generation) continue
      for (const { shop } of list)
        if ((shop as Shop)[binding]?.group === group) this.release(shop)
      this.groups.delete(list)
    }
    this.generation++
    return this.table.page
  }
}
