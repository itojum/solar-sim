import { reviewSupply } from './supplyReturn'
import { bodies, clamp } from './core'
import { installedTech } from './methods'
import { recoveredShare } from './nutrients'
import { basicRate } from './basicCatalog'
import type { Base, Faction } from './types'

// Quantities are in the simulation's commodity units (not tonnes). Process
// parameters below are tuning assumptions. No stock is credited at planning.
export type Cycles = {
  farmSetup?: boolean
  fuelSetup?: boolean
  reviewed?: boolean
  fertilizer: number
  recoveredNutrients?: number
  waterRecovery: number
  oxygenRecovery: number
  oxygenUsed: number
  oxygenReturned: number
  oxygenCoverage: number
  oxygenReserve: number
  farm: '温室栽培' | '人工光栽培' | '循環型水耕'
  ice: boolean
  electrolysis: boolean
  waterPower: number
  farmPower: number
  farmWater: number
  fuelPower: number
  fuelWater: number
  extracted: number
  fuel: number
  recycled: number
  powerInput: number
  waterInput: number
  lostWater: number
  lostFood: number
  lostFuel: number
  load: number
}

export function planSupply(b: Base, f: Faction, closing = false) {
  if (b.kind === 'city') return
  const c = (b.cycles ??= {
    fertilizer: 1,
    waterRecovery: 0,
    oxygenRecovery: 0,
    oxygenUsed: 0,
    oxygenReturned: 0,
    oxygenCoverage: 1,
    // Emergency oxygen issued with the founding capsule. Never replenished
    // by reactivation, ownership changes or an equipment upgrade.
    oxygenReserve: (b.population / 1000) * 0.08 * 4,
    farm: '温室栽培',
    ice: false,
    electrolysis: false,
    waterPower: 0,
    farmPower: 0,
    farmWater: 0,
    fuelPower: 0,
    fuelWater: NaN,
    extracted: 0,
    fuel: 0,
    recycled: 0,
    powerInput: 0,
    waterInput: 0,
    lostWater: 0,
    lostFood: 0,
    lostFuel: 0,
    load: 1,
  })
  const water = installedTech(b, 0, f),
    agri = installedTech(b, 3, f)
  const yieldFactors = bodies[b.bodyId].yield
  const operable =
    Math.min(1, basicRate(b, 0)) * (1 - b.damage) * (b.maintenancePaid ?? 1)
  // Domestic waste water, or the coolant of a robotic mine.
  c.waterRecovery = [0, 0, 0.28, 0.48, 0.64, 0.78][water.life] * operable
  c.oxygenRecovery = b.unmanned
    ? 0
    : [0, 0, 0, 0.3, 0.55, 0.75][water.life] * operable
  c.recoveredNutrients = recoveredShare(b, agri.life)
  c.ice =
    !b.ring && b.kind === 'colony' && water.mining >= 2 && yieldFactors[0] > 0
  c.waterPower = c.ice ? 0.105 : 0.04
  if (b.kind === 'colony' && !b.ring && b.plant && (closing || c.reviewed)) {
    if (closing) {
      reviewSupply(
        b,
        c,
        agri.life,
        yieldFactors[3],
        yieldFactors[4],
        installedTech(b, 4, f).life >= 2,
      )
      c.reviewed = true
    }
    return
  }
  // A local fuel refinery either processes a native feedstock or splits
  // water. Choose using delivered prices, including inherited freight.
  const prices = b.plant?.unitCost
  const splitCost = (prices?.[0] ?? 1) * 0.85 + (prices?.[2] ?? 0.55) * 0.76
  const shortage = b.stock.fuel < 0.32 * b.reserves.fuel || !!b.blockade
  c.electrolysis =
    b.kind === 'colony' &&
    installedTech(b, 4, f).life >= 2 &&
    (yieldFactors[4] < 0.45 ||
      shortage ||
      splitCost < (prices?.[4] ?? 2.2) * 0.85)
  c.fuelWater = c.electrolysis ? 0.85 : 0
  c.fuelPower = c.electrolysis ? 0.76 : 0.08
  // At dim sites artificial light trades scarce land for power. Fall back
  // to passive greenhouses when energy cannot cover the extra shift.
  const lit =
    agri.life >= 2 &&
    yieldFactors[3] < 0.8 &&
    b.stock.energy > 0.25 * b.reserves.energy
  c.farm = agri.life >= 4 ? '循環型水耕' : lit ? '人工光栽培' : '温室栽培'
  c.farmPower = c.farm === '温室栽培' ? 0.065 : lit ? 0.31 : 0.16
  c.farmWater = c.farm === '循環型水耕' ? 0.045 : 0.11
}

