import * as jobFields from './workplaceColumns'
import { automationRate } from './automation'
import { decisionRow } from './firmDecisions'
import { addedLines } from './pitLines'
import { throughputAt } from './workstations'
import { serviceProductivity } from './serviceProductivity'
import { equipmentRate } from './methods'
import type { ProductionLine } from './products'
import type { Base } from './types'

export function laborEfficiency(
  b: Base,
  name: string,
  line?: Pick<ProductionLine, 'shop' | 'gear'>,
) {
  const x = line ? line.shop : b.businesses?.[name]
  const gear = line ? line.gear : b.equipment?.[name]
  // The serviceable structure is retained by routine physical upkeep.
  // The remaining machinery suffers when actual replacement orders lapse.
  const condition = x?.originalBase
    ? 0.85 + (0.15 * (x.capitalBase ?? 0)) / x.originalBase
    : 1
  const row = decisionRow(x)
  const expansion = row ? row.columns.expansion[row.id] : addedLines(b, x)
  const lines = (condition + expansion) * equipmentRate(gear)
  if (!b.labor || b.unmanned) return lines
  if (!x) return 0
  const openings = row ? row.columns.openings[row.id] : jobFields.openings(x)
  const workers = row ? row.columns.workers[row.id] : jobFields.workers(x)
  if (!openings || !workers) return 0
  const coverage = Math.min(
    1,
    Math.min(workers, jobFields.trainedLimit(x) ?? Infinity) / openings,
  )
  // Only missing work can be recovered. Each trained operator can
  // supervise at most one additional station, even in an advanced plant.
  // Regional production supplies the physical site's line. A separate
  // query against the pooled market must use the firm's opening share.
  const automated = x.manualShift
    ? 0
    : automationRate(
        name,
        jobFields.automation(gear?.levels) ?? b.labor.automation,
        line || x.robots || !row ? x.robots?.share : row.columns.robotShare[row.id],
      )
  const utilization = coverage + Math.min(coverage, 1 - coverage) * automated
  return (
    throughputAt(b, name) *
    lines *
    serviceProductivity(x.serviceCoverage, gear?.tools) *
    (1 - (x.strike ?? 0)) *
    (1 + 0.025 * (b.institutions?.ai ?? 0)) *
    utilization
  )
}
