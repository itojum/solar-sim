import * as jobFields from './workplaceColumns'
import { automationRate } from './automation'
import { decisionRow } from './firmDecisions'
import { addedLines } from './pitLines'
import { throughputAt } from './workstations'
import { serviceProductivity } from './serviceProductivity'
import { equipmentRate } from './methods'
import type { ProductionLine } from './products'
import type { Base, Business } from './types'

export function laborEfficiency(
  b: Base,
  name: string,
  line?: Pick<ProductionLine, 'shop' | 'gear'>,
) {
  const x = line ? line.shop : b.businesses?.[name]
  return laborEfficiencyAt(b, name, x, x && jobFields.workplaceRow(x), line)
}

// A missing binding is also a resolved result. Keep it separate from line,
// which distinguishes physical production from a pooled market quote.
export function laborEfficiencyAt(
  b: Base,
  name: string,
  x: Business | undefined,
  jobs: ReturnType<typeof jobFields.workplaceRow>,
  line?: Pick<ProductionLine, 'shop' | 'gear'>,
) {
  const gear = line ? line.gear : b.equipment?.[name]
  // The serviceable structure is retained by routine physical upkeep.
  // The remaining machinery suffers when actual replacement orders lapse.
  // A physical workplace cannot also be a regional cash account.
  const row = jobs || !x ? undefined : decisionRow(x)
  const original = row ? row.columns.originalBase[row.id] : x?.originalBase
  const condition = original
    ? 0.85 + (0.15 * (row ? row.columns.capitalBase[row.id] : (x?.capitalBase ?? 0))) / original
    : 1
  const expansion = row ? row.columns.expansion[row.id] : addedLines(b, x)
  const lines = (condition + expansion) * equipmentRate(gear)
  if (!b.labor || b.unmanned) return lines
  if (!x) return 0
  // Training follows the same row as the workers and openings being priced.
  const staff = row ?? jobs
  const openings = staff ? staff.columns.openings[staff.id] : x.openings
  const workers = staff ? staff.columns.workers[staff.id] : x.workers
  if (!openings || !workers) return 0
  const limit = staff ? staff.columns.trainedLimit[staff.id] : (x.trainedLimit ?? Infinity)
  const coverage = Math.min(1, Math.min(workers, limit) / openings)
  // Only missing work can be recovered. Each trained operator can
  // supervise at most one additional station, even in an advanced plant.
  // Regional production supplies the physical site's line. A separate
  // query against the pooled market must use the firm's opening share.
  const machine = jobFields.machineFor(gear, jobs)
  const tools = jobFields.toolLevelAt(gear, machine)
  const automated = x.manualShift
    ? 0
    : automationRate(
        name,
        jobFields.automationAt(gear, machine) ?? b.labor.automation,
        line || x.robots || !row ? x.robots?.share : row.columns.robotShare[row.id],
      )
  const utilization = coverage + Math.min(coverage, 1 - coverage) * automated
  return (
    throughputAt(b, name, line && line.gear !== b.equipment?.[name] ? undefined : tools ?? null) *
    lines *
    serviceProductivity(x.serviceCoverage, tools) *
    (1 - (staff ? staff.columns.strike[staff.id] : (x.strike ?? 0))) *
    (1 + 0.025 * (b.institutions?.ai ?? 0)) *
    utilization
  )
}
