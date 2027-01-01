import { companyValues, valuesOf, type CompanyValues } from './companyValues'
import type { Base, World } from './types'
import type { Lot, Workshop } from './plots'

function shortage(stock: number, target: number) {
  return target > 0 ? Math.max(0, Math.min(1, 1 - stock / target)) : 0
}

// Value a unit of saved electricity against the throughput forgone.
// The preferences persist. Exposure and demand change each closing.
export function chooseMethod(v: CompanyValues, l: Lot, energy: number, demand: number) {
  const e = l.employer
  const cash = e ? shortage(e.reserves, 6 * (e.payroll ?? 0)) : 0
  const margin = l.result / Math.max(1e-9, l.sales, Math.abs(l.result))
  const saving = 25 + 75 * energy + v.caution * cash +
    (100 - v.horizon) * Math.max(0, -margin)
  const volume = 40 + 60 * Math.max(0, margin) + (v.horizon + 0.2 * (v.publicGood - 50)) * demand
  return 0.15 * saving > 0.2 * volume ? '省電力' : '標準'
}

export function reviewModes(w: World, b: Base, p: Workshop) {
  const energy = shortage(b.stock.energy, b.reserves.energy)
  const demand = shortage(b.plant!.stock[p.item], b.plant!.target[p.item])
  for (const l of p.lots) {
    if (p.lots.length < 2 || l.stopped) {
      l.method = undefined
      continue
    }
    const f = w.companies?.[l.owner]
    const v = f ? valuesOf(w.seed, f) : companyValues(w.seed, b.id + '/' + p.item)
    l.method = chooseMethod(v, l, energy, demand)
  }
}

// Read each multiplier from a double array so V8 sees fractional-capable
// operands even before the first operator switches to low-power mode.
const capacityRates = [1, 0.8] as const
const powerRates = [1, 0.85] as const
function modeIndex(l: Lot) {
  return l.method === '省電力' ? 1 : 0
}
function capacity(l: Lot) {
  return l.stopped ? 0 : (l.weight ?? l.units) * capacityRates[modeIndex(l)]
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
  return powerRates[modeIndex(l)] / powerRatio(p)
}
export function adjustPower(recipe: [number, number][], ratio: number) {
  if (ratio === 1) return recipe
  return recipe.map(([i, n]): [number, number] => [i, i === 2 ? n * ratio : n])
}
