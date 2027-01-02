import { opposed } from './warOrders'
import { relationKey } from './core'
import type { World } from './types'

// These restrictions apply equally to spot sales, contracts, and freight
// dispatched before a diplomatic change. Specific export controls follow.
export function marketAccess(
  w: World,
  a: string,
  b: string,
  key = relationKey(a, b),
) {
  if (a === b) return '国内'
  // In a local war the route check applies the theatre embargo. Do not
  // silently turn the hostility threshold for declaring war into a global
  // embargo. Strategic controls and ratified sanctions still apply.
  for (const war of w.wars)
    if (opposed(war, a, b)) {
      if (!war.campaign || !w.unionLedger) return '全面禁輸'
      return (w.relations[key] ?? -100) < -15 ? '経済制裁' : '通常通商'
    }
  if (w.factions[a]?.overlordId === b || w.factions[b]?.overlordId === a)
    return '宗主国・属国'
  const trust = w.relations[key] ?? -100
  if (trust <= -45) return '全面禁輸'
  if (trust < -15) return '経済制裁'
  return '通常通商'
}
