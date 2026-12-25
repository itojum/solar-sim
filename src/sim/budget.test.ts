import { expect, it } from 'vitest'
import { closeBudget, fiscalRoom, type Budget } from './budget'
import { createWorld, step } from './index'

function closed() {
  const w = createWorld(2026)
  for (let i = 0; i < 90; i++) step(w)
  const f = w.factions[w.bases.b0.ownerId]
  return { w, f, b: f.budget! }
}
// Close the same month twice, changing only what the treasury starts with.
function close(years: number, change?: (x: ReturnType<typeof closed>) => void) {
  const x = closed()
  x.b.reserves = x.b.trend * years
  x.b.debt = 0
  x.b.finance!.lots = []
  change?.(x)
  const opening = x.b.nextIncomeRate!
  closeBudget(x.w)
  return { ...x, opening, now: x.f.budget! }
}

it('counts only cash beyond debt and a buffer of its own spending as spare', () => {
  const last = { reserves: 100, debt: 0, spending: 120, trend: 1000 } as Budget
  expect(fiscalRoom(undefined, 0, false)).toBe(0)
  // Three months of spending stay in hand; the rest is spread over ten years.
  expect(fiscalRoom(last, 0, false)).toBeCloseTo((100 - 30) / 10)
  expect(fiscalRoom({ ...last, debt: 50 }, 0, false)).toBeCloseTo(2)
  expect(fiscalRoom({ ...last, debt: 90 }, 0, false)).toBe(0)
  expect(fiscalRoom(last, 100, false)).toBeLessThan(fiscalRoom(last, 0, false))
  expect(fiscalRoom(last, 0, true)).toBeLessThan(fiscalRoom(last, 0, false))
  // A hoard from an old save is limited by what ministries can carry out.
  expect(fiscalRoom({ ...last, reserves: 1e6 }, 0, false)).toBeCloseTo(100)
})

it('uses idle cash for more programmes and lower income tax without inventing money', () => {
  const lean = close(0.05),
    rich = close(3)
  expect(rich.now.spending).toBeGreaterThan(lean.now.spending)
  expect(rich.now.social).toBeGreaterThan(lean.now.social)
  expect(rich.now.finance!.policy).toBe('余剰活用')
  // The balance is an outlay of existing cash, not a new bond issue.
  expect(rich.now.finance!.issued).toBe(0)
  expect(rich.now.reserves).toBeLessThan(
    rich.now.trend * 3 + (rich.now.revenue * 30) / 365.2425,
  )
})

it('lets national values divide spare cash between tax cuts and spending', () => {
  const at = (trade: number) =>
    close(3, ({ f }) => {
      f.values.trade = trade
    }).now.spending
  expect(at(0)).toBeGreaterThan(at(100))
})

it('moves the income tax at most one point per quarterly review', () => {
  const x = closed()
  const rates = [x.b.nextIncomeRate!]
  for (let i = 0; i < 360; i++) {
    x.f.budget!.reserves = x.f.budget!.trend * 3
    step(x.w)
    rates.push(x.f.budget!.nextIncomeRate!)
  }
  for (let i = 1; i < rates.length; i++)
    expect(Math.abs(rates[i] - rates[i - 1])).toBeLessThanOrEqual(0.01 + 1e-12)
  expect(rates.at(-1)!).toBeLessThan(rates[0])
  expect(rates.at(-1)!).toBeGreaterThanOrEqual(0)
})
