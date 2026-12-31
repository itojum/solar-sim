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
  tools: Uint8Array,
  procedures: Float64Array,
  cluster: Float64Array,
  commissioned: Float64Array,
  samples: Uint8Array,
  head: Uint8Array,
  gearPresent: Uint8Array,
})
type Columns = ReturnType<typeof layout.allocate>['columns']
export const workplaceStates = [undefined, '稼働', '減産', '休止', '閉鎖'] as const
const codes: Record<Business['state'], number> = {
  稼働: 1,
  減産: 2,
  休止: 3,
  閉鎖: 4,
}
export const runningState = codes.稼働
export const reducedState = codes.減産
export const pausedState = codes.休止
export const closedState = codes.閉鎖

// Cache invalidation only. Cell writes and page growth keep row identities.
export let employmentRevision = 0
const position = Symbol('workplace row')
type Row = { id: number; columns: Columns; gear?: Equipment; levels?: Levels }
type View = { [position]: Row }
export const hasTrainingLimit = 4

export function workplaceRow(shop: Business) {
  return (shop as Business & Partial<View>)[position]
}

type Levels = Equipment['levels']

// Zero denotes an absent state, including vacant production slots.
export function stateCode(shop?: Business) {
  const row = (shop as Business & Partial<View>)?.[position]
  return row ? row.columns.state[row.id] : shop?.state ? codes[shop.state] : 0
}

// Reserve the original property positions for serialization. Live rows use
// only their numeric cells. Independent settlement accounts and new shops
// have no row until the first closing.
function link(target: object, row: Row) {
  Object.defineProperty(target, position, { value: row, writable: true })
}

export function state(shop: Business): Business['state']
export function state(shop?: Business): Business['state'] | undefined
export function state(shop?: Business) {
  const row = (shop as Business & Partial<View>)?.[position]
  return row ? workplaceStates[row.columns.state[row.id]] : shop?.state
}

export function setState(shop: Business, value: Business['state'], row = workplaceRow(shop)) {
  if (row) {
    if (value !== undefined && !Object.hasOwn(shop, 'state')) shop.state = undefined!
    row.columns.state[row.id] = value === undefined ? 0 : codes[value]
  } else shop.state = value
  return value
}

export function workers(shop?: Business) {
  const row = (shop as Business & Partial<View>)?.[position]
  if (!row) return shop?.workers
  const { columns, id } = row
  return columns.present[id] & 1 ? columns.workers[id] : undefined
}

export function setWorkers(shop: Business, value: number | undefined, row = workplaceRow(shop)) {
  if (row) {
    const { columns, id } = row
    if (value !== undefined && !('workers' in shop)) shop.workers = undefined!
    columns.workers[id] = value ?? 0
    if (value === undefined) columns.present[id] &= ~1
    else columns.present[id] |= 1
  } else shop.workers = value
  return value
}

export function openings(shop?: Business) {
  const row = (shop as Business & Partial<View>)?.[position]
  if (!row) return shop?.openings
  const { columns, id } = row
  return columns.present[id] & 2 ? columns.openings[id] : undefined
}

export function setOpenings(shop: Business, value: number | undefined, row = workplaceRow(shop)) {
  if (row) {
    const { columns, id } = row
    if (value !== undefined && !('openings' in shop)) shop.openings = undefined!
    columns.openings[id] = value ?? 0
    if (value === undefined) columns.present[id] &= ~2
    else columns.present[id] |= 2
  } else shop.openings = value
  return value
}

export function trainedLimit(shop?: Business) {
  const row = (shop as Business & Partial<View>)?.[position]
  if (!row) return shop?.trainedLimit
  const { columns, id } = row
  return columns.present[id] & hasTrainingLimit ? columns.trainedLimit[id] : undefined
}

