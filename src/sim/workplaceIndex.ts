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

export type SiteIndex = {
  base: Base
  machines: readonly WorkplaceSlot[]
  sites: readonly WorkplaceSlot[]
}

export interface WorkplaceBinding {
  bind(slot: WorkplaceSlot): void
  release(slot: WorkplaceSlot): void
}

type Group = SiteIndex & { byName: Map<string, WorkplaceSlot> }
const empty: string[] = []

// Validate live references as well as order. The key sets can differ, and
// replacing just one object need not change the table or its size.
function matches(group: Group, shops: string[], machines: string[]) {
  const { base, sites } = group
  if (
    sites.length !== shops.length ||
    group.machines.length !== machines.length
  )
    return false
  const books = base.businesses
  const gear = base.equipment
  for (let i = 0; i < shops.length; i++) {
    const slot = sites[i]
    if (slot.name !== shops[i] || slot.shop !== books![slot.name]) return false
  }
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
      const shops = base.businesses ? Object.keys(base.businesses) : empty
      const machines = base.equipment ? Object.keys(base.equipment) : empty
      if (prior && matches(prior, shops, machines)) {
        next.set(base, prior)
        result.push(prior)
        continue
      }
      // Keep the row of a surviving name, but invalidate its generation if
      // either member changed. Never match against a reusable regional ID.
      const byName = new Map<string, WorkplaceSlot>()
      const lookup = (name: string) => {
        const found = byName.get(name)
        if (found) return found
        const old = prior?.byName.get(name)
        const shop =
          base.businesses && Object.hasOwn(base.businesses, name)
            ? base.businesses[name]
            : undefined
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
      const group = {
        base,
        byName,
        sites: shops.map(lookup),
        machines: machines.map(lookup),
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
