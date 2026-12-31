import { operatorRequirement } from './occupations'
import { efficiencyGrade } from '../data/efficiency'
import type { Base, World } from './types'

export type SkillRows = Record<
  string,
  [frontier: number, professional: number, technical: number]
>
export type SkillInput = { values: Float64Array; levels: Uint8Array }
export type SkillBatch = { input: SkillInput; result?: Float64Array }

const unit = (x: number) => Math.max(0, Math.min(x, 1))

// The values column stores coverage, two end offsets, machine employment
// and vacancy triples (gap, professional share, operator entry share).
// One byte per machine or vacancy holds automation (0 for service jobs).
export function calculateSkills({ values: input, levels }: SkillInput) {
  if (
    !Number.isInteger(input[0]) ||
    input[0] < 0 ||
    1 + 4 * input[0] > input.length
  )
    throw RangeError('invalid skill count')
  const out = new Float64Array(input[0] * 3)
  let i = 1,
    j = 0
  for (let k = 0; k < out.length; k += 3) {
    const taught = unit(input[i++])
    const connected = unit(input[i++])
    const machines = input[i++]
    const sites = input[i++]
    if (
      !Number.isInteger(machines) ||
      !Number.isInteger(sites) ||
      machines < i ||
      sites < machines ||
      sites > input.length ||
      (sites - machines) % 3
    )
      throw RangeError('invalid skill ranges')
    let knowledge = 0,
      workers = 0
    while (i < machines) {
      const jobs = input[i++]
      knowledge += jobs * (efficiencyGrade(levels[j++]) - 1)
      workers += jobs
    }
    out[k] =
      unit(knowledge / Math.max(1, 4 * workers)) * Math.sqrt(taught * connected)
    while (i < sites) {
      const gap = input[i++]
      out[k + 1] += gap * input[i++]
      const level = levels[j++],
        operators = input[i++]
      if (level)
        out[k + 2] +=
          gap *
          Math.max(
            operatorRequirement(operators, level),
            (efficiencyGrade(level) - 1) / 20,
          )
    }
  }
  if (i !== input.length || j !== levels.length)
    throw RangeError('invalid skill packet')
  return out
}

type Plan = NonNullable<World['skillPlan']>
type LivePlan = { offsets: Record<string, number>; batch: SkillBatch }
const live = new WeakMap<Plan, LivePlan>()

function resolve(batch: SkillBatch) {
  return (batch.result ??= calculateSkills(batch.input))
}

export function installSkills(
  w: World,
  bases: readonly Base[],
  input: SkillInput,
) {
  const offsets: Record<string, number> = Object.create(null)
  for (let i = 0; i < bases.length; i++) offsets[bases[i].id] = i * 3
  const batch: SkillBatch = { input }
  let saved: SkillRows | undefined
  // Only a save needs ordinary arrays. A save before delivery and a missed
  // deadline both resolve the immutable input, never the live workplaces.
  w.skillPlan = {
    day: w.day + 30,
    get rows() {
      if (saved) return saved
      const a = resolve(batch)
      saved = {}
      for (const id in offsets) {
        const k = offsets[id]
        saved[id] = [a[k], a[k + 1], a[k + 2]]
      }
      return saved
    },
  }
  live.set(w.skillPlan, { offsets, batch })
  return batch
}

function view(plan: Plan) {
  const pending = live.get(plan)
  if (!pending) return { rows: plan.rows }
  return { offsets: pending.offsets, values: resolve(pending.batch) }
}

let active: ReturnType<typeof view> | undefined
export function plannedSkill(id: string, field: 0 | 1 | 2) {
  if (!active) return
  if (active.rows) return active.rows[id]?.[field]
  const offset = active.offsets[id]
  if (offset !== undefined) return active.values[offset + field]
}

export function withSkills(w: World, run: () => void) {
  const previous = active
  try {
    active = w.skillPlan?.day === w.day ? view(w.skillPlan) : undefined
    run()
  } finally {
    active = previous
  }
}
