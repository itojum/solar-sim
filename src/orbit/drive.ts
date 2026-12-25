// Cruise performance per reference tonne at departure, excluding surface lift.
// Engine mass includes its power source & radiators. Higher tiers are scenarios.
export type Drive = {
  name: string
  thrust: number // N
  exhaust: number // km/s
  mass: number // kg
  power: number // kW of electrical input available to propulsion
  heat: number // kW of waste heat rejectable at steady state
  solar?: boolean
  efficiency: number
}
export const boost: Drive[] = [
  {
    name: '化学ロケット',
    thrust: 30000,
    exhaust: 4.5,
    mass: 30,
    power: 0,
    heat: 0,
    efficiency: 1,
  },
  {
    name: '核熱推進',
    thrust: 10000,
    exhaust: 8.5,
    mass: 80,
    power: 0,
    heat: 0,
    efficiency: 1,
  },
  {
    name: '高温核熱推進',
    thrust: 7500,
    exhaust: 17,
    mass: 94,
    power: 0,
    heat: 0,
    efficiency: 1,
  },
  {
    name: '核パルス推進',
    thrust: 6200,
    exhaust: 32,
    mass: 120,
    power: 0,
    heat: 0,
    efficiency: 1,
  },
  {
    name: '核融合推進',
    thrust: 4000,
    exhaust: 60,
    mass: 115,
    power: 0,
    heat: 0,
    efficiency: 1,
  },
]
export const cruise: Drive[] = [
  {
    name: '太陽電気推進',
    solar: true,
    thrust: 1.5,
    exhaust: 38,
    mass: 99,
    power: 45,
    heat: 16,
    efficiency: 0.68,
  },
  {
    name: '原子力電気推進',
    thrust: 3,
    exhaust: 55,
    mass: 115,
    power: 120,
    heat: 35,
    efficiency: 0.72,
  },
  {
    name: '大出力プラズマ推進',
    thrust: 5,
    exhaust: 84,
    mass: 110,
    power: 265,
    heat: 64,
    efficiency: 0.76,
  },
  {
    name: '核融合電気推進',
    thrust: 8,
    exhaust: 130,
    mass: 102,
    power: 660,
    heat: 130,
    efficiency: 0.81,
  },
]
// The electrical stage carries at most 60% of departure mass as propellant.
export function cruiseLimit(level: number) {
  return -Math.log(0.4) * cruise[level - 2].exhaust
}
export function thrustLimit(d: Drive, radius: number) {
  const power = d.solar ? d.power / Math.max(1, radius ** 2) : d.power
  return Math.min(
    d.thrust,
    (2 * d.efficiency * Math.min(power, d.heat / (1 - d.efficiency))) /
      d.exhaust,
  )
}
