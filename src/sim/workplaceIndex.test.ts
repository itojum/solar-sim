import { expect, it } from 'vitest'
import { invalidateWorkplaces, withWorkplaces, workplaces } from './workplaces'
import type { Base, Business } from './types'
import type { Equipment } from './methods'
import { WorkplaceIndex, type WorkplaceSlot } from './workplaceIndex'

function location(fields: Partial<Base>) {
  return fields as Base
}

function shop() {
  return { workers: 2 } as Business
}
function machine() {
  return { levels: { automation: 3 } } as Equipment
}

function fixture() {
  const live = new Map<number, WorkplaceSlot>()
  const events: string[] = []
  const binding = {
    bind(slot: WorkplaceSlot) {
      expect(live.has(slot.id)).toBe(false)
      for (const row of live.values()) {
        if (slot.shop) expect(row.shop).not.toBe(slot.shop)
        if (slot.levels) expect(row.levels).not.toBe(slot.levels)
      }
      live.set(slot.id, slot)
      events.push('bind')
    },
    release(slot: WorkplaceSlot) {
      expect(live.get(slot.id)).toBe(slot)
      live.delete(slot.id)
      events.push('release')
    },
  }
  const index = new WorkplaceIndex()
  return {
    live,
    events,
    reconcile(...bases: Base[]) {
      events.length = 0
      return index.reconcile(bases, binding)
    },
  }
}

it('joins the union without changing either enumeration order or rebinding a changed owner', () => {
  const { reconcile, events, live } = fixture()
  const a = shop(),
    b = shop(),
    c = shop()
  c.state = '閉鎖'
  const base = location({
    businesses: { a, b, c },
    equipment: { b: machine(), a: machine(), d: machine() },
  })
  const other = location({})
  const [first, empty] = reconcile(base, other)
  expect(live.size).toBe(4)
  expect(empty.sites).toHaveLength(0)
  expect(first.sites.map((row) => row.name)).toEqual(['a', 'b', 'c'])
  expect(first.machines.map((row) => row.name)).toEqual(['b', 'a', 'd'])
  expect(first.siteIds).toBe(0)
  expect(first.machineIds).toEqual(new Uint32Array([1, 0, 3]))
  expect(first.sites[0]).toBe(first.machines[1])
  expect(first.sites[1]).toBe(first.machines[0])
  expect(first.sites[2].gear).toBeUndefined()
  expect(first.machines[2].shop).toBeUndefined()

  base.ownerId = 'f2'
  a.workers = 40
  base.equipment!.b.levels.automation = 5
  expect(reconcile(other, base)[1]).toBe(first)
  expect(events).toEqual([])
  base.businesses = { c, b, a }
  const changed = reconcile(base)[0]
  expect(changed.sites[0]).toBe(first.sites[2])
  expect(changed.sites[2]).toBe(first.machines[1])
  expect(events).toEqual([])
})

it('invalidates replaced levels, equipment and businesses even when the keys are unchanged', () => {
  const { reconcile, events } = fixture()
  const gear = machine()
  const base = location({ businesses: { a: shop() }, equipment: { a: gear } })
  const initial = reconcile(base)[0].sites[0]
  const oldLevels = gear.levels
  gear.levels = { ...oldLevels }
  const second = reconcile(base)[0].sites[0]
  expect(initial.levels).toBe(oldLevels)
  expect(second.levels).toBe(gear.levels)
  expect(second.id).toBe(initial.id)
  expect(second.generation).toBeGreaterThan(initial.generation)
  expect(events).toEqual(['release', 'bind'])
  base.equipment!.a = machine()
  const third = reconcile(base)[0].sites[0]
  expect(third.generation).toBeGreaterThan(second.generation)
  base.businesses!.a = shop()
  const fourth = reconcile(base)[0].sites[0]
  expect(fourth.generation).toBeGreaterThan(third.generation)
  delete base.equipment!.a
  const fifth = reconcile(base)[0].sites[0]
  expect(fifth.generation).toBeGreaterThan(fourth.generation)
  expect(fifth.gear).toBeUndefined()
  expect(fifth.shop).toBe(base.businesses!.a)
})

it('recycles vanished IDs with a fresh generation on reopening and after a base disappears', () => {
  const { reconcile, live } = fixture()
  const base = location({ id: 'b1', businesses: { x: shop() } })
  const old = reconcile(base)[0].sites[0]
  delete base.businesses!.x
  reconcile(base)
  expect(live.size).toBe(0)
  base.businesses!.x = shop()
  const reopened = reconcile(base)[0].sites[0]
  expect(reopened.id).toBe(old.id)
  expect(reopened.generation).toBeGreaterThan(old.generation)
  reconcile()
  expect(live.size).toBe(0)
  const restored = reconcile(structuredClone(base))[0].sites[0]
  expect(restored.id).toBe(old.id)
  expect(restored.generation).toBeGreaterThan(reopened.generation)
})

it('unbinds both sides before swapping shops or moving a shop to an earlier base', () => {
  const { reconcile, events } = fixture()
  const a = shop(),
    b = shop()
  const left = location({ businesses: { x: a } })
  const right = location({ businesses: { x: b } })
  reconcile(left, right)
  left.businesses!.x = b
  right.businesses!.x = a
  reconcile(left, right)
  expect(events).toEqual(['release', 'release', 'bind', 'bind'])
  left.businesses!.y = a
  delete right.businesses!.x
  expect(reconcile(left, right)[0].sites[1].shop).toBe(a)
  expect(events).toEqual(['release', 'bind'])
})

it('reuses validated shops through closing, including late replacements and equipment-only changes', () => {
  const { reconcile, events } = fixture()
  let current = shop()
  let reads = 0
  const books = { get a() { reads++; return current } }
  const gear = machine()
  const base = location({ businesses: books, equipment: { b: gear } })
  const first = reconcile(base)[0]
  withWorkplaces(() => {
    workplaces(books)
    const before = reads
    expect(reconcile(base)[0]).toBe(first)
    expect(reads).toBe(before)
    gear.levels = { ...gear.levels }
    const next = reconcile(base)[0]
    expect(next.sites[0]).toBe(first.sites[0])
    expect(next.machines[0]).not.toBe(first.machines[0])
    expect(reads).toBe(before)
    current = shop()
    invalidateWorkplaces(books)
    expect(reconcile(base)[0].sites[0].shop).toBe(current)
    expect(events).toEqual(['release', 'bind'])
  })
  current = shop()
  withWorkplaces(() => {
    expect(reconcile(base)[0].sites[0].shop).toBe(current)
    expect(events).toEqual(['release', 'bind'])
  })
})
