import type { Base, Business } from './types'

// Lines of a plant relative to the one that serves the town: the original one,
// its extensions, and the pits opened for export.
export function pitShare(b: Base, x?: Business) {
  return x?.pit
    ? x.pit.units / (b.industry ?? Math.max(0.02, b.population / 1000))
    : 0
}
export const plantLines = (b: Base, x?: Business) =>
  1 + (x?.expansion ?? 0) + pitShare(b, x)
