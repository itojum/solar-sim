import { defineTable } from '../storage/soa'
import type { Business, World } from './types'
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
export const branchBinding = Symbol('branch row')
type Shop = Business & { [branchBinding]?: Row }
type Row = { ledger: BranchLedger; id: number; group: Group }
type Group = { ids: Uint32Array; changed: number; active: number }

// The row reference never travels with the save. The simulation keeps the
// same shop identity and property order, with empty slots for migrated data.
export function branchRow(shop: Shop) {
  return shop[branchBinding]
}

function materialize(shop: Shop, target: Business) {
  const row = shop[branchBinding]
  if (!row) return target
  const a = row.ledger.table.columns
  for (const key of fields)
    (target as Partial<Business>)[key] =
      a.present[row.id] & present[key] ? a[key][row.id] : undefined
  return target
}

export function exportShop(shop: Shop) {
  return shop[branchBinding] ? materialize(shop, { ...shop }) : shop
}

export function exportWorld(world: World) {
  const bases = { ...world.bases }
  for (const id in bases) {
    const base = bases[id]
    const shops = base.businesses
    if (!shops) continue
    let copy: typeof shops | undefined
    for (const key in shops) {
      const shop = shops[key]
      if (!branchRow(shop)) continue
      copy ??= { ...shops }
      copy[key] = exportShop(shop)
    }
    if (copy) bases[id] = { ...base, businesses: copy }
  }
  return { ...world, bases }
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
    const row = shop[branchBinding]!
    materialize(shop, shop)
    shop[branchBinding] = undefined
    this.free.push(row.id)
  }

  private reserve(branch: Branch, group: Group) {
    const shop: Shop = branch.shop
    const old = shop[branchBinding]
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

  // The symbol slot already exists on normalized shops. Change its value
  // without adding/removing keys, and keep the original JSON order.
  private bind(branch: Branch, row: Row) {
    const { id } = row
    const shop: Shop = branch.shop
    this.migrated++
    const a = this.table.columns
    a.present[id] = 0
    for (const key of fields) {
      const value = shop[key]
      if (value !== undefined) {
        a[key][id] = value
        a.present[id] |= present[key]
        ;(shop as Partial<Business>)[key] = undefined
      }
    }
    if (Object.hasOwn(shop, branchBinding)) shop[branchBinding] = row
    else
      Object.defineProperty(shop, branchBinding, { value: row, writable: true })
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
        if ((shop as Shop)[branchBinding]?.group === group) this.release(shop)
      this.groups.delete(list)
    }
    this.generation++
    return this.table.page
  }
}
