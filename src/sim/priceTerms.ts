import { YEAR } from './core'
import type { Faction } from './types'

// Reference prices in new contracts respond to local conditions. No repricing
// of old inventories, debts or cash. Actual transaction prices remain market set.
export function renewPrices(f: Faction, unemployment: number) {
  const cpi = f.accounts?.cpi
  if (!cpi || !Number.isFinite(cpi) || cpi <= 0) return
  const previous = f.priceTerms
  const index = previous?.index ?? 1
  const last = previous?.cpi ?? cpi
  const average = last + (cpi - last) / 6
  const inflation = (Math.log(average / last) * YEAR) / 30
  // At twice catalogue prices, a stable CPI needs no further nominal drift.
  const target = Math.log1p(0.03) * (1 - Math.log2(index))
  const slack = Math.max(0, unemployment - 0.04)
  const adjustment = Math.max(
    -0.06,
    Math.min(
      0.08,
      target +
        0.7 * (target - inflation) -
        0.1 * slack -
        0.1 * Math.max(0, unemployment - 0.2),
    ),
  )
  f.priceTerms = {
    index: index * Math.exp((adjustment * 30) / YEAR),
    cpi: average,
  }
}
