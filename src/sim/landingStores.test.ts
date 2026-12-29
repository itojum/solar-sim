import { it, expect } from 'vitest'
import { coldWorld } from './index'
import { outline } from './economy'
import { empty } from './core'
import { landingStores } from './landingStores'

it('costs a remote settlement before launch without drawing any stores', () => {
  const w = coldWorld(168),
    f = w.factions.f0,
    keys = Object.keys(w.bases)
  const { b } = outline(w, f, 'colony', 'callisto', '', 10000)
  b.normalFood = 5
  b.balance.food = -3
  const upkeep = empty()
  const near = landingStores(b, 400, 0, upkeep)
  const far = landingStores(b, 900, 0, upkeep)
  expect(far.food).toBeGreaterThan(near.food)
  const fed = landingStores(b, 900, 1e6, upkeep)
  expect(fed.food).toBeLessThan(far.food)
  expect(fed.energy).toBeGreaterThanOrEqual(far.energy)
  expect(landingStores(b, 900, 0, upkeep, 210).food).toBeGreaterThan(far.food)
  upkeep.fuel = 300
  expect(landingStores(b, 900, 0, upkeep).fuel).toBeGreaterThan(far.fuel)
  expect(Object.keys(w.bases)).toEqual(keys)
})
