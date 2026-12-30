import { rentalRow, type ResidentPlan } from './monthlyResidents'
import { retainContract } from './contractWork'
import { clamp, YEAR } from './core'
import { habitatLimit } from './habitat'
import type { Base, Faction } from './types'

export type Housing = {
  rent: number
  price: number
  expectation: number
  ownership: number
  vacant: number
  burden: number
  units: number
  cash: number
  imputed: number
  pending: number
  months: number
  condition: number
}
export const baseRent = 0.008
export function housingOutput(b: Base) {
  const h = b.housing
  return h ? h.cash + h.imputed : 0
}
export function netYield(h: Housing) {
  return ((1 - h.vacant) * h.rent * (YEAR / 30) * 0.8) / h.price
}
export function housingCredit(b: Base, principal: number) {
  const h = b.housing
  return h
    ? Math.max(
        0,
        0.8 * h.price * h.ownership * Math.min(b.population, b.capacity) -
          principal,
      )
    : Infinity
}

// Existing utility networks carry the first four fifths of the load.
// The expandable part needs the current month's local handling service.
export function residentialCoverage(b: Base) {
  return (
    (0.8 + 0.2 * (b.infrastructure?.coverage ?? 1)) *
    (b.housing?.condition ?? 1)
  )
}

export function finishHousing(b: Base, f: Faction) {
  const h = b.housing
  if (!h?.pending || --h.months > 0) return
  const room = Math.max(
    0,
    habitatLimit(b, f) - (b.works?.ringSeats ?? 0) - b.capacity,
  )
  const added = Math.min(room, h.pending)
  b.capacity += added
  h.pending -= added
  if (h.pending) h.months = 1
}

// Monthly rent is per occupied place. Renters transfer deposits to local
// owners. Owner occupation contributes services but cannot fund investment.
export function settleHousing(b: Base, f: Faction, quarter: boolean, plan?: ResidentPlan) {
  const groups = b.households?.groups
  if (
    !groups?.length ||
    b.unmanned ||
    !b.population ||
    !b.labor ||
    b.status === 'abandoned'
  ) {
    if (b.housing) b.housing.cash = b.housing.imputed = b.housing.units = 0
    return
  }
  const at = plan && rentalRow(plan, b, f, quarter)
  let rent: number, normal: number, h: Housing
  if (at !== undefined) {
    const row = plan!.data
    h = localHousing(b, 0)
    h.rent = row[at + 22]
    h.price = row[at + 23]
    h.expectation = row[at + 24]
    h.vacant = row[at + 25]
    h.burden = row[at + 26]
    h.imputed = row[at + 27]
    rent = row[at + 28]
    normal = 0
  } else {
    const wage = Math.max(0.001, b.labor.reference)
    // Rent is per resident. Use earnings per resident, including dependants.
    const earnings = b.labor.payroll / b.population
    normal = 0.18 * Math.max(wage * 0.2, Math.min(wage * 2.5, earnings))
    h = localHousing(b, normal)
    const seats =
      Math.min(b.capacity + (b.works?.ringSeats ?? 0), habitatLimit(b, f)) *
      residentialCoverage(b)
    const occupied = Math.min(b.population, seats)
    h.vacant =
      seats > 0 ? clamp(1 - (b.population + (b.visitors ?? 0)) / seats, 1) : 0
    const tight = clamp(b.population / Math.max(1, seats), 1.3) - 0.9
    const target = normal * clamp(1 + 2 * tight, 2, 0.4)
    h.rent += 0.12 * (target - h.rent)
    h.burden = h.rent / wage
    h.imputed = occupied * h.rent * h.ownership
    rent = occupied * h.rent * (1 - h.ownership)
  }
  // Rent never draws on the manufacturing-time savings balance. Wages,
  // arrears, family transfers and dividends have all been posted by now.
  let owners = 0,
    people = 0
  for (const g of groups) {
    owners += Math.max(0, g.savings)
    people += g.population
  }
  h.cash = 0
  for (const g of groups) {
    const paid = Math.min(
      Math.max(0, g.savings),
      (rent * g.population) / Math.max(1, people),
    )
    h.cash += paid
    g.savings -= paid
    owners -= paid
  }
  const net = h.cash - retainContract(b, '住宅管理', h.cash * 0.04)
  for (const g of groups) {
    const share =
      owners > 1e-6
        ? Math.max(0, g.savings) / owners
        : g.population / Math.max(1, people)
    const received = net * share
    g.savings += received
    g.capitalIncome = (g.capitalIncome ?? 0) + received
  }
  h.units = housingOutput(b) / h.rent
  if (!quarter || at !== undefined) return
  const rate = f.bank?.rate ?? 0.045
  const yieldRate = Math.max(0.025, rate + 0.02)
  const fundamental = (h.rent * (YEAR / 30) * 0.8 * (1 - h.vacant)) / yieldRate
  const last = h.price
  const bid = Math.max(normal * 12, fundamental * (1 + 3 * h.expectation))
  h.price += 0.35 * (bid - last)
  h.expectation = clamp(
    0.6 * h.expectation + 0.4 * 4 * (h.price / last - 1),
    0.2,
    -0.2,
  )
}

function localHousing(b: Base, normal: number): Housing {
  return (b.housing ??= {
    rent: normal,
    price: normal * 160,
    expectation: 0,
    ownership: 0.65,
    vacant: 0,
    burden: 0,
    units: 0,
    cash: 0,
    imputed: 0,
    pending: 0,
    months: 0,
    condition: 1,
  })
}

// A distressed sale is limited by both collateral and cash bids. Transfer
// deposits, never the appraised value, to the creditor.
export function auctionHomes(b: Base | undefined, due: number) {
  const h = b?.housing,
    groups = b?.households?.groups
  if (!b || !h || !groups || b.status === 'abandoned') return 0
  const places = Math.min(b.population, b.capacity)
  const price = h.price * 0.7
  const funds = groups.reduce(
    (n, g) => n + Math.max(0, g.savings - g.spent) * 0.1,
    0,
  )
  const sale = Math.min(funds, price * places * h.ownership, due)
  if (!(sale > 0)) return 0
  for (const g of groups)
    g.savings -= (Math.max(0, g.savings - g.spent) * 0.1 * sale) / funds
  h.ownership = Math.max(0, h.ownership - sale / (places * price))
  return sale
}
