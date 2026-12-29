import { installed } from './industry'
import { normal } from './products'
import { pantry } from './spoilage'
import type { Base } from './types'

// Undefined keeps the ordinary market review. Zero means the local trial
// cannot be supplied or cannot cover costs, even if imported stock is cheap.
export function farmTrial(b: Base) {
  const p = b.plant
  if (!p || b.unmanned || b.kind === 'station' || b.balance.food >= 0) return
  const gap = -30 * b.balance.food - b.stock.food - pantry(b)
  if (gap <= 0) return
  const cost = p.productionCost?.[3] ?? p.unitCost?.[3]
  const price = p.price[3] - (p.freight?.[3] ?? 0)
  if (
    !cost ||
    price <= cost * 1.1 ||
    !b.facilities[3]?.level ||
    !b.labor?.force ||
    b.status === 'abandoned'
  )
    return 0
  const c = b.cycles
  const recycled = c?.recoveredNutrients ?? 0
  const water = (c?.farmWater || 0.11) + 0.015 * recycled
  const power = (c?.farmPower || 0.31) + 0.04 * recycled
  // Price only the 35% trial shift. Inputs are still drawn by normal production.
  const capacity = Math.min(
    30 * (b.localLimits?.food ?? 0),
    installed(b) * normal[3],
  )
  const volume = Math.min(
    gap,
    capacity * 0.35 * (1 - b.damage),
    b.stock.water / water,
    b.stock.energy / power,
  )
  return Math.max(0, volume) * (price - cost)
}
