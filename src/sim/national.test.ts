import { expect, it } from 'vitest'
import { createWorld } from './index'
import { nationalLedger, spendNational } from './national'
it('funds projects across domestic depots atomically, respecting blockades and changes of ownership', () => {
  const w = createWorld(42),
    origin = w.bases.b0,
    station = Object.values(w.bases).find((b) => b.kind === 'station')!
  for (const site of Object.values(w.bases))
    if (site.ownerId === origin.ownerId) site.stock.metal = 0
  origin.stock.metal = 2
  station.stock.metal = 5
  const other = w.bases.b1.stock.metal
  const pay = () => spendNational(w, 'f0', { metal: 6, food: 1 }, origin)
  station.blockade = 'f1'
  const food = origin.stock.food
  expect(pay()).toBe(false)
  expect(origin.stock.food).toBe(food)
  expect(origin.stock.metal).toBe(2)
  delete station.blockade
  expect(pay()).toBe(true)
  expect(station.stock.metal).toBe(1)
  expect(w.bases.b1.stock.metal).toBe(other)
  const foreign = nationalLedger(w, 'f1').available.metal
  station.ownerId = 'f1'
  expect(nationalLedger(w, 'f0').available.metal).toBe(0)
  expect(nationalLedger(w, 'f1').available.metal).toBe(foreign + 1)
})

it('keeps remote reserves on the national ledger but does not teleport them for launch', () => {
  const w = createWorld(42),
    origin = w.bases.b0
  const depot = Object.values(w.bases).find((b) => b.kind === 'station')!
  depot.bodyId = 'mars'
  depot.stock.metal = 20
  for (const site of Object.values(w.bases))
    if (site.ownerId === origin.ownerId && site.kind === 'city')
      site.stock.metal = 0
  origin.stock.metal = 1
  expect(nationalLedger(w, 'f0').available.metal).toBe(21)
  expect(spendNational(w, 'f0', { metal: 10 }, origin)).toBe(false)
  expect(depot.stock.metal).toBe(20)
  expect(origin.stock.metal).toBe(1)
})
