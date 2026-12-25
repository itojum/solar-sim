import type { Base, World } from './types'
import type { Plant } from './accounts'

// Orders inherit a funded 30-day warrant. Unused advances are released before
// the next auction. They are cash returned, not tax revenue or a new loan.
export function releaseWarrants(w: World) {
  const paid: Record<string, { arms: number; works: number }> = {}
  for (const id in w.bases) {
    const p = w.bases[id].plant
    const a = p?.warrant
    if (!a || !p) continue
    const f = w.factions[a.owner]
    const treasury = (f?.mergedInto ? w.factions[f.mergedInto] : f)?.budget
    if (treasury) {
      const key = f.mergedInto ?? f.id
      const settled = (paid[key] ??= { arms: 0, works: 0 })
      settled.arms += a.delivered ?? 0
      settled.works += a.civil ?? 0
      treasury.reserves = Math.max(
        0,
        treasury.reserves - ((a.civil ?? 0) + (a.delivered ?? 0)),
      )
    }
    delete p.warrant
  }
  return paid
}
export const procurementShare = 0.7
export function award(b: Base, defense: number, infrastructure: number) {
  if (!b.plant) return
  b.plant.warrant = {
    owner: b.ownerId,
    arms: defense * procurementShare,
    works: infrastructure * procurementShare,
  }
}
const civil = [22, 23, 25, 26, 27, 33]
const defense = [34, 35, 36, 37, 38]
export function governmentBids(p: Plant, needs: Float64Array) {
  const a = p.warrant
  for (const items of [civil, defense]) {
    const cash = items === civil ? a?.works : a?.arms
    let value = 0
    for (const i of items) value += needs[i] * p.price[i]
    const ratio = cash && value ? Math.min(1, cash / value) : 0
    for (const i of items) needs[i] *= ratio
  }
}