export function setTrainedLimit(shop: Business, value: number | undefined, row = workplaceRow(shop)) {
  if (row) {
    const { columns, id } = row
    if (value !== undefined && !('trainedLimit' in shop)) shop.trainedLimit = undefined!
    columns.trainedLimit[id] = value ?? Infinity
    if (value === undefined) columns.present[id] &= ~hasTrainingLimit
    else columns.present[id] |= hasTrainingLimit
  } else shop.trainedLimit = value
  return value
}

export function automation(levels: Levels): number
export function automation(levels?: Levels): number | undefined
export function automation(levels?: Levels) {
  const row = (levels as Levels & Partial<View>)?.[position]
  if (!row) return levels?.automation
  const { columns, id } = row
  return columns.present[id] & 8 ? columns.automation[id] : undefined
}

export function setAutomation(levels: Levels, value: number | undefined) {
  const row = (levels as Levels & Partial<View>)[position]
  if (row) {
    const { columns, id } = row
    if (value !== undefined && !Object.hasOwn(levels, 'automation')) levels.automation = undefined!
    columns.automation[id] = value ?? 0
    if (value === undefined) columns.present[id] &= ~8
    else columns.present[id] |= 8
  } else levels.automation = value!
  return value
}

export function level(levels: Levels, key: keyof Levels) {
  return key === 'automation' ? automation(levels) : levels[key]
}

export function restoreEmployment(shop: Business, target: Business) {
  if (!workplaceRow(shop)) return
  if ('state' in shop || state(shop) !== undefined) target.state = state(shop)
  if ('workers' in shop || workers(shop) !== undefined) target.workers = workers(shop)
  if ('openings' in shop || openings(shop) !== undefined) target.openings = openings(shop)
  if ('trainedLimit' in shop || trainedLimit(shop) !== undefined)
    target.trainedLimit = trainedLimit(shop)
}

const equipmentFields = ['tools', 'procedures', 'cluster', 'commissioned', 'samples', 'head'] as const
type EquipmentField = (typeof equipmentFields)[number]
const gearFlags = { tools: 1, procedures: 2, cluster: 4, commissioned: 8, samples: 16, head: 32 }

export function equipmentRow(gear?: Equipment) {
  return (gear as (Equipment & Partial<View>) | undefined)?.[position]
}

// A shop can replace equipment before the next registration. Reuse the
// employment row only while it still identifies this particular machine.
export function machineFor(gear: Equipment | undefined, jobs: Row | undefined) {
  return jobs && jobs.gear === gear ? (gear ? jobs : undefined) : equipmentRow(gear)
}

export function automationAt(gear: Equipment | undefined, row: Row | undefined) {
  if (!row || !row.levels || row.levels !== gear?.levels) return automation(gear?.levels)
  return row.columns.present[row.id] & 8 ? row.columns.automation[row.id] : undefined
}

export function toolLevel(gear?: Equipment) {
  return toolLevelAt(gear, equipmentRow(gear))
}

export function toolLevelAt(gear: Equipment | undefined, row: Row | undefined) {
  if (!row) return gear?.tools
  const { id, columns } = row
  return columns.gearPresent[id] & gearFlags.tools ? columns.tools[id] as Equipment['tools'] : undefined
}

export function procedureLevel(gear?: Equipment) {
  const row = equipmentRow(gear)
  if (!row) return gear?.procedures
  const { id, columns } = row
  return columns.gearPresent[id] & gearFlags.procedures ? columns.procedures[id] : undefined
}

// Zero is also the neutral production and costing multiplier input.
export function clusterStrength(gear?: Equipment) {
  const row = equipmentRow(gear)
  return row ? row.columns.cluster[row.id] : gear?.cluster ?? 0
}

export function setEquipment<K extends EquipmentField>(
  gear: Equipment, key: K, value: Equipment[K], row = equipmentRow(gear),
) {
  if (!row) {
    gear[key] = value
    return
  }
  const { id, columns } = row
  columns[key][id] = value ?? 0
  if (value === undefined) columns.gearPresent[id] &= ~gearFlags[key]
  else {
    columns.gearPresent[id] |= gearFlags[key]
    if (!(key in gear)) gear[key] = undefined!
  }
}

