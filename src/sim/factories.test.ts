import { it, expect } from 'vitest'
import { createWorld, resources, techs } from './index'
import { found } from './economy'
import { factoryFor, factorySlots, registerFactories } from './factories'
import {
  developFactories,
  factoryDelay,
  reviewRecovery,
} from './industrialPolicy'
import { manufacture } from './products'
function setup() {
  const w = createWorld(2026),
    f = w.factions.f0
  for (const t of techs) f.tech[t] = 5
  const b = found(w, f, 'colony', 'mars', '工業区', 50000)
  b.status = 'stable'
  for (const r of resources) b.stock[r] = b.reserves[r]
  return { w, f, b, p: b.plant! }
}
it('requires physical industrial plants even on a populous high-tech world', () => {
  const { b, p, f } = setup()
  p.stock.fill(500)
  manufacture(b, f, p, false)
  expect(b.factories).toEqual([])
  expect(p.made.slice(15).every((v) => v === 0)).toBe(true)
  const types = new Set(p.made.map((_, i) => factoryFor(i)).slice(15))
  expect(types.has(undefined)).toBe(false)
  expect(types.size).toBeGreaterThan(factorySlots(b, f))
})
it('pays installments, holds on shortage, commissions once and retains the project across saves', () => {
  const { w, b, f } = setup()
  const start = b.stock.metal
  developFactories(w, b, f)
  const project = b.factoryProject!
  expect(project.progress).toBe(1)
  expect(b.factories).toEqual([])
  const held = b.stock.metal
  b.stock.metal = 0
  expect(factoryDelay(b, f)).toContain('金属')
  developFactories(w, b, f)
  expect(project.progress).toBe(1)
  b.stock.metal = held
  const copy = JSON.parse(JSON.stringify(b))
  for (let m = 1; m < project.months; m++) developFactories(w, copy, f)
  expect(copy.stock.metal).toBeCloseTo(start - project.cost.metal)
  expect(copy.factories).toEqual([project.name])
  expect(copy.factoryProject).toBeUndefined()
})
it('migrates actual output once with no grants or duplicate plants', () => {
  const { b, f, p } = setup()
  delete b.factories
  p.made[15] = 5
  p.made[16] = 7
  const before = JSON.stringify([b.stock, p])
  registerFactories(b, f)
  expect(b.factories).toEqual(['冶金工場'])
  expect(JSON.stringify([b.stock, p])).toEqual(before)
  p.made[24] = 2
  registerFactories(b, f)
  expect(b.factories).toEqual(['冶金工場'])
})
it('prioritizes shipbuilding after sustained freight inactivity and cancels on resumption', () => {
  const { w, b, f } = setup()
  const homes = [b, w.bases.b0]
  w.ships = {}
  f.lastFreightDay = w.day
  w.day += 179
  reviewRecovery(w, f, homes)
  expect(b.recovery).toBe(false)
  w.day++
  reviewRecovery(w, f, homes)
  expect(b.recovery).toBe(true)
  f.lastFreightDay = w.day
  reviewRecovery(w, f, homes)
  expect(b.recovery).toBe(false)
})
