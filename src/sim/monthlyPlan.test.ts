import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { rations } from './materialId'
import { economy, found, refresh, residentsChanged, upgrade } from './economy'
import { productionMonth } from './accounts'
import { resources } from './core'
import { usage } from './households'
import data from '../data/economy.json'

it('keeps the production schedule through ordinary moves and facility reviews until closing', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId],
    p = b.plant!
  const planned = p.plan!.slice()
  const rated = p.available!.slice()
  const old = b.balance.water
  b.stock.water = 0.35 * b.reserves.water
  b.population += 10000
  residentsChanged(b, f)
  expect(b.balance.water).toBeLessThan(old)
  const balance = { ...b.balance }
  residentsChanged(b, f)
  expect(b.balance).toEqual(balance)
  for (let i = 0; i < 5; i++) {
    const r = resources[i]
    expect(
      30 *
        (b.balance[r] +
          (b.industrialInputs?.[r] ?? 0) +
          (b.population / 1000) * data.resources[r].demand * usage(b, i)),
    ).toBeCloseTo(planned[i])
  }
  upgrade(w, b, f)
  economy(b, w.day + 1)
  expect(p.plan).toEqual(planned)
  expect(p.available).toEqual(rated)
  b.facilities[0].level = 0
  productionMonth(w)
  expect(planned[0]).toBeGreaterThan(0)
  expect(p.plan![0]).toBe(0)
})

it('responds to a new water failure between closings without reopening the industrial book', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    p = b.plant!
  const before = p.plan!.slice()
  b.stock.water = 1
  b.balance.water = -10000
  b.facilities[0].level = 0
  step(w)
  expect(before[0]).toBeGreaterThan(0)
  expect(p.plan![0]).toBe(0)
  expect(p.plan!.slice(5)).toEqual(before.slice(5))
  // A continuing shortage is not a second failure.
  b.facilities[0].level = 3
  step(w)
  expect(p.plan![0]).toBe(0)
  refresh(b, w.factions[b.ownerId])
  expect(p.plan![0]).toBeGreaterThan(0)
})

it('keeps shifts when stored meals cover the shortage and reports a real food or power failure', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  b.stock.food = 1
  b.balance.food = -1e8
  b.plant!.stock[rations] = 2e8
  const hungry = structuredClone(b)
  hungry.plant!.stock[rations] = 0
  const dark = structuredClone(b)
  dark.stock.energy = 1
  dark.balance.energy = -1e8
  expect(economy(b, w.day + 1)).toBe(false)
  expect(b.plant!.stock[rations]).toBeLessThan(2e8)
  expect(economy(hungry, w.day + 1)).toBe(true)
  expect(economy(dark, w.day + 1)).toBe(true)
})

it('replans only the affected site after a sudden loss of capacity', () => {
  const w = createWorld(2026)
  const b = found(w, w.factions.f0, 'colony', 'io', '試験基地', 4000)
  const unaffected = w.bases.b0.plant!.plan!.slice()
  const before = b.plant!.plan!.slice()
  b.climateSeed = 15872 // Lava flow on the next day.
  step(w)
  expect(b.damage).toBeGreaterThan(0.04)
  expect(b.plant!.plan!.slice(0, 5)).not.toEqual(before.slice(0, 5))
  expect(b.plant!.plan!.slice(5)).toEqual(before.slice(5))
  expect(w.bases.b0.plant!.plan).toEqual(unaffected)
})
