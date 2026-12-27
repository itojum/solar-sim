import type { World } from '../sim/types'

// Even after mergers, leave at least one other living country off screen.
// A single surviving country can still be inspected on its own.
export function countryLimit(w: World) {
  const count = Object.values(w.factions).filter(
    (f) => !f.mergedInto && !f.extinct,
  ).length
  return Math.max(1, Math.min(4, count - 1))
}
