import { exportShips } from './shipColumns'
import { exportBank, exportOrder } from './loanLedger'
import { exportEquipment, restoreEmployment, workplaceRow } from './workplaceColumns'
import { exportPopulation } from './populationColumns'
import { exportPlant } from './productionTable'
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
// Reserve a plain undefined slot so structuredClone preserves the shape
// of unbound shops. Only exportShop/exportWorld may publish bound shops.
type Shop = Business & { regionalRow?: Row }
type Row = {
  ledger: BranchLedger
  columns: BranchLedger['table']['columns']
  id: number
  group: Group
}
type Group = {
  created: number
  list: Branch[]
  ids: Uint32Array
  changed: number
  active: number
  result: number
}

// The row reference never travels with the save. The simulation keeps the
// same shop identity and property order, with empty slots for migrated data.
export function branchRow(shop: Shop) {
  return shop.regionalRow
}

function materialize(shop: Business, target: Business) {
  const row = branchRow(shop)
  if (!row) return target
  const a = row.columns
  for (const key of fields)
    (target as Partial<Business>)[key] =
      a.present[row.id] & present[key] ? a[key][row.id] : undefined
  return target
}

export function exportShop(shop: Business) {
  if (!branchRow(shop) && !workplaceRow(shop)) return shop
  const copy: Shop = { ...shop }
  if (branchRow(shop)) copy.regionalRow = undefined
  restoreEmployment(shop, copy)
  return materialize(shop, copy)
}

export function exportWorld(world: World) {
  const bases = { ...world.bases }
  for (const id in bases) {
    const base = exportPopulation(bases[id])
    bases[id] = base
    if (base.plant?.inputs instanceof Float64Array)
      bases[id] = { ...base, plant: exportPlant(base.plant) }
    if (base.equipment) {
      let equipment: typeof base.equipment | undefined
      for (const name in base.equipment) {
        const gear = base.equipment[name]
        const saved = exportEquipment(gear)
        if (saved === gear) continue
        equipment ??= { ...base.equipment }
        equipment[name] = saved
      }
      if (equipment) bases[id] = { ...bases[id], equipment }
    }
    const shops = base.businesses
    if (!shops) continue
    let copy: typeof shops | undefined
    for (const key in shops) {
      const shop = shops[key]
      if (!branchRow(shop) && !workplaceRow(shop)) continue
      copy ??= { ...shops }
      copy[key] = exportShop(shop)
    }
    if (copy) bases[id] = { ...bases[id], businesses: copy }
  }
  const factions = { ...world.factions }
  for (const id in factions) {
    const f = factions[id]
    if (f.bank) factions[id] = { ...f, bank: exportBank(f.bank) }
    if (!f.tradeWindow?.some((row) => row.made instanceof Float64Array)) continue
    factions[id] = {
      ...factions[id],
      tradeWindow: f.tradeWindow.map((row) => ({
        ...row,
        incoming: Array.from(row.incoming),
        made: Array.from(row.made),
        used: Array.from(row.used),
      })),
    }
  }
  const saved = { ...world, bases, factions }
  if (world.ships) saved.ships = exportShips(world.ships)
  if (world.agreements) {
    const agreements = { ...world.agreements }
    for (const key in agreements) agreements[key] = exportOrder(agreements[key])
    saved.agreements = agreements
  }
  return saved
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
  private activeGroups = 0

  private release(shop: Shop) {
    const row = branchRow(shop)!
    materialize(shop, shop)
    shop.regionalRow = undefined
    this.free.push(row.id)
  }

  private reserve(branch: Branch, group: Group) {
    const shop = branch.shop
    const old = branchRow(shop)
    if (old?.ledger === this) {
      old.group = group
      return old.id
    }
    if (old) old.ledger.release(shop)
    const id = this.free.pop() ?? this.size++
    const { columns } = this.table
    if (id === this.table.page.capacity) {
      // Repoint the shared view directory once, including already bound
      // and pending rows. Never overwrite the prior worker's page descriptor.
      const next = facts.grow(this.table, id * 2)
      Object.assign(columns, next.columns)
      this.table = { page: next.page, columns }
    }
    this.pending.push({ branch, row: { ledger: this, columns, id, group } })
    return id
  }

  // Keep the original keys in place for the next save or retirement.
  private bind(branch: Branch, row: Row) {
    const { id } = row
    const shop: Shop = branch.shop
    const source: Partial<Business> = shop
    this.migrated++
    const a = this.table.columns
    a.present[id] = 0
    for (const key of fields) {
      const value = shop[key]
      if (value !== undefined) {
        a[key][id] = value
        a.present[id] |= present[key]
        source[key] = undefined
      }
    }
    shop.regionalRow = row
  }

  previous(list: Branch[]) {
    const known = this.groups.get(list)
    const prior = this.generation - 1
    if (known) return known.active === prior ? known : undefined
    // Rebuilding a district register creates new lists even for unaffected
    // firms. Only the same ordered set of shops can reuse the old totals.
    if (!list.length) return
    const first = branchRow(list[0].shop)
    if (!first || first.ledger !== this) return
    const group = first.group
    const old = group.list
    if (group.active !== prior || old.length !== list.length) return
    for (let i = 0; i < list.length; i++)
      if (old[i].shop !== list[i].shop || old[i].site !== list[i].site) return
    this.groups.delete(old)
    this.groups.set(list, group)
    group.list = list
    return group
  }

  record(list: Branch[]) {
    let group = this.groups.get(list)
    if (!group || group.active < this.generation - 1) {
      group = {
        created: this.generation,
        list,
        ids: new Uint32Array(list.length),
        changed: -1,
        result: -1,
        active: -1,
      }
      for (let i = 0; i < list.length; i++)
        group.ids[i] = this.reserve(list[i], group)
      this.groups.set(list, group)
    }
    if (group.active !== this.generation) {
      group.active = this.generation
      this.activeGroups++
    }
    return group
  }

  // Retire vanished groups only after all moves between groups have completed.
  begin() {
    for (const { branch, row } of this.pending) this.bind(branch, row)
    this.pending.length = 0
    // A register rebuild can replace a list key without retiring its group.
    // Count each group once so ordinary months need no retirement scan.
    if (this.activeGroups !== this.groups.size) {
      for (const group of this.groups.values()) {
        if (group.active === this.generation) continue
        for (const { shop } of group.list)
          if (branchRow(shop)?.group === group) this.release(shop)
        this.groups.delete(group.list)
      }
    }
    this.activeGroups = 0
    this.generation++
    return this.table.page
  }
}
