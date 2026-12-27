import { expect, it } from 'vitest'
import { transfer, createWorld, rebuild } from '../../scripts/probe217'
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
