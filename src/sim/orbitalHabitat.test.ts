import { expect, it } from 'vitest'
import { orbitFixture } from './orbitalFixture'
import { staffOrbit, retireOrbit } from './orbitalHabitat'
import { advanceOrbitalDepots } from './orbitalDepot'
import { stats } from './index'

const offer = { jobs: 10, wage: 1, rent: 0.2 }
it('moves residents only for viable jobs and returns stock without erasing debts', () => {
  const { w, p, d, f } = orbitFixture()
  const pop = p.population,
    total = stats(w, f.id)[0]
  expect(staffOrbit(w, p, { ...offer, rent: 1 })).toBe(false)
  expect(staffOrbit(w, p, offer)).toBe(true)
  expect(stats(w, f.id)[0]).toBe(total)
  expect(p.population).toBe(pop - 10)
  expect(retireOrbit(w, p)).toBe(false)
  f.budget!.reserves = 0
  w.day += 30
  advanceOrbitalDepots(w)
  expect(p.population).toBe(pop)
  expect(d.habitat!.arrears).toBe(8)
  const water = p.stock.water + d.stock.water
  expect(retireOrbit(w, p)).toBe(true)
  expect(retireOrbit(w, p)).toBe(false)
  expect(p.stock.water).toBe(water)
  f.budget!.reserves = 10
  w.day += 30
  advanceOrbitalDepots(w)
  expect(d.habitat!.savings).toBe(8)
  expect(f.budget!.reserves).toBe(2)
})
it('shrinks with available food and evacuates on loss of power', () => {
  const { w, p, d } = orbitFixture(0)
  expect(staffOrbit(w, p, offer)).toBe(true)
  d.stock.food = 0.12
  w.day += 30
  advanceOrbitalDepots(w)
  expect(d.habitat!.people).toBe(4)
  d.stock.energy = 0
  w.day += 30
  advanceOrbitalDepots(w)
  expect(d.habitat!.evacuated).toBe(10)
})
