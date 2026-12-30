import type { Base } from './types'
import type { Plant } from './accounts'
import type { ProductionLine } from './products'
import { substrateGrade } from './substrate'
import {
  firstFactory,
  firstPlant,
  methodGroups,
  names,
} from './workplaceCatalog'

// Two regional values, then four inputs per possible factory. closeMarkets
// overwrites these with a compact list containing only newly produced lots.
const end = firstPlant + names.length
export const gradeWords = 2 + 4 * (end - firstFactory)

export function prepareGrades(
  b: Base,
  p: Plant,
  lines: ProductionLine[],
  enabled: ArrayLike<number>,
  data: Float64Array,
) {
  data[0] = b.households?.spillover ?? 0
  data[1] = p.glassBoards ? substrateGrade : 1
  for (let i = firstFactory, at = 2; i < end; i++, at += 4) {
    if (!enabled[i]) continue
    const line = lines[i]
    const gear = line.gear
    // The opening balance is still intact here, including resident stock.
    data[at] = p.stock[i]
    data[at + 1] = p.quality?.[i] ?? 1
    data[at + 2] = line.shop?.expansion ?? 0
    // Automation has 10 levels. The catalogue places it last, after up to
    // two five-level technologies. Zero identifies missing equipment.
    let code = 0
    if (gear) {
      const fields =
        line.workplace?.method.groups ?? methodGroups(names[i - firstPlant])
      const levels = gear.levels
      code = levels.automation || 1
      if (fields.length > 1) code += 10 * (levels[fields[0]] - 1)
      if (fields.length > 2) code += 50 * (levels[fields[1]] - 1)
    }
    data[at + 3] = code
  }
}

export function applyGrades(p: Plant, data: Float64Array) {
  const stop = 2 + 3 * data[0]
  for (let at = 2; at < stop; at += 3) {
    const i = data[at]
    const q = data[at + 1]
    if (q !== 1 || p.outputGrade)
      (p.outputGrade ??= Array(p.stock.length).fill(1))[i] = q
    if (q !== 1 || p.quality)
      (p.quality ??= Array(p.stock.length).fill(1))[i] = data[at + 2]
  }
}
