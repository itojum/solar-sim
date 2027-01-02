import { it, expect } from 'vitest'
import { coldWorld } from './index'
import { YEAR } from './core'
import { closeBudget } from './budget'
import { openResidents } from './households'
import { move } from './migration'
import {
  careers,
  claimBooks,
  earnYears,
  postCareer,
  pensionClaim,
  settlePensions,
  boardPension,
  landPension,
} from './pension'
import type { Ship } from './types'

it('starts older saves with estimated careers and accrues years only for workers', () => {
  const b = coldWorld(2026).bases.b0,
    d = b.demography!
  delete d.workYears
  expect(pensionClaim(b)).toBeGreaterThan(0)
  const years = careers(d)
  expect(years[13]).toBeCloseTo((45 * 0.48) / 0.57)
  years.fill(0)
  b.labor = { ...b.labor!, employed: 0, reference: 0.15 }
  earnYears(b, d)
  expect(years[7]).toBe(0)
  b.labor.employed = b.population * (d.adult + d.mature)
  d.seniorParticipation = 0
  earnYears(b, d)
  expect(years[7]).toBeCloseTo(30 / YEAR)
  expect(years[13]).toBe(0)
  years[7] = 40
  earnYears(b, d)
  expect(years[7]).toBe(40)
  years.fill(10, 13)
  const first = pensionClaim(b)
  years.fill(20, 13)
  expect(pensionClaim(b)).toBeCloseTo(first * 2)
})

it('carries employment countries once through a saved flight and assigns claims to a successor', () => {
  const w = coldWorld(2026),
    a = w.bases.b0,
    b = w.bases.b1
  const ship: Pick<Ship, 'passengers' | 'pensionYears'> = {
    passengers: b.population,
  }
  careers(a.demography!).fill(20)
  boardPension(a, ship)
  const restored = JSON.parse(JSON.stringify(ship)) as typeof ship
  landPension(b, restored)
  expect(restored.pensionYears).toBeUndefined()
  expect(b.demography!.pensionOrigins).toEqual({ [a.ownerId]: 1 })
  const due = pensionClaim(b)
  expect(
    claimBooks(w).get(w.factions[a.ownerId])!.recipients.get(b),
  ).toBeCloseTo(due)
  w.factions[a.ownerId].mergedInto = b.ownerId
  const books = claimBooks(w)
  expect(books.has(w.factions[a.ownerId])).toBe(false)
  expect(books.get(w.factions[b.ownerId])!.recipients.get(b)).toBeCloseTo(due)
})

it('keeps the old country liable after a move, and adds new work in the host', () => {
  const w = coldWorld(2026),
    a = w.bases.b0,
    b = w.bases.b1
  careers(b.demography!).fill(0)
  move(w, a, b, Math.floor(a.population / 100))
  const due = pensionClaim(b)
  const claims = claimBooks(w)
  expect(due).toBeGreaterThan(0)
  expect(claims.get(w.factions[a.ownerId])!.recipients.get(b)).toBeCloseTo(due)
  expect(claims.get(w.factions[b.ownerId])?.recipients.has(b)).toBeFalsy()
  b.labor = { ...b.labor!, employed: b.population * 0.4 }
  earnYears(b, b.demography!)
  expect(b.demography!.pensionOrigins![b.ownerId]).toBeGreaterThan(0)
  expect(b.demography!.pensionOrigins![a.ownerId]).toBeGreaterThan(0)
})

it('pays cross-border awards out of the payer’s transfer pool, preserving jobless relief', () => {
  const w = coldWorld(2026),
    a = w.bases.b0,
    b = w.bases.b1,
    f = w.factions[a.ownerId]
  b.pension = 0
  a.pension = 0
  a.transfer = 17
  const claims = {
    total: 20,
    abroad: 10,
    recipients: new Map([
      [a, 10],
      [b, 10],
    ]),
  }
  f.budget = undefined
  settlePensions(f, claims, [a], 12, () => 1)
  expect(a.transfer).toBe(11)
  expect(a.demography!.pensionSupport).toBe(6)
  expect(b.pension).toBe(6)
  expect(a.transfer + b.pension).toBe(17)
})

it('credits the earmarked transfer only once when a household opens', () => {
  const w = coldWorld(2026),
    b = w.bases.b0
  closeBudget(w)
  const expected = b.transfer! + b.publicPay! + b.pension!
  const h = openResidents(b)!
  expect(h.groups.reduce((s, g) => s + g.benefits, 0)).toBeCloseTo(expected, 4)
  expect(openResidents(b)!.groups.reduce((s, g) => s + g.benefits, 0)).toBe(0)
})

it('credits work locally in the same order as a single-payer pension transfer', () => {
  const b = coldWorld(2026).bases.b0
  const d = b.demography!
  for (const share of [0, 1e-13, 0.2, 0.9, 1]) {
    d.pensionOrigins = { f2: 0.7, old: 1e-15, f1: 0.3 }
    for (let i = 0; i < 2; i++) {
      const expected: Record<string, number> = { ...d.pensionOrigins }
      if (share && expected[b.ownerId] !== 1) {
        for (const key in expected) expected[key] *= 1 - share
        expected[b.ownerId] = (expected[b.ownerId] ?? 0) + share
        let sum = 0
        for (const key in expected) {
          if (expected[key] < 1e-12) delete expected[key]
          else sum += expected[key]
        }
        for (const key in expected) expected[key] /= sum
      }
      postCareer(b, d, share)
      expect(JSON.stringify(d.pensionOrigins)).toBe(JSON.stringify(expected))
    }
  }
})
