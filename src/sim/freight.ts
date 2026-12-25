import { empty, resources } from './core'
import type { World } from './types'
export function freight(w: World) {
  const totals = { earth: empty(), inward: empty(), between: empty() }
  for (const [path, g] of Object.entries(w.flows)) {
    const [a, b] = path.split('|')
    if (a === b) continue
    const dest =
      a === 'earth'
        ? totals.earth
        : b === 'earth'
          ? totals.inward
          : totals.between
    for (const r of resources) dest[r] += g[r]
  }
  return totals
}
export type Freight = ReturnType<typeof freight>
export function breakdown(current: Freight, previous?: Freight) {
  return resources.map((r) => {
    const earth = current.earth[r] - (previous?.earth[r] ?? 0)
    const inward = current.inward[r] - (previous?.inward[r] ?? 0)
    const between = current.between[r] - (previous?.between[r] ?? 0)
    const total = earth + inward + between
    return {
      r,
      earth,
      inward,
      between,
      total,
      share: total > 0 ? (inward + between) / total : null,
    }
  })
}
