import { defineTable } from '../storage/soa'
import type { Business } from './types'
import type { Equipment } from './methods'
import type { WorkplaceBinding, WorkplaceSlot } from './workplaceIndex'

const layout = defineTable({
  workers: Float64Array,
  openings: Float64Array,
  trainedLimit: Float64Array,
  generation: Uint32Array,
  present: Uint8Array,
  state: Uint8Array,
  automation: Uint8Array,
})
type Columns = ReturnType<typeof layout.allocate>['columns']
const states = [undefined, '稼働', '減産', '休止', '閉鎖'] as const
const codes: Record<Business['state'], number> = {
  稼働: 1,
  減産: 2,
  休止: 3,
  閉鎖: 4,
}
export const closedState = codes.閉鎖

const position = Symbol('workplace row')
type Row = { id: number; columns: Columns }
type View = { [position]: Row }
export const hasTrainingLimit = 4

export function workplaceRow(shop: Business) {
  return (shop as Business & Partial<View>)[position]
}

// Old saves may omit an optional key. Keep it out of clones and JSON until
// assigned, then expose the same shared descriptor as a regular workplace.
function attach(target: object, row: Row, fields: PropertyDescriptorMap) {
  const previous = (target as Partial<View>)[position]
  if (previous) {
    const old = previous.columns,
      next = row.columns
    if (fields === employment) {
      next.workers[row.id] = old.workers[previous.id]
      next.openings[row.id] = old.openings[previous.id]
      next.trainedLimit[row.id] = old.trainedLimit[previous.id]
      next.state[row.id] = old.state[previous.id]
    } else next.automation[row.id] = old.automation[previous.id]
    // A replacement may carry only one side of the previous pair.
    next.present[row.id] |= old.present[previous.id] & (fields === employment ? 7 : 8)
    ;(target as View)[position] = row
    return
  }
  Object.defineProperty(target, position, { configurable: true, value: row })
  for (const key in fields) {
    const field = fields[key]
    field.set!.call(target, Reflect.get(target, key))
    if (Object.hasOwn(target, key)) Object.defineProperty(target, key, field)
    else
      Object.defineProperty(target, key, {
        configurable: true,
        get: field.get,
        set(value) {
          // A newly assigned key belongs at the end in assignment order.
          Reflect.deleteProperty(this, key)
          Object.defineProperty(this, key, field)
          field.set!.call(this, value)
        },
      })
  }
}

function detach(target: object, fields: PropertyDescriptorMap) {
  // A shop can survive many equipment changes. Keep its property layout
  // stable and move the surviving values off the released page.
  if (Object.getOwnPropertyDescriptor(target, position)?.writable) {
    attach(target, provisional(), fields)
    return
  }
  for (const key in fields) {
    if (Object.prototype.propertyIsEnumerable.call(target, key))
      Object.defineProperty(target, key, {
        configurable: true,
        enumerable: true,
        writable: true,
        value: Reflect.get(target, key),
      })
    else Reflect.deleteProperty(target, key)
  }
  Reflect.deleteProperty(target, position)
}

// Use numeric defaults on the hot path. The object API still distinguishes
// an absent value from an explicit zero or an unlimited number of places.
function count(
  key: 'workers' | 'openings' | 'trainedLimit' | 'automation',
  bit: number,
  empty: number,
) {
  return {
    configurable: true,
    enumerable: true,
    get(this: View) {
      const { columns, id } = this[position]
      return columns.present[id] & bit ? columns[key][id] : undefined
    },
    set(this: View, value: number | undefined) {
      const { columns, id } = this[position]
      columns[key][id] = value ?? empty
      if (value === undefined) columns.present[id] &= ~bit
      else columns.present[id] |= bit
    },
  }
}
const employment = {
  workers: count('workers', 1, 0),
  openings: count('openings', 2, 0),
  trainedLimit: count('trainedLimit', hasTrainingLimit, Infinity),
  state: {
    configurable: true,
    enumerable: true,
    get(this: View) {
      const { columns, id } = this[position]
      return states[columns.state[id]]
    },
    set(this: View, value: Business['state'] | undefined) {
      const { columns, id } = this[position]
      columns.state[id] = value === undefined ? 0 : codes[value]
    },
  },
}
const equipment = { automation: count('automation', 8, 0) }

// Replacing existing data properties with getters turns all the other
// properties of a large shop into dictionary entries in V8. Install the
// shared getters in their original key positions when creating the object.
// Rows allocated before membership is known have generation zero and are
// discarded after first binding. Never reuse a provisional row.
let pending = layout.allocate(256).columns
let cursor = 0
function provisional() {
  if (cursor === pending.present.length) {
    pending = layout.allocate(256).columns
    cursor = 0
  }
  return { columns: pending, id: cursor++ }
}

const dataField = { writable: true, enumerable: true, configurable: true }
let shopShape: PropertyDescriptorMap | undefined
export function prepareWorkplace(shop: Business): Business {
  if (!shopShape) {
    shopShape = { [position]: { writable: true, configurable: true } }
    for (const key of Object.keys(shop)) shopShape[key] = dataField
    Object.assign(shopShape, employment)
  }
  const next = Object.create(Object.prototype, shopShape)
  next[position] = provisional()
  return Object.assign(next, shop)
}

export function prepareLevels(levels: Equipment['levels']) {
  if (!Object.hasOwn(levels, 'automation')) return levels
  const next = {} as Equipment['levels'] & View
  Object.defineProperty(next, position, {
    configurable: true,
    writable: true,
    value: provisional(),
  })
  for (const key of Object.keys(levels) as (keyof typeof levels)[]) {
    if (key === 'automation')
      Object.defineProperty(next, key, equipment.automation)
    next[key] = levels[key]
  }
  return next
}

function bound(target?: object) {
  const row = (target as Partial<View> | undefined)?.[position]
  return row && row.columns.generation[row.id] !== 0
}

export class WorkplaceColumns implements WorkplaceBinding {
  private table = layout.allocate(
    4096,
    typeof SharedArrayBuffer === 'function' &&
      globalThis.crossOriginIsolated === true,
  )
  readonly columns = this.table.columns

  get page() {
    return this.table.page
  }

  bind({ id, generation, shop, levels }: WorkplaceSlot) {
    const a = this.columns
    if (id >= this.page.capacity) {
      const next = layout.grow(
        this.table,
        Math.max(id + 1, this.page.capacity * 2),
      )
      // Keep the directory held by existing accessors across a resize.
      Object.assign(a, next.columns)
      this.table = { columns: a, page: next.page }
    }
    if (a.generation[id] === generation) return
    if (a.generation[id] || bound(shop) || bound(levels))
      throw Error('workplace is already bound')
    a.generation[id] = generation
    a.present[id] = 0
    const row = { id, columns: a }
    if (shop) attach(shop, row, employment)
    else {
      a.workers[id] = a.openings[id] = a.state[id] = 0
      a.trainedLimit[id] = Infinity
    }
    if (levels) attach(levels, row, equipment)
    else a.automation[id] = 0
  }

  release({ id, generation, shop, levels }: WorkplaceSlot) {
    const a = this.columns
    if (a.generation[id] !== generation) return
    if (shop) detach(shop, employment)
    if (levels) detach(levels, equipment)
    a.generation[id] = 0
  }
}
