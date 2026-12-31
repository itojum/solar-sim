import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { retainContract } from './contractWork'
import { products } from './products'
import { infrastructureShare } from './procurement'
import type { Base } from './types'

// One unit is a local handling slot for one mass unit during a closing.
// Storage and local distribution cannot be carried over or put on a ship.
export const infrastructurePrice = 0.004
export type Infrastructure = {
  worksPaid?: number
  settled: boolean
  capital: number // Installed slots after this period's construction.
  capacity: number // Slots available from previously completed works.
  demand: number
  price: number
  investment: number
  publicUnits: number
  privateUnits: number
  publicCost: number
  privateCost: number
  coverage: number
}

// Called after actual government equipment deliveries, before project grants
// use the same warrant. Allocate only part of delivered equipment to logistics.
// The purchase and material withdrawals have already been booked by manufacture.
export function prepareInfrastructure(b: Base) {
  const p = b.plant
  if (!p || b.status === 'abandoned' || b.unmanned) return
  let demand = 0
  for (let i = 0; i < products.length; i++) {
    // Electricity uses the grid. Exclude losses from goods actually handled.
    if (i === 2) continue
    const used = Math.max(0, p.used[i] - (p.spoiled?.[i] ?? 0))
    demand += products[i].mass * (used + Math.max(0, p.stock[i]) / 60)
  }
  const old = b.infrastructure
  const installed =
    old?.capital ?? Math.max(1, 70 * (b.industry ?? b.population / 1000))
  const l = b.labor
  const staff = l?.force ? Math.min(1, l.employed / l.force) : 0
  const price =
    infrastructurePrice * Math.max(0.5, (l?.reference || 0.15) / 0.15)
  // Power, fuel and maintenance are already metered by the shared facilities.
  const service = Math.max(0, (1 - b.damage) * (b.maintenancePaid ?? 1))
  const capacity =
    installed *
    Math.min(
      service,
      staff,
      b.stock.energy > 0 ? 1 : 0,
      b.stock.fuel > 0 ? 1 : 0.5,
    )
  const retained = installed * (1 - 1 / 240)
  const equipment = p.warrant?.owner === b.ownerId ? (p.warrant.civil ?? 0) : 0
  const cost = 100 * price
  const investment = Math.min(
    equipment * 0.1,
    Math.max(0, 1.5 * demand - retained) * cost,
  )
  b.infrastructure = {
    settled: false,
    capital: retained + investment / cost,
    capacity,
    demand,
    investment,
    price,
    publicUnits: 0,
    privateUnits: 0,
    publicCost: 0,
    privateCost: 0,
    // Construction uses the same previous-period coverage as its materials bid.
    coverage: old?.coverage ?? 1,
    worksPaid: undefined,
  }
}

// Existing warrant settlement pays public slots once, even if merchants have
// no cash. Their purchases use only the balance after wages and loan service.
export function settleInfrastructure(b: Base) {
  const x = b.infrastructure,
    p = b.plant
  if (!x || x.settled || !p || b.unmanned || b.status === 'abandoned') return
  x.settled = true
  const a = p.warrant
  const available = Math.min(x.capacity, x.demand)
  if (a && a.owner === b.ownerId) {
    x.publicCost = Math.min(
      available * x.price,
      infrastructureShare * a.works,
      Math.max(0, a.works - (a.civil ?? 0)),
    )
    x.publicUnits = x.publicCost / x.price
    a.civil = (a.civil ?? 0) + x.publicCost
    p.publicOrders = (p.publicOrders ?? 0) + x.publicCost
  }
  x.privateCost = Math.min(
    Math.max(0, b.merchants ?? 0),
    Math.max(0, available * x.price - x.publicCost),
  )
  x.privateUnits = x.privateCost / x.price
  if (x.privateCost > 0) {
    b.merchants! -= x.privateCost
    const office = b.businesses?.商社
    if (office && jobFields.state(office) !== '閉鎖') {
      branchFacts.setCost(
        office,
        (branchFacts.cost(office) ?? 0) + x.privateCost,
      )
      branchFacts.setProfit(
        office,
        branchFacts.profit(office) - x.privateCost,
      )
    }
  }
  const revenue = x.publicCost + x.privateCost
  x.coverage = x.demand > 0 ? Math.min(1, revenue / (x.demand * x.price)) : 1
  if (revenue) {
    // Site handling on construction jobs is part of the logistics invoice.
    // Materials and grants already paid to manufacturers are not sales here.
    const works = Math.min(0.15 * revenue, 0.05 * (x.worksPaid ?? 0))
    const retained =
      retainContract(b, '建設', works) +
      retainContract(b, '貨物輸送', revenue - works)
    b.dividends = (b.dividends ?? 0) + revenue - retained
  }
}
