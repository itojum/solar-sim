import { livingServices } from './services'
import {
  netPayroll,
  newHouseholds,
  openResidents,
  prepareHouseholds,
  privateServiceBill,
  regularHours,
  settleHouseholds,
} from './households'
import { domestic } from './products'
import type { Base, Faction } from './types'

// Household balances are pooled for one closing. A city keeps its residents,
// public entitlements, deposits and claims on lenders through any change of
// ownership. Each income group places one order against the pooled balance.
export function prepareRegionalHouseholds(
  market: Base,
  sites: Base[],
  owner: Faction,
) {
  const pool = newHouseholds()
  pool.basicScale = pool.spillover = pool.aid = 0
  let hours = 0
  market.housingProjects = 0
  market.basicCoverage = 0
  for (const b of sites) {
    const h = openResidents(b, owner)!
    const fraction = b.population / market.population
    hours += fraction * regularHours(b)
    market.housingProjects += b.housingProjects ?? 0
    market.basicCoverage += fraction * (b.basicCoverage ?? 1)
    pool.hardship += fraction * h.hardship
    pool.duration += fraction * h.duration
    pool.basicScale += fraction * h.basicScale
    pool.spillover += fraction * (h.spillover ?? 0)
    pool.aid += h.aid ?? 0
    for (let i = 0; i < pool.groups.length; i++) {
      const row = pool.groups[i],
        g = h.groups[i]
      row.population += g.population
      row.savings += g.savings
      row.wages += g.wages
      row.support += g.support
      row.benefits += g.benefits
      row.dividends += g.dividends
      row.durables = (row.durables ?? 0) + (g.durables ?? 0)
    }
  }
  prepareHouseholds(market, domestic, owner, { household: pool, hours })
  // Local service providers observe their share of this order before hiring.
  for (const b of sites) {
    const h = b.households!
    const fraction = b.population / market.population
    b.serviceDemand = market.serviceDemand! * fraction
    h.aspirations = pool.aspirations
    h.leisure = pool.leisure
    h.basicScale = pool.basicScale
    h.basics = pool.basics * fraction
    h.essentials = pool.essentials
    h.extra = pool.extra
    h.clothingOrder = pool.clothingOrder! * fraction
    h.preparedOrder = pool.preparedOrder! * fraction
    h.durableOrder = pool.durableOrder! * fraction
    h.durableBought = 0
  }
}

export function settleRegionalHouseholds(market: Base, sites: Base[]) {
  const pool = market.households!
  const deposits = [0, 0, 0, 0]
  let covered = 0,
    residents = 0
  let force = 0,
    idle = 0,
    net = 0
  market.dividends = market.serviceSales = 0
  const insurance = market.insurance!
  for (const b of sites) {
    const l = b.labor!
    const coverage = livingServices(b)
    b.households!.serviceCoverage = coverage
    if (coverage != null) {
      covered += coverage * b.population
      residents += b.population
    }
    force += l.force
    idle += l.unemployed
    net += netPayroll(b)
    insurance.premiums += b.insurance!.premiums
    insurance.payouts += b.insurance!.payouts
    market.dividends += b.dividends ?? 0
    const service = privateServiceBill(b)
    market.serviceSales += service + b.insurance!.payouts
    b.plant!.household = (b.plant!.household ?? 0) + service
    // Housing repairs, capital claims or overdue wages may have moved
    // deposits after orders were placed. Only the on-site balance is real.
    const groups = b.households!.groups
    for (let i = 0; i < groups.length; i++) deposits[i] += groups[i].savings
  }
  market.labor = {
    ...(market.labor ?? sites[0].labor!),
    force,
    unemployed: idle,
    unemployment: force ? idle / force : 0,
  }
  for (let i = 0; i < pool.groups.length; i++)
    pool.groups[i].savings = deposits[i]
  settleHouseholds(market, net, residents ? covered / residents : undefined)

  // Record consumption at the point of delivery. The members of each
  // stratum fund that bill in proportion to their existing deposits. Return
  // wages where the jobs were paid and dividends where they were earned.
  const sales = market.plant!.household!
  for (const b of sites) {
    const h = b.households!,
      labor = b.labor!
    const people = b.population / market.population
    const payroll = labor.payroll - labor.incomeTax - b.insurance!.premiums
    const payShare = net ? Math.max(0, payroll) / net : 0
    const equity = market.dividends ? (b.dividends ?? 0) / market.dividends : 0
    const purchases = sales ? b.plant!.household! / sales : 0
    h.durableOrder = h.durableBought = 0
    h.serviceCoverage ??= pool.serviceCoverage
    h.income = pool.income
    h.inequality = pool.inequality
    h.means = pool.means
    h.support = pool.support
    h.poverty = pool.poverty
    h.realized = pool.realized
    h.duration = pool.duration
    h.hardship = labor.unemployment
    for (let i = 0; i < pool.groups.length; i++) {
      const row = pool.groups[i],
        g = h.groups[i]
      const members = row.population ? g.population / row.population : people
      g.wages = row.wages * payShare
      g.support = row.support * payShare
      g.dividends = row.dividends * equity
      g.spent = row.spent * purchases
      // The budget is shared, but care is delivered locally.
      g.standard =
        row.standard + 15 * (h.serviceCoverage! - pool.serviceCoverage!)
      g.reserveTarget = row.reserveTarget! * members
      g.essential = row.essential * people
      g.optional = row.optional * people
      g.durableOrder = row.durableOrder! * members
      g.durableBought = row.durableBought! * members
      h.durableOrder += g.durableOrder
      h.durableBought += g.durableBought
      g.durables = (g.durables ?? 0) + g.durableBought
      g.serviceOrder = row.serviceOrder! * people
      g.leisure = row.leisure
      if (deposits[i] > 0) g.savings *= 1 - row.spent / deposits[i]
      g.savings += g.wages + g.support + g.dividends
    }
  }
}
