import type { Base } from './types'
import type { Cycles } from './localSupply'

// Compare one unit of installed daily output over 90 days. Available
// stores above the emergency reserve must also cover the other line.
export function reviewSupply(
  b: Base,
  c: Cycles,
  life: number,
  foodYield: number,
  fuelYield: number,
  canSplit: boolean,
) {
  const p = b.plant
  if (!p) return
  const water = Math.max(0, b.stock.water - 0.1 * b.reserves.water) / 90
  const power = Math.max(0, b.stock.energy - 0.1 * b.reserves.energy) / 90
  const price = (i: number) => p.price[i] || p.unitCost?.[i] || 0
  const farm = Math.max(b.normalFood, p.used[3] / 30)
  const fuel = Math.max(c.fuel, p.used[4] / 30)
  const splitBefore = c.electrolysis
  if (!canSplit) c.electrolysis = false
  else if (fuelYield <= 0) c.electrolysis = true
  const value = (
    item: number,
    daily: number,
    yieldRate: number,
    w: number,
    e: number,
    otherWater: number,
    otherPower: number,
    change: boolean,
  ) => {
    const max = daily * yieldRate * (change ? 89 : 90)
    const units = Math.min(
      max,
      w > 0 ? (90 * Math.max(0, water - otherWater)) / w : Infinity,
      (90 * Math.max(0, power - otherPower)) / e,
    )
    return units * (p.price[item] - w * price(0) - e * price(2))
  }
  c.farmSetup = c.fuelSetup = false
  // Retain a high-output option when native light or feedstock is absent.
  if (!b.unmanned && farm > 0) {
    const lit =
      foodYield < 0.8 &&
      b.stock.energy > (c.farmPower === 0.31 ? 0.2 : 0.3) * b.reserves.energy
    const advanced =
      life < 2
        ? '温室栽培'
        : life >= 4
          ? '循環型水耕'
          : lit
            ? '人工光栽培'
            : '温室栽培'
    const current = c.farm !== '温室栽培'
    const score = (high: boolean) =>
      value(
        3,
        farm,
        high
          ? 1
          : foodYield /
              (foodYield + 0.13 * (life - 1) * Math.max(0, 1 - foodYield)),
        high && life >= 4 ? 0.045 : 0.11,
        high ? (lit ? 0.31 : 0.16) : 0.065,
        fuel * c.fuelWater,
        fuel * c.fuelPower,
        current !== high,
      )
    const viable =
      !current || (foodYield > 0 && b.stock.food >= 0.2 * b.reserves.food)
    const switchLine =
      viable && score(!current) > Math.max(0, score(current) * 1.05)
    const next =
      (switchLine ? !current : current) || foodYield <= 0
        ? advanced
        : '温室栽培'
    c.farmSetup = next !== c.farm
    c.farm = next
    c.farmWater = c.farm === '循環型水耕' ? 0.045 : 0.11
    c.farmPower = c.farm === '温室栽培' ? 0.065 : lit ? 0.31 : 0.16
  }
  if (canSplit && fuelYield > 0 && fuel > 0) {
    const score = (split: boolean) =>
      value(
        4,
        fuel,
        split ? 1 : Math.min(1, fuelYield / 0.95),
        split ? 0.85 : 0,
        split ? 0.76 : 0.08,
        farm * c.farmWater,
        farm * c.farmPower,
        split !== c.electrolysis,
      )
    // Do not cut rated fuel supply while dispatches are drawing on reserves.
    const safe =
      !c.electrolysis ||
      fuelYield >= 0.95 ||
      (!b.blockade && b.stock.fuel >= 0.32 * b.reserves.fuel)
    if (
      safe &&
      score(!c.electrolysis) > Math.max(0, score(c.electrolysis) * 1.05)
    ) {
      c.electrolysis = !c.electrolysis
    }
  }
  c.fuelSetup = c.electrolysis !== splitBefore
  c.fuelWater = c.electrolysis ? 0.85 : 0
  c.fuelPower = c.electrolysis ? 0.76 : 0.08
}
