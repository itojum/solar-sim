import { expect, it } from 'vitest'
import { orbitFixture } from './orbitalFixture'
import { connectOrbit } from './orbitalService'
import { orbitalMetrology, orbitWage } from './orbitalIndustry'

it('meters only paid trials on current unsold production, once per closing', () => {
  const { w, p, d, f } = orbitFixture()
  d.colony = {
    since: w.day - 1,
    modules: 3,
    peak: 30,
    residents: 30,
    expansions: 2,
    contractions: 0,
    idle: 0,
    surplus: 0,
    sales: 0,
    outlay: 0,
    lifts: 1,
    propellant: 0,
    metered: 0,
    lastMargin: 0,
  }
  connectOrbit(p, 30, 3)
  const plant = p.plant!
  plant.stock[21] = 10
  plant.made[21] = 1
  plant.quality = plant.outputGrade = undefined
  plant.price[21] = 25
  p.businesses = {
    半導体工場: {
      state: '稼働',
      rate: 1,
      reserves: 0,
      profit: 5,
      losses: 0,
      reason: '',
    },
  }
  const fab = p.businesses.半導体工場
  orbitalMetrology(w, p)
  expect(d.colony.trials).toBeUndefined()
  fab.reserves = 100
  const cash = f.budget!.reserves
  orbitalMetrology(w, p)
  orbitalMetrology(w, p)
  expect(d.colony.trials).toBe(1)
  expect(plant.stock[21]).toBe(10)
  expect(plant.quality?.[21]).toBeCloseTo(1.008)
  expect(plant.outputGrade?.[21]).toBeCloseTo(1.08)
  expect(fab.reserves).toBe(99)
  expect(f.budget!.reserves).toBe(cash + 1)
  expect(d.stock.energy).toBeCloseTo(9.9)
  w.day += 30
  d.stock.metal = 1
  orbitalMetrology(w, p)
  expect(d.colony.trials).toBe(1)
})
it('limits avoided rent to a share of local wages and removes it when housing is vacant', () => {
  const { p } = orbitFixture()
  Object.assign(p, {
    housing: { vacant: 0.3, rent: 100 },
    labor: { reference: 1 },
  })
  expect(orbitWage(p)).toBeCloseTo(1.3)
  p.housing!.vacant = 0
  expect(orbitWage(p)).toBeCloseTo(1.1)
})
