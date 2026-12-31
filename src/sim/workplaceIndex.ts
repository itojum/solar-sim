import { workplaces, type Workplace } from './workplaces'
import type { Equipment } from './methods'
import type { Base, Business } from './types'

// IDs are local to this world. Changes of owner do not move the physical
// workplace. A cached ID is only valid together with its generation.
export type WorkplaceSlot = {
  readonly id: number
  readonly generation: number
  readonly name: string
  readonly shop?: Business
  readonly gear?: Equipment
  // Keep the previous object available to release even if gear was mutated.
  readonly levels?: Equipment['levels']
}

// Preserve object enumeration order even when a moved site reuses a hole.
// Dense groups need only the first ID. Allocate a gather vector on change.
function order(slots: readonly WorkplaceSlot[]) {
  const start = slots[0]?.id ?? 0
  for (let i = 1; i < slots.length; i++)
    if (slots[i].id !== start + i) return Uint32Array.from(slots, slot => slot.id)
  return start
}

export type SiteIndex = {
  machineIds: number | Uint32Array
  siteIds: number | Uint32Array
  base: Base
  machines: readonly WorkplaceSlot[]
  sites: readonly WorkplaceSlot[]
}

export interface WorkplaceBinding {
  bind(slot: WorkplaceSlot): void
  release(slot: WorkplaceSlot): void
}

type Group = SiteIndex & {
  rows: readonly Workplace[]
  byName: Map<string, WorkplaceSlot>
}
const empty: string[] = []

// The closing already verified shop identity and order. Equipment can
// change independently, including a new levels object on the same machine.
function matches(group: Group, rows: readonly Workplace[], machines: string[]) {
  if (group.rows !== rows || group.machines.length !== machines.length)
    return false
  const gear = group.base.equipment
  for (let i = 0; i < machines.length; i++) {
    const slot = group.machines[i]
    if (
      slot.name !== machines[i] ||
      slot.gear !== gear![slot.name] ||
      slot.levels !== slot.gear!.levels
    )
      return false
  }
  return true
}

export class WorkplaceIndex {
  private groups = new Map<Base, Group>()
  private free: number[] = []
  private size = 0
  private generation = 0

  reconcile(
    bases: readonly Base[],
    binding: WorkplaceBinding,
  ): readonly SiteIndex[] {
    const next = new Map<Base, Group>()
    const added: WorkplaceSlot[] = []
    const result: SiteIndex[] = []
    for (const base of bases) {
      const prior = this.groups.get(base)
      const rows = workplaces(base.businesses)
      const machines = base.equipment ? Object.keys(base.equipment) : empty
      if (prior && matches(prior, rows, machines)) {
        next.set(base, prior)
        result.push(prior)
        continue
      }
      // Keep the row of a surviving name, but invalidate its generation if
      // either member changed. Never match against a reusable regional ID.
      const byName = new Map<string, WorkplaceSlot>()
      const lookup = (name: string, shop?: Business) => {
        const found = byName.get(name)
        if (found) return found
        const old = prior?.byName.get(name)
        const gear =
          base.equipment && Object.hasOwn(base.equipment, name)
            ? base.equipment[name]
            : undefined
        const levels = gear?.levels
        if (
          old &&
          old.shop === shop &&
          old.gear === gear &&
          old.levels === levels
        ) {
          byName.set(name, old)
          return old
        }
        if (old) binding.release(old)
        const slot = {
          id: old?.id ?? this.free.pop() ?? this.size++,
          generation: ++this.generation,
          name,
          shop,
          gear,
          levels,
        }
        byName.set(name, slot)
        added.push(slot)
        return slot
      }
      // Insert shops first, then machines with no corresponding shop.
      const sites = rows.map(({ name, shop }) => lookup(name, shop))
      const equipment = machines.map((name) => lookup(name))
      const group = {
        base, byName, rows, sites,
        machines: equipment,
        siteIds: order(sites),
        machineIds: order(equipment),
      }
      next.set(base, group)
      result.push(group)
    }
    // Release disappearances before binding any additions. A shop can move
    // to a different base or name, even one visited earlier in this pass.
    for (const [base, prior] of this.groups) {
      const group = next.get(base)
      if (group === prior) continue
      for (const [name, slot] of prior.byName) {
        if (group?.byName.has(name)) continue
        binding.release(slot)
        this.free.push(slot.id)
      }
    }
    for (const slot of added) binding.bind(slot)
    this.groups = next
    return result
  }
}
