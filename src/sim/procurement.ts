import type { Base, World } from './types'
import { material } from './materialId'
import type { Plant } from './accounts'

// Orders inherit a funded 30-day warrant. Unused advances are released before
// the next auction. They are cash returned, not tax revenue or a new loan.
export function releaseWarrants(w: World) {
  const paid: Record<
    string,
    { arms: number; works: number; armsCap: number; worksCap: number }
  > = {}
  for (const id in w.bases) {
    const p = w.bases[id].plant
    const a = p?.warrant
    if (!a || !p) continue
    const f = w.factions[a.owner]
    const treasury = (f?.mergedInto ? w.factions[f.mergedInto] : f)?.budget
    if (treasury) {
      const key = f.mergedInto ?? f.id
      const settled = (paid[key] ??= {
        arms: 0,
        works: 0,
        armsCap: 0,
        worksCap: 0,
      })
      settled.armsCap += a.arms
      settled.worksCap += a.works
      settled.arms += a.delivered ?? 0
      settled.works += a.civil ?? 0
      treasury.reserves = Math.max(
        0,
        treasury.reserves - ((a.civil ?? 0) + (a.delivered ?? 0)),
      )
    }
    p.warrant = undefined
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
const civil = [22, 23, 25, 26, 27]
const constructionShare = 0.75
// A slice of civil procurement pays for local handling after construction.
export const infrastructureShare = 0.1
const defense = [34, 35, 36, 37, 38]
export function governmentBids(p: Plant, needs: Float64Array) {
  const a = p.warrant
  // Projects under way come first; routine equipment shares what is left.
  let left = a?.works ?? 0
  const works = needs[material] * p.price[material]
  if (works > 0) {
    const paid = Math.min(works, constructionShare * left)
    needs[material] *= paid / works
    left -= paid
  }
  left = Math.max(0, left - (a?.works ?? 0) * infrastructureShare)
  for (const items of [civil, defense]) {
    const cash = items === civil ? left : a?.arms
    let value = 0
    for (const i of items) value += needs[i] * p.price[i]
    const ratio = cash && value ? Math.min(1, cash / value) : 0
    for (const i of items) needs[i] *= ratio
  }
}
