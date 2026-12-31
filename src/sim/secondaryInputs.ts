import * as jobFields from './workplaceColumns'
import type { Base } from './types'
import type { Plant } from './accounts'
import { blend } from './quality'
import { receiveCost } from './costing'

import { substrateGrade } from './substrate'
export { glassSubstrate, substrateGrade } from './substrate'

export function resinRisk(p: Plant) {
  // Price in storage is landed. Add a lead-time premium only to the
  // shortage expected before the next ordinary resin delivery.
  const lead = Math.max(1, Math.min(12, (p.resinDays ?? 30) / 30))
  const need = Math.max(p.target[18], (p.useTrend?.[18] ?? 0) * lead)
  const risk = need > 0 ? Math.max(0, 1 - p.stock[18] / need) : 0
  return 1 + risk * lead
}

export function chooseSubstrate(
  p: Plant,
  navigation: number,
  normal: [number, number][],
  glass: [number, number][],
) {
  if (navigation < 3 || !(p.stock[17] > 0)) return false
  const premium = resinRisk(p)
  function cost(recipe: [number, number][]) {
    let bill = 0
    for (const [i, n] of recipe) {
      const price = p.price[i]
      bill += n * price * (i === 18 ? premium : 1)
    }
    return bill
  }
  // A stopped line may switch immediately. With both supplies present
  // require a real saving to change over and avoid oscillation.
  if (!p.stock[18] && !p.made[18]) return true
  return (
    cost(glass) / substrateGrade < cost(normal) * (p.glassBoards ? 1.05 : 0.95)
  )
}

// Idle electronics operators sort the wiring and mouldings left after
// separate alloy recovery. Pay has already been posted for this shift.
export function sortDurables(b: Base, retired: number) {
  const p = b.plant!,
    shop = b.businesses?.電子部品工場
  if (
    b.kind !== 'colony' ||
    !(retired > 0) ||
    !shop || !jobFields.workers(shop) ||
    jobFields.state(shop) === '閉鎖' ||
    jobFields.state(shop) === '休止' ||
    shop.arrears ||
    !(shop.rate > 0)
  )
    return
  const tech = b.equipment?.電子部品工場?.levels.navigation ?? 1
  if (tech < 2) return
  const idle = Math.max(
    0,
    1 - p.made[24] / Math.max(1e-9, p.available?.[24] ?? 0),
  )
  const labor =
    Math.min(jobFields.workers(shop)!, jobFields.trainedLimit(shop) ?? Infinity) *
    idle *
    (1 - (jobFields.strike(shop) ?? 0)) *
    Math.min(1, shop.rate)
  if (!(labor > 0)) return
  const energyPrice = p.unitCost?.[2] ?? p.price[2]
  const wage = jobFields.wage(shop) ?? 0
  // Disjoint feedstocks. Less than half of the lightest board's copper
  // and less than one third of the casing's resin survive collection.
  const copper = Math.min(
    retired * 0.008,
    Math.max(0, p.target[9] - p.stock[9]),
  )
  const resin = Math.min(retired * 0.1, Math.max(0, p.target[18] - p.stock[18]))
  if (!(copper + resin > 0)) return
  const energy = copper * 2 + resin * 0.8
  const shifts = copper * 0.1 + resin * 0.04
  const cost = energy * energyPrice + shifts * wage
  const value = copper * p.price[9] + resin * p.price[18] * 0.82
  if (!(value > cost)) return
  const rate = Math.min(
    1,
    labor / shifts,
    (b.stock.energy - b.reserves.energy * 0.45) / energy,
  )
  if (!(rate > 0)) return
  function recover(i: number, n: number, kwh: number, work: number) {
    const q = n * rate
    if (!(q > 0)) return
    const power = kwh * q
    b.stock.energy -= power
    p.stock[2] = b.stock.energy
    p.used[2] += power
    p.inputs[2] += power
    ;(p.inputLots ??= []).push(i, 2, power)
    if (i === 18) blend(p, i, p.stock[i], q, 0.82)
    p.stock[i] += q
    receiveCost(b, i, q, power * energyPrice + work * q * wage, 0, 0, false)
  }
  recover(9, copper, 2, 0.1)
  recover(18, resin, 0.8, 0.04)
  b.households!.secondary = {
    copper: copper * rate,
    resin: resin * rate,
    shifts: shifts * rate,
    cost: cost * rate,
    value: value * rate,
  }
}
