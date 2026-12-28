import { roll } from './core'
import type { Base } from './types'
import { toolsAt } from './workstations'

// A common technical constraint (transferability of verified workflows)
// and sector-specific difficulties. Separate stream, no effect on world RNG.
export function researchLandscape(seed: number, sectors: readonly string[]) {
  const stream = { rngState: seed ^ 0x9e3779b9 }
  const common = roll(stream)
  return Object.fromEntries(
    sectors.map((name) => {
      const transfer = 0.8 * common + 0.2 * roll(stream)
      return [
        name,
        {
          speed: 0.0005 + 0.005 * transfer ** 2,
          limit: 8 * 2 ** (4 * transfer),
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
) {
  const gear = b.equipment?.[name],
    a = b.academy,
    x = b.businesses?.[name]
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
  const systems = Math.min(1, Math.max(0, toolsAt(b, name) - 0.5))
  const research = Math.min(1, a.power / (a.force * 0.005))
  const effort =
    systems * research * Math.min(1, load) * (b.maintenancePaid ?? 1)
  if (!(effort > 0)) return
  const current = gear.procedures ?? 1
  const speed = field?.speed ?? 0.002
  const limit = field?.limit ?? 16
  // Do not erase established methods on save migration.
  if (current < limit)
    gear.procedures = current + current * speed * effort * (1 - current / limit)
}
export function throughput(b: Base, name: string) {
  const gain = (b.equipment?.[name]?.procedures ?? 1) - 1
  if (!gain || !(b.stock.energy > 0)) return 1
  return (
    1 +
    gain *
      Math.min(1, toolsAt(b, name)) *
      (1 - b.damage) *
      (b.maintenancePaid ?? 1)
  )
}

// Working households can buy managed digital services and continuing
// education. Bundle complexity is limited by local procedures and income.
export function specialistScope(b: Base, name: string, uptake: number) {
  if (
    !['情報通信', '教育・職業訓練', '商業・生活支援', '金融・保険'].includes(
      name,
    )
  )
    return 1
  const trained = Math.min(1, 2 * (b.academy?.education ?? 0))
  return 1 + trained * uptake * (Math.sqrt(throughput(b, name)) - 1)
}
