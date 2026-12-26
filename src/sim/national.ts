import { marketAccess } from './tradeAccess'
import { canExport } from './stability'
import { empty, resources } from './core'
import { takeStock } from './building'
import type { Goods, Base, World } from './types'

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

type Draw = { b: Base; i: number; units: number }
function draws(
  w: World,
  id: string,
  cost: Partial<Goods>,
  origin: Base,
): Draw[] | undefined {
  if (origin.ownerId !== id || origin.blockade || w.bases[origin.id] !== origin)
    return
  // Ordinary projects can only draw on stores co-located at departure.
  // Emergency evacuations retain centrally funded rescue as an abstraction.
  const rescue = origin.status === 'evacuating'
  const depots: Base[] = []
  const available = empty()
  for (const key in w.bases) {
    const b = w.bases[key]
    if (
      b.ownerId !== id ||
      b.blockade ||
      (!rescue &&
        (b.bodyId !== origin.bodyId ||
          (b !== origin && (b.ring || origin.ring))))
    )
      continue
    if (b.kind === 'colony' && !canExport(w, b) && !(rescue && b === origin))
      continue
    if (b === origin) depots.unshift(b)
    else depots.push(b)
    for (const r of resources) available[r] += b.stock[r]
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
      const units = Math.min(left, b.stock[resources[i]])
      if (units > 0) list.push({ b, i, units })
      left -= units
    }
  }
  return list
}

export function spendNational(
  w: World,
  id: string,
  cost: Partial<Goods>,
  origin: Base,
): boolean {
  const list = draws(w, id, cost, origin)
  if (!list) return false
  for (const { b, i, units } of list) b.stock[resources[i]] -= units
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
): boolean {
  const f = w.factions[id],
    p = origin.plant
  if (!f.budget || !p || equipment.some(([i, n]) => p.stock[i] < n))
    return false
  const list = draws(w, id, goods, origin)
  if (!list) return false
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
  if (!Number.isFinite(bill) || f.budget.reserves < bill) return false
  for (const { b, i, units } of list) {
    b.stock[resources[i]] -= units
    if (b.enterpriseStock) b.enterpriseStock.shipped[i] += units
  }
  for (const [i, n] of equipment) takeStock(origin, i, n)
  f.budget.reserves -= bill
  f.settlementBill = (f.settlementBill ?? 0) + bill
  return true
}

// Check permission at dispatch and arrival. A destination can change hands in transit.
export function canTrade(w: World, a: string, b: string) {
  return marketAccess(w, a, b) !== '全面禁輸'
}
