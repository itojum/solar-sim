import { expect, it } from 'vitest'
import { createWorld, evolve } from '../../scripts/probe218'
import { localIdentity, impediment } from './independence'
it('fades local experience over generations and mixes arrivals independently of nationality', () => {
  const m = { scarcity: 0, isolation: 0, newcomers: 0, shift: 0 }
  for (let i = 0; i < 300; i++) evolve(m, 30, true, 0)
  expect(m.shift).toBeCloseTo(2.53, 1)
  for (let i = 0; i < 300; i++) evolve(m, 0, false, 0)
  expect(m.shift).toBeGreaterThan(0)
  expect(m.shift).toBeLessThan(4)
  evolve(m, 0, false, 1)
  expect(m.shift).toBe(0)
  expect(m.isolation).toBe(0)
})
it('does not modify identity or unrest and respects the physical gates', () => {
  const w = createWorld(0, 'observe'),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  b.identity = 66
  b.unrest = 58
  b.kind = 'colony'
  f.capitalId = 'other'
  w.experience!.rows[b.id] = {
    scarcity: 0.75,
    newcomers: 0,
    isolation: 0,
    shift: 3,
  }
  expect(localIdentity(w, b)).toBe(66)
  w.experience!.active = true
  expect(localIdentity(w, b)).toBe(69)
  b.blockade = 'f3'
  expect(impediment(w, b, f)).toContain('封鎖')
  expect([b.identity, b.unrest]).toEqual([66, 58])
  const v = JSON.parse(JSON.stringify(w))
  expect(localIdentity(v, v.bases[b.id])).toBe(69)
})
it('counts a blockade once and gives new arrivals neutral local experience', () => {
  const m = { scarcity: 0, isolation: 0, newcomers: 0, shift: 0 }
  evolve(m, 30, true, 0)
  expect(m.scarcity).toBe(0)
  expect(m.shift).toBeCloseTo(4 / 300)
  evolve(m, 0, false, 0.5)
  expect(m.shift).toBeCloseTo((2 * 299) / 300 ** 2, 8)
  evolve(m, 0, false, 1)
  expect(m.shift).toBe(0)
  evolve(m, 0, false, 1, true)
  expect(m.shift).toBe(-8)
})
