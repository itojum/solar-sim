import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { createWorld, relationKey } from './index'
import { census } from './demography'
import { migrate } from './migration'

it('reallocates specialists and opens an academy with the incoming qualifications in one migration pass', ({
  onTestFinished,
}) => {
  const w = createWorld(2026)
  const a = w.bases.b0,
    b = w.bases.b1
  for (const base of Object.values(w.bases))
    if (base !== a && base !== b) base.blockade = 'f3'
  w.relations[relationKey(a.ownerId, b.ownerId)] = 70
  census(a).trend = [1]
  census(b)
  a.labor!.unemployment = 0.35
  a.labor!.staffingGapRate = 0
  a.unrest = 85
  b.labor!.unemployment = 0
  b.labor!.staffingGapRate = 0.12
  b.unrest = 0
  b.academy = undefined
  const academy = a.academy!
  academy.force *= 1.5
  const shops = Object.entries(a.businesses!)
    .filter(([name]) => name !== '大学' && name !== '研究所')
    .map(([, shop]) => shop)
  shops[0].specialists = academy.engineers
  shops[1].specialists = academy.engineers
  const copy = structuredClone(w)
  migrate(w)
  expect(b.academy!.engineers).toBeGreaterThan(0)
  expect(b.academy!.researchers).toBe(0)
  expect(shops[0].specialists).toBeLessThan(academy.engineers)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  migrate(copy)
  for (const base of [a, b]) {
    const actual = copy.bases[base.id]
    expect(actual.academy).toEqual(base.academy)
    expect(actual.businesses).toEqual(base.businesses)
  }
  const immigrants = copy.factions[b.ownerId].knowledge!.immigrants!
  expect(immigrants).toEqual(w.factions[b.ownerId].knowledge!.immigrants)
  expect(immigrants[a.ownerId]).toBe(w.day + 720)
  expect(e.world!.counts[84]).toBe(1)
})
