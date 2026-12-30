import { relationKey } from './core'
import type { Base, World } from './types'

// Pass the diplomatic facts, not an advance decision. Domestic trade,
// wartime closures and subject-state exceptions have different priorities.
export function frontier(w: World, a: string, b: string) {
  return [
    +(a === b),
    +w.wars.some(
      (t) =>
        (t.attacker === a && t.defender === b) ||
        (t.attacker === b && t.defender === a),
    ),
    +(w.factions[a]?.overlordId === b || w.factions[b]?.overlordId === a),
    w.relations[relationKey(a, b)] ?? -100,
  ]
}
export function siteAccess(w: World, a: string, b?: Base) {
  return [
    ...frontier(w, a, b?.ownerId ?? ''),
    +!!b?.blockade,
    +(b?.status === 'abandoned'),
    +(b?.status === 'evacuating'),
  ]
}
