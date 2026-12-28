import { renewPrices } from './priceTerms'
import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { restoreCalibration } from './calibration'
import { closeAccounts } from './accounts'
import { consumerIndex, cpiSnapshot, retail, worldCpi } from './cpi'
import data from '../data/economy.json'

it('fixes household quantities at the opening Earth benchmark without including capital or military prices', () => {
  const w = createWorld(2030),
    b = w.bases.b0,
    p = b.plant!
  expect(worldCpi(w)).toBeCloseTo(100, 10)
  expect(cpiSnapshot(w)?.earth).toBeCloseTo(100, 10)
  expect(worldCpi(w, true)).toBeUndefined()
  const old = consumerIndex(b)
  p.price[37] *= 8
  p.price[1] *= 2
  p.used.fill(0)
  p.stock.fill(0)
  expect(consumerIndex(b)).toBe(old)
  p.price[0] += 1
  expect(consumerIndex(b) - old).toBeCloseTo(
    (100 * 30 * retail[0] * data.resources.water.demand) / w.cpiBase!,
    10,
  )
  const before = consumerIndex(b)
  p.price[32] += 1
  expect(consumerIndex(b) - before).toBeCloseTo((100 * 0.08) / w.cpiBase!, 10)
  p.price = p.price.map((x) => 2 * x)
  expect(consumerIndex(b)).toBeCloseTo(
    2 * (before + (100 * 0.08) / w.cpiBase!),
    10,
  )
})

it('combines consumer prices by closing residents and keeps unmanned production out of CPI', () => {
  const w = createWorld(177)
  const a = w.bases.b0,
    b = w.bases.b1
  for (const x of Object.values(w.bases))
    if (x !== a && x !== b) x.unmanned = true
  b.ownerId = a.ownerId
  a.population = 25
  b.population = 75
  b.plant!.price = b.plant!.price.map((n) => n * 2)
  const expected = consumerIndex(a) * 0.25 + consumerIndex(b) * 0.75
  closeAccounts(w)
  const prices = cpiSnapshot(w)!
  for (const key of ['world', 'earth', a.ownerId])
    expect(prices[key]).toBeCloseTo(expected, 10)
  expect(prices[a.id]).toBeCloseTo(consumerIndex(a), 10)
  expect(prices.b2).toBeUndefined()
})

it('restores the reference from the original seed without rewriting historical prices', () => {
  const w = createWorld(63)
  for (let i = 0; i < 60; i++) step(w)
  const base = w.cpiBase
  const before = structuredClone(w)
  delete w.cpiBase
  for (const b of Object.values(w.bases)) delete b.plant?.consumerBase
  restoreCalibration(w, createWorld)
  expect(w.cpiBase).toBe(base)
  expect(w).toEqual(before)
})

it('updates future quotes independently without clamping realised inflation', () => {
  const w = createWorld(2026)
  const f = w.factions.f0
  const prior = f.priceTerms!.index
  f.accounts!.cpi = 100
  renewPrices(f, 0.03)
  const start = f.priceTerms!.index
  expect(start).toBeGreaterThan(prior)
  const review = (cpi: number, unemployment: number) => {
    const local = structuredClone(f)
    local.accounts!.cpi = cpi
    renewPrices(local, unemployment)
    expect(local.accounts!.cpi).toBe(cpi)
    return local.priceTerms!.index
  }
  const stable = review(100, 0.03)
  expect(review(80, 0.03)).toBeGreaterThan(stable)
  expect(review(120, 0.03)).toBeLessThan(start)
  expect(review(100, 0.2)).toBeLessThan(stable)
  expect(review(100, 0.4)).toBeLessThan(start)
  expect(f.priceTerms!.index).toBe(start)
})

it('allows local supply shocks to move CPI in opposite directions at the same closing', () => {
  const w = createWorld(2026)
  // Each capital contributes its own expenditure share to national CPI.
  const [a, b] = [w.bases.b8, w.bases.b9]
  const changes = [a, b].map((site, i) => {
    const country = w.factions[site.ownerId]
    const before = country.accounts!.cpi!
    const share =
      (site.accounts!.cpi! * site.population) /
      (before * country.accounts!.residents!)
    renewPrices(country, 0.04)
    site.plant!.price = site.plant!.price.map(
      (price) => price * (i ? 0.6 : 1.4),
    )
    return () => {
      const ratio = country.accounts!.cpi! / before
      expect(ratio).toBeCloseTo(1 + (i ? -0.4 : 0.4) * share, 8)
      return ratio
    }
  })
  closeAccounts(w)
  expect(changes[0]()).toBeGreaterThan(1)
  expect(changes[1]()).toBeLessThan(0.8)
})

it('targets 3 percent compounded without revaluing existing balances', () => {
  const f = createWorld(0).factions.f0
  const cash = f.budget?.reserves
  const ratio = 1.03 ** (30 / 365.2425)
  f.priceTerms = { index: 1, cpi: 100 }
  f.accounts!.cpi = 100 + 600 * (ratio - 1)
  renewPrices(f, 0.04)
  expect(f.priceTerms.index).toBeCloseTo(ratio, 12)
  expect(f.budget?.reserves).toBe(cash)
})

it('does not treat automation unemployment as a proportionate price collapse', () => {
  const f = createWorld(0).factions.f0
  const opening = f.priceTerms!.index
  f.accounts!.cpi = 100
  renewPrices(f, 0.14)
  expect(f.priceTerms!.index / opening).toBeCloseTo(
    Math.exp(((1.7 * Math.log1p(0.03) - 0.01) * 30) / 365.2425),
    12,
  )
})
