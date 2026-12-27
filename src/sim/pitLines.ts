import type { Base, Business } from './types'

// One line is the original plant at this site. The pit register is now a
// breakdown of the same equipment, retained for secured loans and old saves.
export function pitShare(b: Base, x?: Business) {
  return x?.pit
    ? x.pit.units /
        Math.max(0.02, b.industry ?? (b.unmanned ? 100 : b.population / 1000))
    : 0
}
export function addedLines(b: Base, x?: Business) {
  return (x?.expansion ?? 0) + (x?.pit && !x.pit.pooled ? pitShare(b, x) : 0)
}
export function plantLines(b: Base, x?: Business) {
  return 1 + addedLines(b, x)
}
