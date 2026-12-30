import { defineTable } from '../storage/soa'
import type { Business } from './types'
import type { Branch, Listing } from './firmBranches'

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
  private pending: { branch: Branch; row: Row }[] = []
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

  private reserve(branch: Branch, group: Group) {
    const shop: Shop = branch.shop
    const old = shop[binding]
    if (old?.ledger === this) {
      old.group = group
      return old.id
    }
    if (old) old.ledger.release(shop)
    const id = this.free.pop() ?? this.size++
    if (id === this.table.page.capacity)
      this.table = facts.grow(this.table, id * 2)
    this.pending.push({ branch, row: { ledger: this, id, group } })
    return id
  }

  // At the day boundary all payments using the original references have
  // finished. Install all properties together to retain a common object
  // layout. Redefining existing data properties makes unrelated reads slow.
  private bind(branch: Branch, row: Row) {
    const { id } = row
    const shop = branch.shop
    this.migrated++
    const a = this.table.columns
    a.present[id] = 0
    for (const [bit, key] of fields.entries()) {
      const value = shop[key]
      if (value !== undefined) {
        a[key][id] = value
        a.present[id] |= 1 << bit
      }
    }
    const handle = { value: row, configurable: true }
    const name = (branch as Listing).name
    const books = branch.site?.businesses
    if (books && books[name] === shop) {
      const descriptors = Object.getOwnPropertyDescriptors(shop)
      branch.shop = books[name] = Object.defineProperties(
        {},
        Object.assign(descriptors, views, { [binding]: handle }),
      ) as Business
    } else {
      // Standalone records have no owning site to update.
      Object.defineProperty(shop, binding, handle)
      Object.defineProperties(shop, views)
    }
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
        group.ids[i] = this.reserve(list[i], group)
      this.groups.set(list, group)
    }
    group.active = this.generation
    return group
  }

  // Retire vanished groups only after all moves between groups have completed.
  begin() {
    for (const { branch, row } of this.pending) this.bind(branch, row)
    this.pending.length = 0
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
