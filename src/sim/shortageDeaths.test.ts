import { expect, it } from 'vitest'
import {
  allocateLosses,
  auditLosses,
  emergencyRate,
  observingLosses,
} from './shortageDeaths'
import { coldWorld } from './index'
import { economy } from './economy'

it('distinguishes a brief interruption from prolonged and simultaneous failures', () => {
  const city = (power: number, food: number, provision = 1) =>
    emergencyRate('city', provision, 0, power, food, 0)
  expect(city(1, 0)).toBeCloseTo(0.00008, 8)
  expect(city(0, 1)).toBe(city(1, 0))
  expect(city(1, 1)).toBeCloseTo(1.5 * city(1, 0), 8)
  expect(city(0, 1, 0)).toBeCloseTo(0.00016, 8)
  expect(emergencyRate('city', 1, 1, 0, 0, 0)).toBeCloseTo(0.00016, 8)
  expect(emergencyRate('colony', 1, 0, 1, 0, 0)).toBeCloseTo(0.00047, 8)
  expect(emergencyRate('colony', 1, 0, 0, 0, 0.25)).toBeCloseTo(0.00047 / 4, 8)
})
it('apportions actual deaths only once, separately from chronic mortality', () => {
  const { losses } = auditLosses(() => {
    allocateLosses(observingLosses!.city, 5, 2, 9, 1, 0.5, 0.5, 0.25)
    return {}
  })
  expect(losses.city).toEqual({
    ordinary: 5,
    war: 2,
    water: 4,
    power: 2,
    food: 2,
    oxygen: 1,
    residual: 0,
  })
  expect(observingLosses).toBeUndefined()
})
it('reconciles 30 interrupted days including ordinary deaths', () => {
  const w = coldWorld(168),
    b = w.bases.b0
  b.stock.food = 0
  b.plant!.stock[31] = 0
  b.balance.food = -1e12
  const n = b.population
  const { losses } = auditLosses(() => {
    for (let i = 1; i <= 30; i++) economy(b, w.day + i)
    return {}
  })
  expect(losses.city.food).toBeGreaterThan(0)
  expect(losses.city.ordinary).toBeGreaterThan(0)
  expect(Object.values(losses.city).reduce((a, b) => a + b, 0)).toBeCloseTo(
    n + b.demography!.births - b.population,
    4,
  )
})
