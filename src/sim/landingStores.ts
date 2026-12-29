import type { Base, Goods } from './types'
import { empty } from './core'
import { nutrientRate } from './nutrients'

// A first returning ship may need an outbound journey, another launch
// window and a second inbound journey. This is a stress scenario, not
// a promise that a trading partner or a returning ship will exist.
export function landingStores(
  b: Base,
  flight: number,
  nutrients: number,
  upkeep: Goods,
) {
  const horizon = 2 * flight + 360
  const stock = empty()
  const farm = b.normalFood
  const fed = Math.min(
    horizon,
    (30 * nutrients) / (nutrientRate * Math.max(0.02, b.population / 1000)),
  )
  const c = b.cycles!
  // Rate at 80% of nameplate to allow for service and recruitment.
  // Assume no recycled nutrients until water treatment actually runs.
  const harvest = 0.8 * farm * (0.62 + (0.38 * fed) / horizon)
  for (const r of ['food', 'water', 'energy', 'fuel'] as const) {
    const made =
      r === 'food'
        ? farm
        : r === 'energy'
          ? b.normalEnergy
          : r === 'water'
            ? c.extracted
            : c.fuel
    const use = made - b.balance[r]
    const input =
      r === 'energy'
        ? harvest * c.farmPower +
          c.extracted * c.waterPower +
          c.fuel * c.fuelPower
        : r === 'water'
          ? harvest * c.farmWater + c.fuel * c.fuelWater
          : 0
    const supply = r === 'food' ? harvest : 0.8 * made
    stock[r] =
      Math.max(0, use + input + upkeep[r] / 30 - supply) * horizon + 30 * use
  }
  return stock
}