export function setSampleWindow(gear: Equipment, row: Row | undefined, samples: number, head: number) {
  const mask = gearFlags.samples | gearFlags.head
  if (row && (row.columns.gearPresent[row.id] & mask) === mask) {
    row.columns.samples[row.id] = samples
    row.columns.head[row.id] = head
    return
  }
  setEquipment(gear, 'samples', samples, row)
  setEquipment(gear, 'head', head, row)
}

function restoreEquipment(gear: Equipment, target: Equipment) {
  const row = equipmentRow(gear)
  if (!row) return
  const { id, columns } = row
  for (const key of equipmentFields)
    if (columns.gearPresent[id] & gearFlags[key])
      (target as Record<EquipmentField, number>)[key] = columns[key][id]
}

export function exportEquipment(gear: Equipment) {
  const levels = gear.levels as Levels & Partial<View>
  if (!levels[position] && !equipmentRow(gear)) return gear
  const saved = { ...gear }
  restoreEquipment(gear, saved)
  if (levels[position]) {
    saved.levels = { ...levels }
    if ('automation' in levels || automation(levels) !== undefined)
      saved.levels.automation = automation(levels)
  }
  return saved
}

function bound(target?: object) {
  return (target as Partial<View> | undefined)?.[position]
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

  bind({ id, generation, shop, gear, levels }: WorkplaceSlot) {
    const a = this.columns
    if (id >= this.page.capacity) {
      const next = layout.grow(
        this.table,
        Math.max(id + 1, this.page.capacity * 2),
      )
      // Keep the directory held by existing rows across a resize.
      Object.assign(a, next.columns)
      this.table = { columns: a, page: next.page }
    }
    if (a.generation[id] === generation) return
    if (a.generation[id] || bound(shop) || bound(gear) || bound(levels))
      throw Error('workplace is already bound')
    a.generation[id] = generation
    a.present[id] = 0
    const row = { id, columns: a, gear, levels }
    if (shop) {
      link(shop, row)
      employmentRevision++
      setWorkers(shop, shop.workers)
      setOpenings(shop, shop.openings)
      setTrainedLimit(shop, shop.trainedLimit)
      setState(shop, shop.state)
      if ('workers' in shop) shop.workers = undefined
      if ('openings' in shop) shop.openings = undefined
      if ('trainedLimit' in shop) shop.trainedLimit = undefined
      if ('state' in shop) shop.state = undefined!
    } else {
      a.workers[id] = a.openings[id] = a.state[id] = 0
      a.trainedLimit[id] = Infinity
    }
    a.gearPresent[id] = 0
    if (gear) {
      link(gear, row)
      for (const key of equipmentFields) {
        setEquipment(gear, key, gear[key], row)
        if (key in gear) gear[key] = undefined!
      }
    }
    if (levels) {
      link(levels, row)
      setAutomation(levels, levels.automation)
      if ('automation' in levels) levels.automation = undefined!
    } else a.automation[id] = 0
  }

  release({ id, generation, shop, gear, levels }: WorkplaceSlot) {
    const a = this.columns
    if (a.generation[id] !== generation) return
    if (shop) {
      restoreEmployment(shop, shop)
      employmentRevision++
      ;(shop as Business & Partial<View>)[position] = undefined
    }
    if (levels) {
      if ('automation' in levels || automation(levels) !== undefined)
        levels.automation = automation(levels)
      ;(levels as Levels & Partial<View>)[position] = undefined
    }
    if (gear) {
      restoreEquipment(gear, gear)
      ;(gear as Equipment & Partial<View>)[position] = undefined
    }
    a.generation[id] = 0
  }
}

export function adjustWorkers(shop: Business, delta: number, row = workplaceRow(shop)) {
  if (row) row.columns.workers[row.id] += delta
  else shop.workers! += delta
}
