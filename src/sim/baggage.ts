import type { Base, Ship } from './types'
import { newHouseholds, redistributeEmptyGroups, type Household } from './households'

type Account = Pick<Household, 'fundUnits'>
export function moveFundUnits(src: Account, dst: Account, fraction: number) {
  const held = src.fundUnits
  if (!held || !(fraction > 0)) return
  const part = Math.min(1, fraction)
  let units = dst.fundUnits
  for (const id in held) {
    const count = held[id]
    const amount = count * part
    if (!amount) continue
    held[id] = count - amount
    if (!units) dst.fundUnits = units = {}
    units[id] = (units[id] ?? 0) + amount
  }
}

// Emigrants take their share of the household savings on board, less what
// they pay for the voyage. Call before the passengers leave the census.
// With able, they come only from these income groups, in equal proportion.
export function boardSavings(b: Base, s: Ship, fare = 0, able?: boolean[]) {
  const groups = b.households?.groups
  if (!groups || !b.population) return
  let people = b.population
  if (able)
    people = groups.reduce((n, g, i) => n + (able[i] ? g.population : 0), 0)
  const share = people > 0 ? Math.min(1, s.passengers / people) : 0
  const purse = groups.map((g, i) => (!able || able[i] ? g.savings * share : 0))
  const total = purse.reduce((n, x) => n + x, 0)
  for (let i = 0; i < groups.length; i++) {
    if (!groups[i].fundUnits || (able && !able[i])) continue
    const claim: Account = {}
    moveFundUnits(groups[i], claim, share)
    if (claim.fundUnits)
      (s.fundUnits ??= Array(groups.length).fill(null))[i] = claim.fundUnits
  }
  if (!(total > 0) && !s.fundUnits) return
  for (let i = 0; i < groups.length; i++)
    groups[i].savings = Math.max(0, groups[i].savings - purse[i])
  const kept = total > 0 ? Math.max(0, 1 - fare / total) : 0
  s.savings = purse.map((x) => x * kept)
}
// Paid in where the passengers disembark. After a wreck the heirs at the
// port of departure inherit.
export function landSavings(b: Base, s: Ship) {
  const purse = s.savings
  s.savings = undefined
  if (!purse) return
  // Reopened sites can have no household ledger yet. Deposits brought in
  // are opening balances, not profits from the receiving port.
  const groups = (b.households ??= newHouseholds()).groups
  for (let i = 0; i < groups.length; i++) {
    groups[i].savings += purse[i]
    const units = s.fundUnits?.[i]
    if (units) moveFundUnits({ fundUnits: units }, groups[i], 1)
  }
  redistributeEmptyGroups(b.households, false)
  s.fundUnits = undefined
}