// Previous closing's actual respiration bounds this period's recoverable
// oxygen, even when new immigrants suddenly double the population.
export function recoverOxygen(b: Base, gross: number) {
  const c = b.cycles
  if (!c || !b.plant || b.unmanned) return gross
  const p = b.plant
  const recovered = Math.min(
    gross * c.oxygenRecovery,
    c.oxygenUsed * c.oxygenRecovery,
    Math.max(0, b.stock.energy - 0.1 * b.reserves.energy) / 0.4,
  )
  c.oxygenReturned = recovered
  b.stock.energy -= recovered * 0.4
  p.stock[2] = b.stock.energy
  p.used[2] += recovered * 0.4
  p.inputs[2] += recovered * 0.4
  if (recovered > 0) p.inputLots?.push(5, 2, recovered * 0.4)
  return gross - recovered
}

export function breathe(b: Base, fresh: number, ordered: number) {
  const c = b.cycles
  if (!c || b.unmanned) return
  const reserve = Math.min(c.oxygenReserve, Math.max(0, ordered - fresh))
  c.oxygenReserve -= reserve
  c.oxygenUsed = fresh + c.oxygenReturned + reserve
  c.oxygenCoverage =
    ordered + c.oxygenReturned > 0
      ? Math.min(1, c.oxygenUsed / (ordered + c.oxygenReturned))
      : 1
}

// Refining has already reserved its share of the opening inventory. Use
// the remaining water and energy once. Neither today's oxygen, fuel nor
// today's waste water can be used to bootstrap its own production.
export function operateSupply(
  b: Base,
  c: Cycles,
  refineryLoad: number,
  householdWater: number,
) {
  const stock = b.stock
  const unallocated = Math.max(
    0,
    stock.water - refineryLoad * (b.industrialInputs?.water ?? 0),
  )
  const freeWater = Math.max(0, unallocated - householdWater)
  const freePower = Math.max(
    0,
    stock.energy -
      Math.max(
        refineryLoad * (b.industrialInputs?.energy ?? 0),
        -b.balance.energy - b.energyDelta,
      ),
  )
  const food = Math.max(0, b.normalFood + b.foodDelta)
  const reuse = Math.min(unallocated, householdWater) * c.waterRecovery
  const farmPower = c.farmPower + 0.04 * (c.recoveredNutrients ?? 0)
  const power =
    reuse * 0.12 +
    c.extracted * c.waterPower +
    food * farmPower +
    c.fuel * c.fuelPower
  const fraction = power ? Math.min(1, freePower / power) : 1
  const fresh = food * (c.farmWater + 0.015 * (c.recoveredNutrients ?? 0)) + c.fuel * c.fuelWater
  const wet = fresh ? Math.min(fraction, freeWater / fresh) : fraction
  c.waterInput = fresh * wet
  c.powerInput =
    (reuse * 0.12 + c.extracted * c.waterPower) * fraction +
    (food * farmPower + c.fuel * c.fuelPower) * wet
  c.recycled = reuse * fraction
  c.lostWater = c.extracted * (1 - fraction)
  c.lostFood = food * (1 - wet)
  c.lostFuel = c.fuel * (1 - wet)
  c.load = clamp(Math.min(fraction, wet), 1)
  stock.energy -= c.powerInput
  stock.water += c.recycled - c.waterInput - c.lostWater
  stock.food -= c.lostFood
  stock.fuel -= c.lostFuel
  b.production = Math.max(
    0,
    b.production - c.lostFood - c.lostWater - c.lostFuel,
  )
}
