import type { Base, Faction, World } from './types'

// Read only the experiment's lagged political preference. No changes to
// identity, dissatisfaction, national values or economic decisions.
export function localIdentity(w: World, b: Base) {
  const probe = (
    w as World & {
      experience?: { active: boolean; rows: Record<string, { shift: number }> }
    }
  ).experience
  return b.identity + (probe?.active ? (probe.rows[b.id]?.shift ?? 0) : 0)
}

export const reviewsRequired = 12

// Political support and the capacity to govern are separate. A short supply
// shock may raise unrest without making the colony ready to govern itself.
export function impediment(w: World, b: Base, f: Faction) {
  if (
    b.kind !== 'colony' ||
    b.unmanned ||
    !b.population ||
    b.status === 'abandoned' ||
    b.ownerId !== f.id
  )
    return '対象外'
  if (f.capitalId === b.id) return '首都'
  if (
    b.status === 'evacuating' ||
    b.blockade ||
    w.wars.some((x) => x.targetId === b.id)
  )
    return '退避・封鎖・侵攻の終了'
  if (localIdentity(w, b) < 69 || b.unrest < 57)
    return '独自性69以上・不満57以上'
  if (b.population < 100000) return '人口10万人以上'
  if (b.status !== 'stable') return '植民地の安定'
  if ((b.maintenancePaid ?? 1) < 0.8) return '保守費の80%以上の支払い'
}

export function supportMonths(w: World, b: Base) {
  const m = b.independence
  return m && m.owner === b.ownerId && w.day - m.day <= 30 ? m.months : 0
}
