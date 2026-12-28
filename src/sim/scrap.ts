import { sortDurables } from './secondaryInputs'
import { receiveCost } from './costing'
import type { Base } from './types'

// A household good uses 0.27 alloy, each alloy 0.88 metal at baseline.
// Recover only half of that path, allowing for lighter designs and losses.
// Never count the metal in electronics or in ships dismantled at the yard.
const recovery = 0.27 * 0.88 * 0.5
const energyPerUnit = 0.4

// Local collection follows the split of the regional books. Recovered stock
// is available next period, without recording a mine sale or fresh extraction.
export function reclaimDurables(b: Base) {
  const h = b.households
  const retired = h?.retiredGoods
  if (!h || !retired) return 0
  h.retiredGoods = 0
  const p = b.plant
  if (!p || !b.population || b.unmanned || b.status === 'abandoned') return 0
  sortDurables(b,retired)
  const metal = Math.min(
    retired * recovery,
    b.reserves.metal - b.stock.metal,
    (b.stock.energy - 0.1 * b.reserves.energy) / energyPerUnit,
  )
  if (!(metal > 0)) return 0
  const energy = metal * energyPerUnit
  b.stock.energy -= energy
  b.stock.metal += metal
  p.stock[1] = b.stock.metal
  p.stock[2] = b.stock.energy
  p.used[2] += energy
  p.inputs[2] += energy
  ;(p.inputLots ??= []).push(1, 2, energy)
  receiveCost(
    b,
    1,
    metal,
    energy * (p.unitCost?.[2] ?? p.price[2]),
    0,
    0,
    false,
  )
  h.recoveredMetal = metal
  return metal
}
