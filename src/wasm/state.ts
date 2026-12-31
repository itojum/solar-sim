import type { Plant } from '../sim/accounts'
import type { Goods, World } from '../sim/types'
import { resources as goods } from '../data/economy.json'

const resources = Object.keys(goods)
const columns = [
  'stock',
  'price',
  'unitCost',
  'embeddedFreight',
  'stockFreight',
] as const
const bank = ['cash', 'deposits', 'equity', 'loans', 'stress', 'funding']
const shop = ['reserves', 'payroll', 'arrears']
const merchant = ['merchants']
const loan = ['balance', 'principal', 'merchant', 'missed']
const draw = ['due', 'amount']
const stride = 41
class StateRow extends Float64Array {
  toJSON() {
    return Array.from(this)
  }
}

// Sending a typed view via structured clone would copy the entire Wasm heap.
export function displayPlant(p?: Plant) {
  if (!p) return p
  const view = { ...p }
  for (const k of columns) {
    const r = p[k]
    if (ArrayBuffer.isView(r))
      view[k] = Array.from(r as unknown as Float64Array)
  }
  return view
}

type Slot = {
  optional?: () => void
  offset: number
  seen: number
  release: () => void
}
type StateAPI = { stateStart(): number; reserveState(slots: number): boolean }
export function worldState(
  memory: WebAssembly.Memory,
  exports: WebAssembly.Exports,
  reserve: (end: number) => void,
) {
  const api = exports as unknown as StateAPI
  const base = api.stateStart() / 8
  let heap = new Float64Array(memory.buffer)
  let active: World | undefined
  let generation = 0,
    capacity = 0,
    used = 0
  const free: number[] = []
  const slots = new Set<Slot>()
  const objects = new WeakMap<object, Slot>()
  const rows = new WeakMap<object, Slot>()
  function refresh() {
    if (heap.buffer !== memory.buffer) heap = new Float64Array(memory.buffer)
  }
  function allocate(tag: number) {
    const id = free.pop() ?? used++
    if (id >= capacity) {
      const next = Math.max(512, capacity * 2)
      reserve((base + next * stride) * 8)
      if (!api.reserveState(next))
        throw new RangeError('常駐領域を拡張できません')
      capacity = next
      refresh()
    }
    const offset = base + id * stride + 1
    heap[offset - 1] = tag
    return offset
  }
  function fields(object: object | undefined, keys: string[], tag = 3) {
    if (!object) return
    const existing = objects.get(object)
    if (existing) {
      existing.seen = generation
      return
    }
    const target = object as Record<string, number | undefined>
    const offset = allocate(tag)
    const slot: Slot = {
      offset,
      seen: generation,
      release() {
        for (const key of keys) {
          const desc = Object.getOwnPropertyDescriptor(target, key)
          if (desc?.get)
            Object.defineProperty(target, key, {
              value: target[key],
              writable: true,
              enumerable: true,
              configurable: true,
            })
        }
        objects.delete(object)
      },
    }
    slots.add(slot)
    objects.set(object, slot)
    const optional: number[] = []
    for (let j = 0; j < keys.length; j++) {
      const key = keys[j],
        at = offset + j
      const value = target[key]
      heap[at] = value ?? NaN
      if (value === undefined) {
        optional.push(j)
        continue
      }
      Object.defineProperty(target, key, {
        configurable: true,
        enumerable: true,
        get() {
          if (!heap.byteLength) refresh()
          return heap[at]
        },
        set(v: number) {
          if (!heap.byteLength) refresh()
          heap[at] = v
        },
      })
    }
    if (optional.length)
      slot.optional = () => {
        for (const j of optional) heap[offset + j] = target[keys[j]] ?? NaN
      }
  }
  function column(p: Plant, k: (typeof columns)[number]) {
    const current = p[k]
    if (!current || current.length !== 40) return
    const existing = rows.get(current)
    if (existing) {
      existing.seen = generation
      return
    }
    const offset = allocate(1)
    let view = new StateRow(memory.buffer, offset * 8, 40)
    view.set(current)
    const get = () => {
      if (!view.byteLength) {
        rows.delete(view)
        view = new StateRow(memory.buffer, offset * 8, 40)
        rows.set(view, slot)
      }
      return view
    }
    const set = (value: unknown) =>
      Object.defineProperty(p, k, {
        value,
        enumerable: true,
        configurable: true,
        writable: true,
      })
    const slot: Slot = {
      offset,
      seen: generation,
      release() {
        if (Object.getOwnPropertyDescriptor(p, k)?.get === get)
          set(Array.from(get()))
        rows.delete(view)
      },
    }
    slots.add(slot)
    rows.set(view, slot)
    Object.defineProperty(p, k, {
      configurable: true,
      enumerable: true,
      get,
      set,
    })
  }
  function sweep() {
    for (const slot of slots)
      if (slot.seen !== generation) {
        slot.release()
        heap[slot.offset - 1] = 0
        free.push((slot.offset - 1 - base) / stride)
        slots.delete(slot)
      }
  }
  function clear() {
    refresh()
    generation++
    sweep()
    active = undefined
  }
  function bind(w: World) {
    if (active !== w) {
      clear()
      active = w
    }
    refresh()
    generation++
    for (const id in w.bases) {
      const b = w.bases[id]
      fields(b.stock, resources, 2)
      fields(b.balance, resources, 2)
      fields(b.reserves, resources, 2)
      if (b.merchants !== undefined) fields(b, merchant)
      fields(b.businesses?.商社, shop)
      if (b.plant) for (const k of columns) column(b.plant, k)
    }
    for (const id in w.factions) {
      const b = w.factions[id].bank
      if (!b) continue
      fields(b, bank)
      for (const l of b.book) {
        fields(l, loan)
        if (l.imports) for (const d of l.imports) fields(d, draw)
      }
    }
    sweep()
  }
  return {
    bind,
    clear,
    enter(w: World, closing: boolean) {
      if (active !== w || closing) bind(w)
    },
    address(r: ArrayLike<number> | undefined) {
      return r ? (rows.get(r)?.offset ?? 0) * 8 : 0
    },
    resources(r: Goods) {
      return (objects.get(r)?.offset ?? 0) * 8
    },
    account(o: object | undefined) {
      const slot = o && objects.get(o)
      if (!slot) return 0
      if (!heap.byteLength) refresh()
      slot.optional?.()
      return slot.offset * 8
    },
  }
}
