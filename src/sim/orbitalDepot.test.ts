import { expect, it } from 'vitest'
import { coldWorld, step } from './index'
import { empty, resources } from './core'
import { fundSettlers } from './siteFixture'
import {
  advanceOrbitalDepots,
  buildOrbitalDepot,
  dispatchDepotShuttle,
} from './orbitalDepot'
import type { World } from './types'

function fixture() {
  const w = coldWorld(2026),
    p = w.bases.b0,
    f = w.factions[p.ownerId]
  fundSettlers(f, p)
  f.tech.shipbuilding = 4
  f.tech.energy = 3
  for (const r of resources) p.stock[r] = 1e6
  return { w, p, f }
}

it('leaves legacy worlds untouched and commits purchases only once', () => {
  const { w, p, f } = fixture()
  step(w)
  expect(w).not.toHaveProperty('orbitalDepots')
  f.budget!.reserves = 0
  const before = { ...p.stock }
  expect(buildOrbitalDepot(w, p)).toBeUndefined()
  expect(p.stock).toEqual(before)
  expect(w).not.toHaveProperty('orbitalDepots')
  f.budget!.reserves = 1e10
  const d = buildOrbitalDepot(w, p)!
  expect(d.stock).toEqual(empty())
  expect(p.stock.metal).toBeLessThan(before.metal - 102)
  const balance = f.budget!.reserves
  expect(balance).toBeLessThan(1e10)
  expect(buildOrbitalDepot(w, p)).toBeUndefined()
  expect(f.budget!.reserves).toBe(balance)
  p.blockade = 'enemy'
  w.day = d.ready
  advanceOrbitalDepots(w)
  expect(d.serviceUntil).toBeUndefined()
  delete p.blockade
  step(w)
  expect(d.stock).toEqual({ ...empty(), metal: 1, energy: 2 })
  expect(d.serviceUntil).toBe(w.day + 30)
})

it('settles a saved flight once, limits capacity and stops pickup without upkeep', () => {
  const { w, p } = fixture()
  const d = buildOrbitalDepot(w, p)!
  w.day = d.ready
  advanceOrbitalDepots(w)
  const cargo = { ...empty(), water: 8 }
  for (const water of [0, -1, NaN, Infinity, 100])
    expect(dispatchDepotShuttle(w, p, 'up', { ...cargo, water })).toBe(false)
  const start = p.stock.water
  expect(dispatchDepotShuttle(w, p, 'up', cargo)).toBe(true)
  expect(p.stock.water).toBeLessThan(start - 8)
  expect(dispatchDepotShuttle(w, p, 'up', cargo)).toBe(false)
  cargo.water = 9
  const saved: World = JSON.parse(JSON.stringify(w))
  for (const world of [w, saved]) {
    world.day++
    advanceOrbitalDepots(world)
    advanceOrbitalDepots(world)
    expect(world.orbitalDepots![p.id].stock.water).toBe(8)
  }
  expect(saved.orbitalDepots).toEqual(w.orbitalDepots)
  expect(dispatchDepotShuttle(w, p, 'down', cargo)).toBe(false)
  cargo.water = 3
  expect(dispatchDepotShuttle(w, p, 'down', cargo)).toBe(true)
  expect(d.stock.water).toBe(5)
  const ground = p.stock.water
  w.day++
  advanceOrbitalDepots(w)
  expect(p.stock.water).toBe(ground)
  w.day++
  advanceOrbitalDepots(w)
  expect(p.stock.water).toBe(ground + 3)
  for (let i = 0; i < 2; i++) {
    w.day = d.serviceUntil!
    advanceOrbitalDepots(w)
  }
  expect(dispatchDepotShuttle(w, p, 'down', cargo)).toBe(false)
  expect(
    dispatchDepotShuttle(w, p, 'up', { ...empty(), metal: 1, energy: 2 }),
  ).toBe(true)
  w.day++
  advanceOrbitalDepots(w)
  expect(d.serviceUntil).toBe(w.day + 30)
})
