import type { Lot, Workshop } from './plots'

// Keep one market order. Only staffed lines contribute to its recipe.
export function reviewModes(p: Workshop, tight: boolean) {
  for (const l of p.lots) {
    const e = l.employer
    const exposed = e && e.reserves < 3 * (e.payroll ?? 0)
    // The cooperative protects volume until it incurs a loss.
    l.method = p.lots.length < 2 || l.stopped ? undefined :
      (l.result < 0 && (tight || !!l.owner)) || (l.owner && tight && exposed)
        ? '省電力' : '標準'
  }
}
function capacity(l: Lot) {
  return l.stopped ? 0 : (l.weight ?? l.units) * (l.method === '省電力' ? 0.8 : 1)
}
export function workingWeight(l: Lot) {
  return capacity(l) * (1 - (l.employer?.strike ?? 0))
}
export function modeCapacity(p?: Workshop) {
  if (!p || p.lots.length < 2 || p.item < 15) return p?.active ?? 1
  let n = 0
  for (const l of p.lots) n += capacity(l)
  return n / 10
}
export function powerRatio(p?: Workshop) {
  if (!p || p.lots.length < 2) return 1
  let slow = 0, total = 0
  for (const l of p.lots) {
    const n = workingWeight(l)
    total += n
    if (l.method === '省電力') slow += n
  }
  return total ? 1 - 0.15 * slow / total : 1
}
export function powerShare(p: Workshop, l: Lot) {
  return (l.method === '省電力' ? 0.85 : 1) / powerRatio(p)
}
export function adjustPower(recipe: [number, number][], ratio: number) {
  if (ratio === 1) return recipe
  return recipe.map(([i, n]): [number, number] => [i, i === 2 ? n * ratio : n])
}
