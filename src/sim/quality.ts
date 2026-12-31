import * as jobFields from './workplaceColumns'
import { decisionRow } from './firmDecisions'
import { substrateGrade } from './substrate'
import { efficiencyGrade } from '../data/efficiency'
import type { ProductionLine } from './products'
import type { Plant } from './accounts'
import type { Base } from './types'
import { factoryFor } from './factories'
import { methodGroups } from './methods'

// Fixed recipe groups make the number of technology fields constant per
// product. Cache only that power, not local damage, wear or invested capital.
const progress: number[][] = []
// Performance per physical unit, relative to an opening model. Equipment must
// actually be installed. Standard commodities are traded by weight/energy.
export function grade(b: Base, i: number, line?: ProductionLine) {
  const name = factoryFor(i)
  const gear = line ? line.gear : name && b.equipment?.[name]
  if (!gear || !name) return 1
  const fields = methodGroups(name)
  let improvement = 0
  for (const k of fields)
    improvement +=
      (k === 'automation' ? efficiencyGrade(jobFields.automation(gear.levels)) : gear.levels[k]) -
      1
  if (!improvement) return 1
  // Performance is embodied in newly produced lots only. A faster chip is
  // useful in a machine, but more fertilizer throughput isn't more food.
  const gain =
    i === 31 || i === 20 || i === 39
      ? 0.025
      : i < 21 || i === 33
        ? 0.06
        : i === 24
          ? 0.46
          : i === 30
            ? 0.09
            : 0.23
  const row = (progress[i] ??= [])
  const increment = (row[improvement] ??=
    (1 + gain) ** (improvement / fields.length) - 1)
  const shop = line ? line.shop : b.businesses?.[name]
  const firm = decisionRow(shop)
  const expansion = firm ? firm.columns.expansion[firm.id] : (shop?.expansion ?? 0)
  const implementation = (1 - b.damage) * (b.maintenancePaid ?? 1)
  const experience =
    (b.households?.spillover ?? 0) * 0.32 + (expansion / (1 + expansion)) * 0.18
  return 1 + increment * implementation * (1 + experience)
}

// Weighted lots, including imports. No per-unit inventory, no repricing of
// existing stock when equipment changes.
export function blend(
  p: Plant,
  i: number,
  held: number,
  incoming: number,
  q: number,
) {
  if (i < 15 || incoming <= 0 || (!p.quality && q === 1)) return
  const values = (p.quality ??= Array(p.stock.length).fill(1))
  const n = Math.max(0, held)
  values[i] = n ? values[i] + (q - values[i]) * (incoming / (n + incoming)) : q
}

export function produceGrade(
  b: Base,
  p: Plant,
  i: number,
  made: number,
  line?: ProductionLine,
  held = p.stock[i],
) {
  if (i < 15) return
  const q = grade(b, i, line) * (i === 24 && p.glassBoards ? substrateGrade : 1)
  if (q !== 1 || p.outputGrade)
    (p.outputGrade ??= Array(p.stock.length).fill(1))[i] = q
  blend(p, i, held, made, q)
}

// Capture before trade so today's purchases cannot revalue yesterday's inputs.
export function captureInputs(p: Plant) {
  if (!p.quality) return
  const values = (p.inputGrade ??= Array(p.stock.length).fill(1))
  for (let i = 15; i < values.length; i++) values[i] = p.quality[i]
}

export function realUnits(p: Plant, i: number) {
  return (
    p.made[i] * (p.outputGrade?.[i] ?? 1) -
    p.inputs[i] * (p.inputGrade?.[i] ?? 1)
  )
}
