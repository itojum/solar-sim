import type { World } from '../src/sim/types'
import { createWorld as init } from '../src/sim/index'
export { step, bodyNames } from '../src/sim/index'
export function createWorld(seed: number) {
  return init(seed)
}
export function report(w: World) {
  const r = w.transshipments
  return {
    ...r,
    pending: r ? r.started - r.delivered - r.lost : 0,
    profitCr: (r?.profit ?? 0) * (w.usdPerCr ?? 1),
    offEarth: Object.values(w.bases).reduce(
      (n, b) => n + (b.bodyId === 'earth' ? 0 : b.population),
      0,
    ),
  }
}
