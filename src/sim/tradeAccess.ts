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
  for (const war of w.wars)
    if (
      !war.campaign &&
      ((war.attacker === a && war.defender === b) ||
        (war.attacker === b && war.defender === a))
    )
      return '全面禁輸'
  if (w.factions[a]?.overlordId === b || w.factions[b]?.overlordId === a)
    return '宗主国・属国'
  const trust = w.relations[key] ?? -100
  if (trust <= -45) return '全面禁輸'
  if (trust < -15) return '経済制裁'
  return '通常通商'
}
