import { operatorRequirement } from './occupations'
import { efficiencyGrade } from '../data/efficiency'
import type { World } from './types'

export type SkillRows = Record<
  string,
  [frontier: number, professional: number, technical: number]
>
export type SkillBatch = { input: Float64Array; result?: Float64Array }

const unit = (x: number) => Math.max(0, Math.min(x, 1))

// One stream in base order. Each group contains education and ICT coverage,
// then (jobs, automation) and (gap, professional share, automation, operator
// entry share) ranges. Absolute ends preserve the two independent summation orders.
export function calculateSkills(input: Float64Array) {
  if (
    !Number.isInteger(input[0]) ||
    input[0] < 0 ||
    1 + 4 * input[0] > input.length
  )
    throw RangeError('invalid skill count')
  const out = new Float64Array(input[0] * 3)
  let i = 1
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
      (machines - i) % 2 ||
      (sites - machines) % 4
    )
      throw RangeError('invalid skill ranges')
    let knowledge = 0,
      workers = 0
    while (i < machines) {
      const jobs = input[i++]
      knowledge += jobs * (efficiencyGrade(input[i++]) - 1)
      workers += jobs
    }
    out[k] =
      unit(knowledge / Math.max(1, 4 * workers)) * Math.sqrt(taught * connected)
    while (i < sites) {
      const gap = input[i++]
      out[k + 1] += gap * input[i++]
      const level = input[i++],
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
  if (i !== input.length) throw RangeError('invalid skill packet')
  return out
}

let active: SkillRows | undefined
export function plannedSkills(id: string) {
  return active?.[id]
}

export function withSkills(w: World, run: () => void) {
  const previous = active
  try {
    active = w.skillPlan?.day === w.day ? w.skillPlan.rows : undefined
    run()
  } finally {
    active = previous
  }
}
