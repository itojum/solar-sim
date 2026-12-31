import { PopulationColumns } from './populationColumns'
import * as jobFields from './workplaceColumns'
import { specialistShare } from './employment'
import { academic } from './labs'
import { operatorEntry } from './occupations'
import { serviceHiringDelay } from './servicePlots'
import { isService } from './services'
import { calculateSkills, installSkills, type SkillInput } from './skillPlans'
import type { Base, Business, World } from './types'
import { WorkplaceIndex } from './workplaceIndex'
import { WorkplaceColumns, closedState } from './workplaceColumns'

// Neither identity nor row numbers are part of the save format. A restored
// world rebuilds its own membership from the settled objects at first close.
type WorkplaceData = {
  index: WorkplaceIndex
  storage: WorkplaceColumns
  population: PopulationColumns
}
const worlds = new WeakMap<World, WorkplaceData>()
export function workplaceData(w: World) {
  let data = worlds.get(w)
  if (!data) {
    data = {
      index: new WorkplaceIndex(),
      storage: new WorkplaceColumns(),
      population: new PopulationColumns(),
    }
    worlds.set(w, data)
  }
  return data
}

// Temporary columns never cross the worker boundary. Reuse their capacity,
// then freeze just the used ranges in one buffer owned by this month.
let values = new Float64Array(8192)
let levels = new Uint8Array(4096)

function snapshot(
  bases: readonly Base[],
  knowledge: boolean,
  training: boolean,
  data?: WorkplaceData,
): SkillInput {
  let i = 1,
    j = 0
  const groups = data?.index.reconcile(bases, data.storage)
  const columns = data?.storage.columns
  values[0] = bases.length
  for (let site = 0; site < bases.length; site++) {
    const b = bases[site]
    data?.population.bind(b)
    const group = groups?.[site]
    const education = b.serviceMarket?.['教育・職業訓練']
    const ict = b.serviceMarket?.情報通信
    const taught = education?.need ? education.served / education.need : 0
    const connected = ict?.need ? ict.served / ict.need : 0
    const shops = b.businesses
    const gear = b.equipment
    const machines =
      knowledge && taught && connected && gear && shops
        ? (group?.machines ?? Object.keys(gear))
        : undefined
    const sites =
      training && shops ? (group?.sites ?? Object.keys(shops)) : undefined
    const m = machines?.length ?? 0,
      n = sites?.length ?? 0
    const capacity = i + 4 + m + 3 * n
    if (capacity > values.length) {
      const next = new Float64Array(2 * capacity)
      next.set(values)
      values = next
    }
    if (j + m + n > levels.length) {
      const next = new Uint8Array(2 * (j + m + n))
      next.set(levels)
      levels = next
    }
    values[i++] = taught
    values[i++] = connected
    const ends = i
    i += 2
    if (machines && shops && gear) {
      if (group && columns) {
        const ids = group.machineIds
        for (let k = 0; k < m; k++) {
          const id = typeof ids === 'number' ? ids + k : ids[k]
          const jobs = columns.workers[id]
          if (!jobs) continue
          values[i++] = jobs
          levels[j++] = columns.automation[id]
        }
      } else {
        for (const name in gear) {
          const jobs = jobFields.workers(shops[name])
          if (!jobs) continue
          values[i++] = jobs
          levels[j++] = jobFields.automation(gear[name].levels)
        }
      }
    }
    values[ends] = i
    if (sites && shops) {
      const ids = group?.siteIds
      for (let k = 0; k < n; k++) {
        let gap: number, workers: number, automation: number, name: string, x: Business
        if (columns && group && ids !== undefined) {
          const id = typeof ids === 'number' ? ids + k : ids[k]
          const openings = columns.openings[id]
          if (!openings) continue
          workers = columns.workers[id]
          gap = openings - Math.min(workers, columns.trainedLimit[id])
          if (gap <= 0 || columns.state[id] === closedState) continue
          automation = columns.automation[id] || 1
          const slot = group.sites[k]
          name = slot.name
          x = slot.shop!
        } else {
          name = sites[k] as string
          x = shops[name]
          const posts = jobFields.openings(x)
          if (!posts || jobFields.state(x) === '閉鎖') continue
          workers = jobFields.workers(x) ?? 0
          gap = posts - Math.min(workers, jobFields.trainedLimit(x) ?? Infinity)
          if (gap <= 0) continue
          automation = jobFields.automation(gear?.[name]?.levels) ?? 1
        }
        if (academic(name) || serviceHiringDelay(b.plots?.[name], x) >= 3)
          continue
        const level = isService(name) ? 0 : x.manualShift ? 1 : automation
        values[i++] = gap
        values[i++] = specialistShare(name, b, workers, automation)
        values[i++] = level ? operatorEntry(name) : 0
        levels[j++] = level
      }
    }
    values[ends + 1] = i
  }
  const offset = i * Float64Array.BYTES_PER_ELEMENT
  const buffer =
    typeof SharedArrayBuffer === 'function' && globalThis.crossOriginIsolated
      ? new SharedArrayBuffer(offset + j)
      : new ArrayBuffer(offset + j)
  const input = {
    values: new Float64Array(buffer, 0, i),
    levels: new Uint8Array(buffer, offset, j),
  }
  input.values.set(values.subarray(0, i))
  input.levels.set(levels.subarray(0, j))
  return input
}

// First month, newly founded bases and saves predating the plan.
export function currentSkills(b: Base, kind: 'knowledge' | 'training') {
  return calculateSkills(
    snapshot([b], kind === 'knowledge', kind === 'training'),
  )
}

export function captureSkills(w: World, bases: readonly Base[], bind = true) {
  // Isolated step() callers have no controller or export boundary. Do not
  // migrate their public records. Keep an existing controller's page alive.
  const data = bind ? workplaceData(w) : worlds.get(w)
  return installSkills(w, bases, snapshot(bases, true, true, data))
}
