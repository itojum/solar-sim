import { YEAR } from './core'
import { conditions } from './environment'
import { monthlyMaintenance, monthlyRepairBill } from './facilities'
import type { Base, Faction } from './types'

// Quote an occupied work site without reviving it. Maintenance peaks at
// 75% damage, above which only the emergency section receives service.
export function reopening(
  b: Base,
  f: Faction,
  transit: number,
  people: number,
) {
  const damage = Math.min(
    1,
    b.damage + (Math.max(0, transit) * conditions[b.bodyId].exposure) / YEAR,
  )
  const failed = b.lastAbandonment?.reason === '生命維持設備の停止'
  if (damage < 0.62 && !failed) return
  const site: Base = {
    ...b,
    status: 'recovering',
    population: people,
    damage: Math.min(0.75, damage),
  }
  // Integrate weather's 0.001*(1+2*damage) daily repair at 80%
  // availability. Allow a closing before the first material delivery.
  const days = Math.max(0, Math.log((1 + 2 * damage) / 2.24) / 0.0016)
  const months = Math.max(7, 1 + Math.ceil(days / 30))
  return {
    months,
    minDays: failed ? 840 : 600,
    material: months * monthlyRepairBill(site, f),
    upkeep: monthlyMaintenance(site, f),
  }
}
