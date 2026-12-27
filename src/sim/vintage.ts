import { YEAR } from './core'
import type { Base } from './types'

// One capacity-weighted mean commissioning day per asset class. This also
// covers partial housing orders without appending a record each quarter.
type Stock = { units: number; built: number }
export type Vintage = {
  day: number
  housing: Stock
  dome: Stock
  industry: Stock
  facilities: Stock[]
}

function observe(stock: Stock, units: number, day: number) {
  if (units > stock.units) {
    stock.built += (day - stock.built) * ((units - stock.units) / units)
  }
  // Mothballing is proportional across vintages.
  stock.units = units
}

export function surveyBuildings(b: Base, day: number) {
  const initial = (units: number) => ({ units, built: b.founded })
  const v = (b.vintage ??= {
    day,
    housing: initial(b.capacity),
    dome: initial(b.habitat?.level ?? 0),
    industry: initial(b.industryProjects ?? 0),
    facilities: b.facilities.map((x) => initial(x.level)),
  })
  v.day = day
  observe(v.housing, b.capacity, day)
  observe(v.dome, b.habitat?.level ?? 0, day)
  observe(v.industry, b.industryProjects ?? 0, day)
  for (let i = 0; i < b.facilities.length; i++) {
    observe((v.facilities[i] ??= initial(0)), b.facilities[i].level, day)
  }
}

// Baseline maintenance covers the first decade. Allow another half of
// the baseline over a 50-year housing replacement cycle.
export function upkeepFactor(v: Vintage | undefined, stock: Stock | undefined) {
  if (!v || !stock || !stock.units) return 1
  return (
    1 + Math.min(0.5, Math.max(0, ((v.day - stock.built) / YEAR - 10) / 100))
  )
}
