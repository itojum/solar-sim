import { expect, it } from 'vitest'
import { orbitFixture } from './orbitalFixture'
import { advanceOrbitalDepots, dispatchDepotShuttle } from './orbitalDepot'
import { startInvestment } from './orbitalInvestment'
import { sellOrbit } from './orbitalAccess'
import { empty } from './core'
import { layOutWorld } from './shapes'
import type { World } from './types'

it('replays a saved lease, ownership and inbound supplies across a closing', () => {
  const { w, p, d, f } = orbitFixture()
  p.businesses = {
    商社: {
      profit: 1e5,
      reserves: 1e5,
      jobs: 1000,
      rate: 1,
      losses: 0,
      state: '稼働',
      reason: '',
    },
  }
  expect(sellOrbit(w, d, `state/${f.id}`, `merchant/${p.id}`, 25)).toBe(true)
  startInvestment(w, p)
  expect(d.habitat?.people).toBe(10)
  expect(dispatchDepotShuttle(w, p, 'up', { ...empty(), water: 1 })).toBe(true)
  const restored: World = structuredClone(w)
  layOutWorld(restored)
  for (const world of [w, restored]) {
    for (let day = 0; day < 31; day++) {
      world.day++
      advanceOrbitalDepots(world)
    }
  }
  expect(restored.orbitalDepots).toEqual(w.orbitalDepots)
  expect(restored.bases[p.id].businesses).toEqual(p.businesses)
  expect(restored.factions[f.id].budget).toEqual(f.budget)
  expect(d.investment!.receipts).toBe(100)
  expect(d.stock.water).toBeCloseTo(5.4)
})

it('declines an unprofitable small module despite high aggregate profit', () => {
  const { w, p, d, f } = orbitFixture(0)
  f.values.science = f.values.welfare = 0
  p.businesses = {
    商社: {
      profit: 1e5,
      reserves: 1e5,
      jobs: 1e7,
      rate: 1,
      losses: 0,
      state: '稼働',
      reason: '',
    },
  }
  startInvestment(w, p)
  expect(d.investment?.receipts).toBe(0)
  expect(d.habitat).toBeUndefined()
})
