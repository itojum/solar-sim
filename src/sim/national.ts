import { baseIndex, regionKey } from './baseIndex'
import { marketAccess } from './tradeAccess'
import { canExport } from './stability'
import { empty, resources } from './core'
import { takeStock } from './building'
import { rations } from './materialId'
import { pantry } from './spoilage'
import type { Goods, Base, Resource, Faction, World } from './types'

// Ownership is read at transaction time, so independence transfers inventory
// immediately. Ships and blockaded depots are excluded from project spending.
export function nationalLedger(w: World, id: string) {
  const bases = Object.values(w.bases).filter((b) => b.ownerId === id)
  const available = empty(),
    cargo = empty()
  for (const b of bases)
    if (!b.blockade && (b.kind !== 'colony' || canExport(w, b)))
      for (const r of resources) available[r] += b.stock[r]
  for (const s of Object.values(w.ships))
    if (s.ownerId === id) for (const r of resources) cargo[r] += s.cargo[r]
  return { bases, available, cargo }
}

// The distressed colony can spend its last supplies. Other ports must
// preserve working stocks when paying for dispatch or a diversion.
function stockFor(b: Base, r: Resource, protect: boolean) {
  return protect ? Math.max(0, b.stock[r] - 0.2 * b.reserves[r]) : b.stock[r]
}
function mealsFor(b: Base, protect: boolean) {
  const keep = protect ? Math.max(0, 0.2 * b.reserves.food - b.stock.food) : 0
  return Math.max(0, pantry(b) - keep)
}

type Draw = { b: Base; i: number; units: number }
function draws(
  w: World,
  id: string,
  cost: Partial<Goods>,
  origin: Base,
  diversion = false,
): Draw[] | undefined {
  if (origin.ownerId !== id || origin.blockade || w.bases[origin.id] !== origin)
    return
  // Ordinary projects can only draw on stores co-located at departure.
  // Emergency evacuations retain centrally funded rescue as an abstraction.
  const rescue = origin.status === 'evacuating'
  const depots: Base[] = []
  const available = empty()
  const index = baseIndex(w)
  const sites = rescue
    ? index.byOwner.get(id)
    : index.byRegion.get(regionKey(id, origin.bodyId))
  for (const b of sites ?? []) {
    if (b.blockade || (!rescue && b !== origin && (b.ring || origin.ring)))
      continue
    if (b.kind === 'colony' && !canExport(w, b) && !(rescue && b === origin))
      continue
    if (b === origin) depots.unshift(b)
    else depots.push(b)
    const protect = diversion || (rescue && b !== origin)
    if (protect) {
      for (const r of resources) available[r] += stockFor(b, r, true)
    } else {
      available.water += b.stock.water
      available.metal += b.stock.metal
      available.energy += b.stock.energy
      available.food += b.stock.food
      available.fuel += b.stock.fuel
    }
    // Meals on board may as well come from preserved food.
    available.food += mealsFor(b, protect)
  }
  for (const r of resources) {
    const n = cost[r] ?? 0
    if (!Number.isFinite(n) || n < 0 || available[r] < n) return
  }
  const list: Draw[] = []
  for (let i = 0; i < resources.length; i++) {
    let left = cost[resources[i]] ?? 0
    for (const b of depots) {
      if (!left) break
      const units = Math.min(
        left,
        stockFor(b, resources[i], diversion || (rescue && b !== origin)),
      )
      if (units > 0) list.push({ b, i, units })
      left -= units
    }
    if (i === 3)
      for (const b of depots) {
        const units = Math.min(
          left,
          mealsFor(b, diversion || (rescue && b !== origin)),
        )
        if (units > 0) list.push({ b, i: rations, units })
        left -= units
      }
  }
  return list
}
function withdraw({ b, i, units }: Draw) {
  if (i === rations) b.plant!.stock[i] -= units
  else b.stock[resources[i]] -= units
}

export function spendNational(
  w: World,
  id: string,
  cost: Partial<Goods>,
  origin: Base,
  diversion = false,
): boolean {
  const list = draws(w, id, cost, origin, diversion)
  if (!list) return false
  list.forEach(withdraw)
  return true
}

