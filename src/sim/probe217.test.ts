import { expect, it } from 'vitest'
import {
  transfer,
  createWorld,
  rebuild,
  review,
  warDamage,
} from '../../scripts/probe217'
import { supplySite } from './siteFixture'
import { material } from './materialId'
import type { Budget } from './budget'
it('caps reparations by annual receipts, liquidity, remaining claim and deadline', () => {
  const a = { revenue: 1200, spending: 120, reserves: 50 } as Budget,
    b = { reserves: 0 } as Budget
  const c = {
    remaining: 1.5,
    id: 'b',
    host: 'a',
    payer: 'a',
    recipient: 'b',
    end: 10,
  }
  expect(transfer(a, b, c, 11)).toBe(0)
  expect(transfer(a, b, c, 1)).toBe(1)
  expect(transfer(a, b, c, 2)).toBe(0.5)
  expect(transfer(a, b, c, 3)).toBe(0)
  expect(a.reserves + b.reserves).toBe(50)
  a.reserves = 9
  c.remaining = 10
  expect(transfer(a, b, c, 4)).toBe(0)
})
it('consumes real material against a funded civil order and never repeats damage', () => {
  const w = createWorld(0, 'rebuild'),
    b = w.bases.b0,
    p = b.plant!
  supplySite(b)
  b.damage = 0.01
  p.buildGrant = 1e6
  p.stock[material] = 1e5
  const before = p.publicOrders ?? 0
  b.blockade = 'f1'
  rebuild(w, b)
  expect(b.damage).toBe(0.01)
  b.blockade = undefined
  p.warrant!.owner = 'previous'
  rebuild(w, b)
  expect(b.damage).toBe(0.01)
  p.warrant!.owner = b.ownerId
  rebuild(w, b)
  expect(b.damage).toBeLessThan(0.01)
  expect(p.stock[material]).toBeLessThan(1e5)
  expect(p.publicOrders! - before).toBeCloseTo(1e6 - p.buildGrant, 5)
  expect(p.warrant!.civil).toBeCloseTo(1e6 - p.buildGrant, 5)
  p.buildGrant = 0
  const last = b.damage
  rebuild(w, b)
  expect(b.damage).toBe(last)
})
it('reserves routine maintenance, and stops at the pre-war damage level', () => {
  const w = createWorld(0, 'rebuild'),
    b = w.bases.b0,
    p = b.plant!
  supplySite(b)
  p.buildGrant = 1e6
  b.damage = 0.035
  p.stock[material] = 1e-8
  rebuild(w, b, 0.03)
  expect(b.damage).toBe(0.035)
  p.stock[material] = 1e8
  rebuild(w, b, 0.03)
  expect(b.damage).toBeCloseTo(0.03)
  const last = p.buildGrant
  rebuild(w, b, 0.03)
  expect(p.buildGrant).toBe(last)
})
it('starts after peace and ends after the 24th closing even after JSON restore', () => {
  const w = createWorld(0, 'reparations')
  const [a, b] = Object.values(w.factions)
  a.budget = { reserves: 500, revenue: 1200, spending: 120 } as Budget
  b.budget = { reserves: 0 } as Budget
  w.peaceStudy!.claims.push({
    id: 'b0',
    host: a.id,
    payer: a.id,
    recipient: b.id,
    remaining: 100,
    end: w.day + 720,
  })
  review(w)
  expect(b.budget.reserves).toBe(0)
  const copy = JSON.parse(JSON.stringify(w))
  for (let i = 0; i < 25; i++) {
    copy.day += 30
    review(copy)
  }
  expect(copy.factions[b.id].budget.reserves).toBe(24)
  expect(copy.factions[a.id].budget.reserves).toBe(476)
  expect(copy.peaceStudy.claims).toHaveLength(0)
})
it('preserves the pre-war repair floor across a mid-war save and clears it at peace', () => {
  const w = createWorld(2026, 'rebuild')
  warDamage(w, 's0', 0.21)
  warDamage(w, 's1', 0)
  warDamage(w, 's0', 0.35)
  const copy = JSON.parse(JSON.stringify(w))
  expect(warDamage(w, 's0', 0.59, true)).toBe(0.21)
  expect(warDamage(copy, 's0', 0.59, true)).toBe(0.21)
  expect(warDamage(copy, 's1', 0.59, true)).toBe(0)
  expect(copy.peaceStudy.prewar).toEqual({})
})
