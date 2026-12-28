import type { OrbitalDepot } from '../sim/orbitalDepot'
import type { Base } from '../sim/types'

export function orbitStatus(day: number, d: OrbitalDepot, b: Base) {
  if (d.retired) return '撤去済み'
  if (day < d.ready || (d.flight && !d.serviceUntil)) return '建設中'
  if ((d.serviceUntil ?? 0) <= day) return '保守停止'
  if (!d.habitat?.people) return '無人集積所'
  if (d.habitat.offer.jobs < d.habitat.people) return '縮小予定'
  if (
    b.blockade ||
    !b.orbitalLink?.crew ||
    b.ownerId !== d.ownerId ||
    b.status === 'abandoned' ||
    b.status === 'evacuating'
  )
    return '送電停止'
  return '有人・送電'
}
