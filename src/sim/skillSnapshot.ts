import { specialistShare } from './employment'
import { academic } from './labs'
import { operatorEntry } from './occupations'
import { serviceHiringDelay } from './servicePlots'
import { isService } from './services'
import { calculateSkills, installSkills, type SkillInput } from './skillPlans'
import type { Base, World } from './types'

// Temporary columns never cross the worker boundary. Reuse their capacity,
// then freeze just the used ranges in one buffer owned by this month.
let values = new Float64Array(8192)
let levels = new Uint8Array(4096)

function snapshot(
  bases: readonly Base[],
  knowledge: boolean,
  training: boolean,
): SkillInput {
  let i = 1,
    j = 0
  values[0] = bases.length
  for (const b of bases) {
    const education = b.serviceMarket?.['教育・職業訓練']
    const ict = b.serviceMarket?.情報通信
    const taught = education?.need ? education.served / education.need : 0
    const connected = ict?.need ? ict.served / ict.need : 0
    const shops = b.businesses
    const gear = b.equipment
    const machines =
      knowledge && taught && connected && gear && shops
        ? Object.keys(gear)
        : undefined
    const sites = training && shops ? Object.keys(shops) : undefined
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
      for (const name of machines) {
        const jobs = shops[name]?.workers
        if (!jobs) continue
        values[i++] = jobs
        levels[j++] = gear[name].levels.automation
      }
    }
    values[ends] = i
    if (sites && shops) {
      for (const name of sites) {
        const x = shops[name]
        if (!x.openings) continue
        const gap =
          x.openings - Math.min(x.workers ?? 0, x.trainedLimit ?? Infinity)
        if (
          gap <= 0 ||
          academic(name) ||
          x.state === '閉鎖' ||
          serviceHiringDelay(b.plots?.[name], x) >= 3
        )
          continue
        const level = isService(name)
          ? 0
          : x.manualShift
            ? 1
            : (gear?.[name]?.levels.automation ?? 1)
        values[i++] = gap
        values[i++] = specialistShare(name, b)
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

export function captureSkills(w: World, bases: readonly Base[]) {
  return installSkills(w, bases, snapshot(bases, true, true))
}
