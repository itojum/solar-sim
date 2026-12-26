import type { Base } from './types'

// Use the current census, not a saved flag. A settlement can grow or
// shrink across either boundary without migrating any financial records.
export function economyScale(b: Base) {
  if (b.unmanned) return 'mine'
  if (b.kind !== 'colony' || b.population >= 1_000_000) return 'city'
  return b.population < 50_000 ? 'outpost' : 'town'
}
