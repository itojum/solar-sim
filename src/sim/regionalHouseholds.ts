import { memberRow, takeHome, type ResidentPlan } from './monthlyResidents'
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

export function settleRegionalHouseholds(market: Base, sites: Base[], plan?: ResidentPlan) {
  const pool = market.households!
  const deposits = [0, 0, 0, 0]
  let force = 0,
    idle = 0,
    net = 0
  market.dividends = market.serviceSales = 0
  const insurance = market.insurance!
  for (let city = 0; city < sites.length; city++) {
    const b = sites[city], l = b.labor!
    force += l.force
    idle += l.unemployed
    net += (plan && takeHome(plan, b, city)) ?? netPayroll(b)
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
  const shares = settleHouseholds(market, net, sites, plan)

  // Record consumption at the point of delivery. The members of each
  // stratum fund that bill in proportion to their existing deposits. Return
  // wages where the jobs were paid and dividends where they were earned.
  const sales = market.plant!.household!
  for (let city = 0; city < sites.length; city++) {
    const b = sites[city]
    const h = b.households!,
      labor = b.labor!
    const at = plan && memberRow(plan, b, city)
    const data = at === undefined ? undefined : plan!.data
    const pay = data && net === data[11] && labor.payroll === data[at! + 1] &&
      labor.incomeTax === data[at! + 2] && b.insurance!.premiums === data[at! + 20]
    const people = b.population / market.population
    const payroll = labor.payroll - labor.incomeTax - b.insurance!.premiums
    const payShare = net ? Math.max(0, payroll) / net : 0
    const equity = market.dividends ? (b.dividends ?? 0) / market.dividends : 0
    const purchases = sales ? b.plant!.household! / sales : 0
    h.durableOrder = h.durableBought = 0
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
      const pos = 24 * city + 6 * i
      const k = at === undefined ? 0 : at + 29 + 9 * i
      g.wages = pay ? data![k + 7] : shares ? shares[pos + 1] : row.wages * payShare
      g.support = pay ? data![k + 8] : shares ? shares[pos + 2] : row.support * payShare
      g.dividends = shares ? shares[pos + 3] : row.dividends * equity
      g.spent = shares ? shares[pos + 4] : row.spent * purchases
      if (data) {
        g.reserveTarget = data[k + 6]
        g.essential = data[k + 1]
        g.optional = data[k + 2]
        g.durableOrder = data[k + 3]
        g.durableBought = data[k + 4]
      } else {
        const members = shares ? shares[pos] : row.population ? g.population / row.population : people
        g.reserveTarget = row.reserveTarget! * members
        g.essential = row.essential * people
        g.optional = row.optional * people
        g.durableOrder = row.durableOrder! * members
        g.durableBought = row.durableBought! * members
      }
      h.durableOrder += g.durableOrder
      h.durableBought += g.durableBought
      g.durables = (g.durables ?? 0) + g.durableBought
      g.serviceOrder = data ? data[k + 5] : row.serviceOrder! * people
      g.leisure = row.leisure
      if (shares) g.savings = shares[pos + 5]
      else {
        if (deposits[i] > 0) g.savings *= 1 - row.spent / deposits[i]
        g.savings += g.wages + g.support + g.dividends
      }
    }
  }
}
