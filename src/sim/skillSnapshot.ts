import { specialistShare } from './employment'
import { academic } from './labs'
import { operatorEntry } from './occupations'
import { serviceHiringDelay } from './servicePlots'
import { isService } from './services'
import { calculateSkills, type SkillBatch, type SkillRows } from './skillPlans'
import type { Base, World } from './types'

function append(
  data: number[],
  b: Base,
  knowledge: boolean,
  training: boolean,
) {
  const education = b.serviceMarket?.['教育・職業訓練']
  const ict = b.serviceMarket?.情報通信
  const taught = education?.need ? education.served / education.need : 0
  const connected = ict?.need ? ict.served / ict.need : 0
  const header = data.length
  data.push(taught, connected, 0, 0)
  if (knowledge && taught && connected) {
    for (const name in b.equipment) {
      const jobs = b.businesses?.[name]?.workers
      if (jobs) data.push(jobs, b.equipment[name].levels.automation)
    }
  }
  data[header + 2] = data.length
  if (training) {
    for (const name in b.businesses) {
      const x = b.businesses[name]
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
          : (b.equipment?.[name]?.levels.automation ?? 1)
      data.push(
        gap,
        specialistShare(name, b),
        level,
        level ? operatorEntry(name) : 0,
      )
    }
  }
  data[header + 3] = data.length
}

// First month, newly founded bases and saves predating the plan.
export function currentSkills(b: Base, kind: 'knowledge' | 'training') {
  const data = [1]
  append(data, b, kind === 'knowledge', kind === 'training')
  return calculateSkills(new Float64Array(data))
}

export function captureSkills(w: World, bases: readonly Base[]): SkillBatch {
  const data = [bases.length]
  const ids: string[] = []
  for (const b of bases) {
    ids.push(b.id)
    append(data, b, true, true)
  }
  const input =
    typeof SharedArrayBuffer === 'function' && globalThis.crossOriginIsolated
      ? new Float64Array(new SharedArrayBuffer(data.length * 8))
      : new Float64Array(data.length)
  input.set(data)
  const batch: SkillBatch = { input }
  let rows: SkillRows | undefined
  // Saving before delivery and missing the deadline must both resolve the
  // same immutable snapshot. JSON and structuredClone persist just the rows.
  w.skillPlan = {
    day: w.day + 30,
    get rows() {
      if (rows) return rows
      const a = (batch.result ??= calculateSkills(input))
      rows = {}
      for (let i = 0, j = 0; i < ids.length; i++, j += 3)
        rows[ids[i]] = [a[j], a[j + 1], a[j + 2]]
      return rows
    },
  }
  return batch
}
