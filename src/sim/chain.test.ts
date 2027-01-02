import { expect, it } from 'vitest'
import { layOutWorld } from './shapes'
import { chainOf, linkYear, realPrices } from './chain'
import { createWorld, step } from './index'

const year = (output: number, price: number, other: number) => {
  const w = createWorld(1)
  delete w.chain
  const c = chainOf(w)
  c.price.fill(1)
  c.months = 11
  c.volume[20] = output
  c.value[20] = output * price
  c.volume[21] = c.value[21] = other
  return { w, c }
}

it('links to the prices of the year just ended without a step', () => {
  const { w, c } = year(900, 0.1, 100)
  linkYear(w)
  const p = realPrices(w)
  // The same quantities are worth the same on both bases,
  expect(900 * p.output[20] + 100 * p.output[21]).toBeCloseTo(1000)
  // but the product that became cheap has lost its weight.
  expect(p.output[20] / p.output[21]).toBeCloseTo(0.1)
  // Goods that were not traded follow the general price level.
  expect(p.output[22]).toBeCloseTo(1)
  expect(c.months).toBe(0)
  expect(c.volume.every((v) => v === 0)).toBe(true)
})

it('keeps the link until the year is over', () => {
  const { w, c } = year(900, 0.1, 100)
  c.months = 3
  linkYear(w)
  expect(c.factor).toBe(1)
  expect(c.months).toBe(4)
})

it('stays additive across links and resumes from a save in mid-year', () => {
  const w = createWorld(77)
  for (let i = 0; i < 400; i++) step(w)
  expect(w.chain!.factor).not.toBe(1)
  const saved = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(saved) // As loading a save does.
  for (let i = 0; i < 90; i++) {
    step(w)
    step(saved)
  }
  expect(JSON.stringify(saved) === JSON.stringify(w)).toBe(true)
  const sum = (list: number[]) => list.reduce((a, v) => a + v, 0)
  const nations = Object.values(w.factions).map((f) => f.accounts!)
  for (const a of nations) expect(sum(a.sectors!) / a.real).toBeCloseTo(1, 8)
  expect(
    sum(nations.map((a) => a.real)) /
      sum(Object.values(w.bodyAccounts!).map((a) => a.real)),
  ).toBeCloseTo(1, 8)
})

it('separates a price change from growth in net volume across multiple links', () => {
  for (const price of [1, 0.8, 1.2]) {
    const { w, c } = year(0, 1, 0)
    const input = realPrices(w).output.length + 1
    for (const scale of [1, 2, 3]) {
      const prices = realPrices(w)
      c.months = 11
      c.volume[20] = 100 * scale
      c.volume[input] = 40 * scale
      c.value[20] = c.volume[20] * price
      c.value[input] = c.volume[input] * price
      const nominal = c.value[20] - c.value[input]
      const real =
        c.volume[20] * prices.output[20] - c.volume[input] * prices.input[1]
      expect(real).toBeCloseTo(60 * scale)
      expect(nominal / real).toBeCloseTo(price)
      expect(nominal - real).toBeCloseTo((price - 1) * 60 * scale)
      linkYear(w)
    }
  }
})

it('revalues intermediate goods and untraded sectors through Zig', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, c } = year(900, 0.1, 100)
  c.volume[40] = 10
  c.value[40] = 5
  const ref = structuredClone(w)
  linkYear(ref)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  linkYear(w)
  expect(e.world!.counts[34]).toBe(1)
  expect(w.chain).toEqual(ref.chain)
})
