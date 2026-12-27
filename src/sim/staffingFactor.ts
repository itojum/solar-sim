import { throughputAt } from './workstations'
import { serviceProductivity } from './serviceProductivity'
import { efficiencyGrade } from '../data/efficiency'
import { pitShare } from './pitLines'
import { equipmentRate } from './methods'
import type { ProductionLine } from './products'
import type { Base } from './types'

export function laborEfficiency(b: Base, name: string, line?: ProductionLine) {
  const x = line ? line.shop : b.businesses?.[name]
  const gear = line ? line.gear : b.equipment?.[name]
  // The serviceable structure is retained by routine physical upkeep.
  // The remaining machinery suffers when actual replacement orders lapse.
  const condition = x?.originalBase
    ? 0.85 + (0.15 * (x.capitalBase ?? 0)) / x.originalBase
    : 1
  const lines =
    (condition + (x?.expansion ?? 0) + pitShare(b, x)) * equipmentRate(gear)
  if (!b.labor || b.unmanned) return lines
  if (!x) return 0
  if (!x.openings || !x.workers) return 0
  const coverage = Math.min(
    1,
    Math.min(x.workers, x.trainedLimit ?? Infinity) / x.openings,
  )
  return (
    throughputAt(b, name) *
    lines *
    serviceProductivity(x.serviceCoverage, gear?.tools) *
    (1 - (x.strike ?? 0)) *
    (1 + 0.025 * (b.institutions?.ai ?? 0)) *
    (coverage +
      (1 - coverage) *
        0.15 *
        (efficiencyGrade(gear?.levels.automation ?? b.labor.automation) - 1))
  )
}
