import { efficiencyGrade } from '../data/efficiency'
import { pitShare } from './pitLines'
import { methodAutomation, retrofitRate } from './methods'
import type { Base } from './types'

export function laborEfficiency(b: Base, name: string) {
  const x = b.businesses?.[name]
  // The serviceable structure is retained by routine physical upkeep.
  // The remaining machinery suffers when actual replacement orders lapse.
  const condition = x?.originalBase
    ? 0.85 + (0.15 * (x.capitalBase ?? 0)) / x.originalBase
    : 1
  const lines = (condition + (x?.expansion ?? 0) + pitShare(b, x)) * retrofitRate(b, name)
  if (!b.labor || b.unmanned) return lines
  if (!x) return 0
  if (!x.openings || !x.workers) return 0
  const coverage = Math.min(
    1,
    Math.min(x.workers, x.trainedLimit ?? Infinity) / x.openings,
  )
  return (
    lines *
    (1 + 0.025 * (b.institutions?.ai ?? 0)) *
    (coverage +
      (1 - coverage) *
        0.15 *
        (efficiencyGrade(methodAutomation(b, name, b.labor.automation)) - 1))
  )
}
