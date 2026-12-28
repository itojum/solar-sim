// No simulation hooks. Read the same world used by the game after Bench finishes.
import type { World } from '../src/sim'
export { bodyNames, step } from '../src/sim'
import { createWorld as init } from '../src/sim'
export function createWorld(seed: number) {
  return init(seed)
}
export function report(w: World) {
  const totals = w.chronicle.flatMap((e) =>
    e.peaceTotals ? [e.peaceTotals] : [],
  )
  const cr = w.usdPerCr ?? 1
  const rows = [...totals, ...(w.postwar ?? [])]
  return {
    wars: w.chronicle.filter((e) => e.kind === 'war').length,
    completed: totals.length,
    active: w.postwar?.length ?? 0,
    funded: rows.filter((r) => r.spent > 0).length,
    paying: rows.filter((r) => r.paid > 0).length,
    reconstructionCr: rows.reduce((s, r) => s + r.spent, 0) * cr,
    reparationsCr: rows.reduce((s, r) => s + r.paid, 0) * cr,
  }
}
