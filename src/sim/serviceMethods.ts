import { roll } from './core'
import type { Base } from './types'
import type { Workplace } from './workplaces'
import { toolsAt } from './workstations'

// A common technical constraint (transferability of verified workflows)
// and sector-specific difficulties. Separate stream, no effect on world RNG.
export function researchLandscape(
  seed: number,
  sectors: readonly string[],
  rehearsal = false,
) {
  const stream = { rngState: seed ^ 0x9e3779b9 }
  const common = roll(stream)
  return Object.fromEntries(
    sectors.map((name) => {
      const transfer = 0.8 * common + 0.2 * roll(stream)
      // Keep the opening valuation on the historical technology assumptions.
      if (rehearsal)
        return [
          name,
          {
            speed: 0.0005 + 0.005 * transfer ** 2,
            limit: 8 * 2 ** (4 * transfer),
          },
        ]
      return [
        name,
        {
          speed: 0.00135 + 0.0018 * transfer ** 2,
          limit: 14 * 2 ** (1.8 * transfer),
        },
      ]
    }),
  )
}
export type Landscape = ReturnType<typeof researchLandscape>

// Replication of verified procedures on installed equipment. The academy
// has already paid for labour, power and components at this closing.
export function learnProcedures(
  b: Base,
  name: string,
  load: number,
  field?: Landscape[string],
  site?: Workplace,
) {
  const gear = site ? site.gear : b.equipment?.[name],
    a = b.academy,
    x = site?.shop ?? b.businesses?.[name]
  if (
    !gear ||
    !a?.active ||
    !(a.spent > 0 && a.power > 0 && a.force > 0) ||
    !x?.workers ||
    x.arrears ||
    !(load > 0) ||
    !(b.stock.energy > 0)
  )
    return
  const systems = Math.min(1, Math.max(0, toolsAt(b, name, gear.tools ?? null) - 0.5))
  const research = Math.min(1, a.power / (a.force * 0.005))
  const effort =
    systems * research * Math.min(1, load) * (b.maintenancePaid ?? 1)
  if (!(effort > 0)) return
  const current = gear.procedures ?? 1
  // Reproduce locally documented methods before attempting new ones.
  const known = a.archive?.[name] ?? 1
  const speed = field?.speed ?? 0.002
  const limit = field?.limit ?? 16
  // Do not erase established methods on save migration.
  const advance = current * speed * effort * (1 - current / limit)
  const recovery = (known - current) * 0.05 * effort
  const gain = Math.max(advance, recovery)
  if (gain > 0) gear.procedures = current + gain
}
export function throughput(
  b: Base,
  name: string,
  tools?: number,
  procedures = b.equipment?.[name]?.procedures ?? 1,
) {
  const gain = procedures - 1
  if (!gain || !(b.stock.energy > 0)) return 1
  return (
    1 +
    gain *
      Math.min(1, tools ?? toolsAt(b, name)) *
      (1 - b.damage) *
      (b.maintenancePaid ?? 1)
  )
}

// Working households can buy managed digital services and continuing
// education. Bundle complexity is limited by local procedures and income.
export function specialistScope(
  b: Base,
  name: string,
  uptake: number,
  available?: number,
) {
  if (
    name !== '情報通信' &&
    name !== '教育・職業訓練' &&
    name !== '商業・生活支援' &&
    name !== '金融・保険'
  )
    return 1
  const trained = Math.min(1, 2 * (b.academy?.education ?? 0))
  const capacity = available ?? throughput(b, name)
  // As independently verified procedures accumulate, households can
  // delegate entire task chains instead of individual steps.
  const managed = Math.max(0, capacity - 4) * 0.32
  return 1 + trained * uptake * (Math.sqrt(capacity) - 1 + managed * uptake)
}

// Routine work can be handed off. Staff able to supervise integrated
// processes capture more of the savings as the trained workforce expands.
export function procedurePay(
  b: Base,
  name: string,
  capacity = throughput(b, name),
) {
  const trained = Math.min(1, 2 * (b.academy?.education ?? 0))
  return capacity ** (1 / 3 + 0.5 * trained * (1 - 1 / capacity))
}
