import type { Base, Goods } from './types'

// Baseline daily consumption for one autonomous mining installation. No food,
// passengers or civil services are needed. Water is used as industrial coolant.
export const miningDemand: Goods = {
  water: 9,
  metal: 120,
  energy: 150,
  food: 0,
  fuel: 12,
}
export const miningFacilities = [
  '冷却水再生装置',
  '無人採掘場',
  '地熱発電所',
  '自動倉庫',
  '燃料精製機',
]

export function mine(b: Base, processLoad = 1) {
  // Available power, coolant and fuel constrain the fraction of working machinery.
  const s = b.stock
  const load = Math.min(
    processLoad,
    s.energy / miningDemand.energy,
    s.water / miningDemand.water,
    s.fuel / miningDemand.fuel,
  )
  const planned = Math.max(0, b.balance.metal + miningDemand.metal)
  let lost = planned * (1 - load)
  if (b.deposit) {
    const d = b.deposit
    const made = Math.min(
      planned * load,
      d.remaining,
      Math.max(0, b.reserves.metal - s.metal + miningDemand.metal),
    )
    lost = planned - made
    d.remaining -= made
  }
  const used = Math.min(miningDemand.metal, s.metal + planned - lost)
  s.metal = Math.max(
    0,
    Math.min(b.reserves.metal, s.metal + b.balance.metal - lost),
  )
  b.production = Math.max(0, b.production - lost)
  return used
}