// Settlement is a state undertaking. The treasury buys the stores, the ship
// and the equipment, so their makers are paid like by any customer.
// The yard's price already contains the metal of the hull it buys itself.
export function buyExpedition(
  w: World,
  id: string,
  goods: Goods,
  hullMetal: number,
  yardPrice: number,
  equipment: [item: number, units: number][],
  origin: Base,
  yard = origin,
): boolean {
  const f = w.factions[id]
  // A yard in another town builds with its own metal, already in its price.
  const away = yard !== origin
  if (away && yard.stock.metal - hullMetal < 0.15 * yard.reserves.metal)
    return false
  const quote = quoteStores(
    w,
    id,
    away ? { ...goods, metal: Math.max(0, goods.metal - hullMetal) } : goods,
    away ? 0 : hullMetal,
    yardPrice,
    equipment,
    origin,
  )
  const seller = w.factions[yard.ownerId]
  if (!f.budget || !quote || f.budget.reserves < quote.bill) return false
  if (seller !== f && !seller.budget) return false
  quote.take()
  if (away) yard.stock.metal -= hullMetal
  f.budget.reserves -= quote.bill
  // As with a freighter sold abroad, the price passes between the treasuries.
  if (seller !== f) {
    seller.budget!.reserves += yardPrice
    seller.yardReceipts = (seller.yardReceipts ?? 0) + yardPrice
  }
  f.settlementBill = (f.settlementBill ?? 0) + quote.bill
  return true
}
// Market price of the stores for a voyage. The buyer pays the bill and then
// takes delivery on the same day.
export function quoteStores(
  w: World,
  id: string,
  goods: Goods,
  hullMetal: number,
  yardPrice: number,
  equipment: [item: number, units: number][],
  origin: Base,
  protect = false,
) {
  const p = origin.plant
  if (!p || equipment.some(([i, n]) => p.stock[i] < n)) return
  const list = draws(w, id, goods, origin, protect)
  if (!list) return
  const price = (b: Base, i: number) =>
    b.plant?.salePrice?.[i] || b.plant?.price[i] || 0
  let bill = yardPrice,
    metal = hullMetal
  for (const [i, n] of equipment) bill += n * price(origin, i)
  for (const { b, i, units } of list) {
    const own = i === 1 ? Math.min(metal, units) : 0
    metal -= own
    bill += (units - own) * price(b, i)
  }
  if (!Number.isFinite(bill)) return
  const take = () => {
    for (const x of list) {
      withdraw(x)
      const ledger = x.b.enterpriseStock
      if (ledger) ledger.shipped[x.i] += x.units
    }
    for (const [i, n] of equipment) takeStock(origin, i, n)
  }
  return { bill, take }
}

// Check permission at dispatch and arrival. A destination can change hands in transit.
export function canTrade(w: World, a: string, b: string) {
  return marketAccess(w, a, b) !== '全面禁輸'
}

// Outstanding public orders still sit in reserves pending delivery.
export function fleetCash(w: World, f: Faction) {
  let free = f.budget!.reserves
  for (const b of baseIndex(w).byOwner.get(f.id) ?? []) {
    const warrant = b.plant?.warrant
    if (warrant?.owner === f.id) free -= warrant.arms + warrant.works
  }
  return free
}

// The yard bills the hull including its metal. The remaining stores are
// valued at the prices of the depots that actually supplied them.
export function payFleet(
  w: World,
  f: Faction,
  port: Base,
  goods: Goods,
  yardPrice = 0,
) {
  if (!f.budget) return false
  const quote = quoteStores(
    w,
    f.id,
    goods,
    yardPrice ? goods.metal : 0,
    yardPrice,
    [],
    port,
    true,
  )
  if (!quote || quote.bill > fleetCash(w, f)) return false
  quote.take()
  f.budget.reserves -= quote.bill
  const fleet = (f.fleet ??= { hulls: [], retired: 0, bill: 0 })
  fleet.bill += quote.bill
  return true
}
