import type { engine } from '../wasm/engine'
import { habitatLimit } from './habitat'
import { consumptionRate } from './tax'
import type { Base, Faction } from './types'

// Market and City in monthlyResidents.zig. Keep the groups on their own
// account: the district's order is not a substitute for local deposits.
const marketWords = 18 + 4 * 11
const cityWords = 29 + 4 * 9
export function residentWords(areas: number, sites: number) {
  return areas * marketWords + sites * cityWords
}

export type ResidentPlan = {
  market: Base
  sites: Base[]
  data: Float64Array
  accepted: boolean
}

export function prepareResidents(
  market: Base, sites: Base[], owner: Faction, quarterly: boolean,
  monthly: NonNullable<typeof engine>['production'],
): ResidentPlan | undefined {
  const h = market.households
  if (!h || !(market.population > 0) || h.groups.length !== 4) return
  for (const b of sites)
    if (!b.plant || !b.labor || b.unmanned || !(b.population > 0) ||
        b.households?.groups.length !== 4) return
  const d = monthly.allocate(residentWords(1, sites.length))
  d[0] = market.population
  d[1] = market.serviceDemand ?? 0
  d[2] = h.durableBought ?? 0
  d[3] = h.durableOrder ?? 0
  d[4] = 1 + consumptionRate
  d[5] = h.duration
  d[6] = h.hardship
  d[7] = +quarterly
  d[17] = 0
  for (let i = 0; i < 4; i++) {
    const g = h.groups[i], at = 18 + 11 * i
    d[at] = g.population
    d[at + 1] = g.essential
    d[at + 2] = g.optional
    d[at + 3] = g.durableOrder ?? 0
    d[at + 4] = g.serviceOrder ?? 0
    d[at + 5] = g.reserveTarget ?? 0
  }
  for (let i = 0; i < sites.length; i++) {
    const b = sites[i], l = b.labor!, house = b.housing
    const at = marketWords + cityWords * i
    d[at] = b.population
    d[at + 1] = l.payroll
    d[at + 2] = l.incomeTax
    d[at + 3] = b.insurance?.rate ?? 0
    d[at + 4] = l.force
    d[at + 5] = l.unemployed
    d[at + 6] = l.unemployment
    d[at + 7] = l.reference
    d[at + 8] = b.capacity
    d[at + 9] = b.works?.ringSeats ?? 0
    d[at + 10] = habitatLimit(b, owner)
    d[at + 11] = b.infrastructure?.coverage ?? 1
    d[at + 12] = house?.condition ?? 1
    d[at + 13] = b.visitors ?? 0
    d[at + 14] = owner.bank?.rate ?? 0.045
    d[at + 15] = +!!house
    d[at + 16] = house?.rent ?? 0
    d[at + 17] = house?.price ?? 0
    d[at + 18] = house?.expectation ?? 0
    d[at + 19] = house?.ownership ?? 0.65
    for (let g = 0; g < 4; g++) d[at + 29 + g * 9] = b.households!.groups[g].population
  }
  return { market, sites, data: d, accepted: false }
}

// Wages can change after the production close. An arrears recovery in one
// city invalidates that pay slip, not the market's delivered goods.
export function takeHome(plan: ResidentPlan, b: Base, i: number) {
  const d = plan.data, at = marketWords + cityWords * i, l = b.labor!
  if (d[17] !== 1 || plan.sites[i] !== b || l.payroll !== d[at + 1] ||
      l.incomeTax !== d[at + 2] || (b.insurance?.rate ?? 0) !== d[at + 3]) return
  if (b.insurance) b.insurance.premiums = d[at + 20]
  return d[at + 21]
}

export function purchases(plan: ResidentPlan, b: Base) {
  const d = plan.data, h = b.households!, p = b.plant!
  plan.accepted = false
  if (plan.market !== b || d[17] !== 1 || b.population !== d[0] ||
      (b.serviceDemand ?? 0) !== d[1] || (h.durableBought ?? 0) !== d[2] ||
      (h.durableOrder ?? 0) !== d[3] || (p.household ?? 0) !== d[8] ||
      (p.essentialPaid ?? 0) !== d[9] || (p.salePrice?.[32] ?? p.price[32]) !== d[10] ||
      h.groups.length !== 4) return
  for (let i = 0; i < 4; i++) {
    const g = h.groups[i], at = 18 + i * 11
    if (g.population !== d[at] || g.essential !== d[at + 1] ||
        g.optional !== d[at + 2] || (g.durableOrder ?? 0) !== d[at + 3] ||
        (g.serviceOrder ?? 0) !== d[at + 4] || (g.reserveTarget ?? 0) !== d[at + 5]) return
  }
  plan.accepted = true
  return d
}

export function memberRow(plan: ResidentPlan, b: Base, i: number) {
  const d = plan.data, at = marketWords + cityWords * i
  if (!plan.accepted || plan.sites[i] !== b || b.population !== d[at]) return
  const groups = b.households!.groups
  for (let g = 0; g < 4; g++) {
    if (groups[g].population !== d[at + 29 + 9 * g]) return
  }
  return at
}

export function rentalRow(plan: ResidentPlan, b: Base, owner: Faction, quarter: boolean) {
  const i = plan.sites.indexOf(b)
  if (i < 0) return
  const d = plan.data, at = marketWords + cityWords * i, h = b.housing
  if (d[17] !== 1 || d[7] !== +quarter || b.population !== d[at] ||
      b.labor!.payroll !== d[at + 1] || b.labor!.reference !== d[at + 7] ||
      b.capacity !== d[at + 8] || (b.works?.ringSeats ?? 0) !== d[at + 9] ||
      (b.infrastructure?.coverage ?? 1) !== d[at + 11] ||
      (h?.condition ?? 1) !== d[at + 12] || (b.visitors ?? 0) !== d[at + 13] ||
      (owner.bank?.rate ?? 0.045) !== d[at + 14] || +!!h !== d[at + 15] ||
      (h?.rent ?? 0) !== d[at + 16] || (h?.price ?? 0) !== d[at + 17] ||
      (h?.expectation ?? 0) !== d[at + 18] || (h?.ownership ?? 0.65) !== d[at + 19] ||
      habitatLimit(b, owner) !== d[at + 10]) return
  return at
}
