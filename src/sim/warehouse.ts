import { financePurchase, purchaseRoom, settlePurchaseLoan } from './credit'
import { cargoMonths } from './exports'
import { factoryFor, mineProduct } from './factories'
import { askPrice, open, surplus } from './portQuotes'
import { canExport } from './stability'
import type { Base, Business, World } from './types'

// A subset of physical port stock, never an extra pile of goods.
export type OreLot = {
  seller: string
  quantity: number
  value: number
  borrowed: number
  day: number
  rate: number
}

export function availableOre(b: Base, i: number) {
  const s = b.enterpriseStock
  return s
    ? Math.max(0, s.quantity[i] - s.shipped[i] - (s.loaded?.[i] ?? 0))
    : 0
}

export function payMine(
  b: Base,
  x: Business,
  i: number,
  quantity: number,
  value: number,
  applied = 0,
) {
  const s = b.enterpriseStock!
  const cost = s.value[i] * (quantity / s.quantity[i])
  s.value[i] -= cost
  s.quantity[i] -= quantity
  x.reserves += value - applied
  const sale = ((s.purchases ??= {})[i] ??= { revenue: 0, cost: 0 })
  sale.revenue += value
  sale.cost += cost
}

// Split at historical cost. No revaluation when prices move between sailings.
export function takeOre(b: Base, i: number, quantity: number) {
  const lots = b.oreLots!,
    lot = lots[i]
  if (quantity >= lot.quantity) {
    delete lots[i]
    return lot
  }
  const share = quantity / lot.quantity
  const part = {
    ...lot,
    quantity,
    value: lot.value * share,
    borrowed: lot.borrowed * share,
  }
  lot.quantity -= quantity
  lot.value -= part.value
  lot.borrowed -= part.borrowed
  return part
}

function mature(w: World, b: Base, lot: OreLot) {
  if (lot.borrowed > 0)
    settlePurchaseLoan(w, b, lot.seller, lot.borrowed, lot.day, lot.rate, 0)
  lot.borrowed = 0
}

// Domestic sales, spoilage and ownership changes can remove stock before
// a ship is available. Do not postpone payment indefinitely on unsold lots.
export function reviewOreLots(w: World, b: Base) {
  if (!b.oreLots) return
  for (const key in b.oreLots) {
    const i = Number(key),
      lot = b.oreLots[i]
    const remaining =
      b.plant && b.status !== 'abandoned' && b.ownerId === lot.seller
        ? Math.max(0, b.plant.stock[i] - availableOre(b, i))
        : 0
    if (remaining < lot.quantity)
      mature(w, b, takeOre(b, i, lot.quantity - remaining))
    if (remaining > 0 && w.day - lot.day >= cargoMonths * 30) mature(w, b, lot)
  }
}

export function buyForExport(w: World) {
  const orders = new Map<Base, Map<number, number>>()
  for (const key in w.lines) {
    const a = w.agreements?.[key]
    if (
      !a ||
      a.state !== '有効' ||
      !mineProduct(a.item) ||
      a.reprice ||
      a.next >= a.expires
    )
      continue
    const b = w.bases[a.from]
    if (
      !b?.supplyOrders?.[a.item] ||
      b.ownerId !== a.seller ||
      w.bases[a.to]?.ownerId !== a.buyer
    )
      continue
    let row = orders.get(b)
    if (!row) orders.set(b, (row = new Map()))
    row.set(a.item, (row.get(a.item) ?? 0) + a.quantity)
  }
  for (const id in w.bases) {
    const b = w.bases[id]
    // The ground market runs after the production close. Reconcile goods
    // it removed before checking whether there is room for a new lot.
    if (b.oreLots) reviewOreLots(w, b)
    if (!b.enterpriseStock || !open(b) || !canExport(w, b)) continue
    const p = b.plant,
      f = w.factions[b.ownerId]
    for (let i = 7; i <= 13; i++) {
      if (b.oreLots?.[i] || !b.enterpriseStock.quantity[i]) continue
      const inquiry =
        (p.netback?.[i] ?? 0) > askPrice(b, i) ? (p.inquiries?.[i] ?? 0) : 0
      const demand = (orders.get(b)?.get(i) ?? 0) + inquiry * cargoMonths
      if (!(demand > 0 && p.price[i] > 0)) continue
      const x = b.businesses?.[factoryFor(i)!]
      if (!x || x.newHire || x.state === '閉鎖') continue
      const free = Math.min(
        surplus(b, i),
        p.stock[i],
        availableOre(b, i),
        demand,
      )
      // Existing deposits already finance part of the next lot.
      const ask = free * p.price[i] - (x.customerFunds ?? 0)
      if (!(ask > 0)) continue
      const cash = Math.min(ask, Math.max(0, b.merchants ?? 0))
      const borrowed = Math.min(ask - cash, purchaseRoom(f, b))
      const value = cash + borrowed
      if (!(value > 0) || !financePurchase(f, b, borrowed)) continue
      const quantity = Math.min(free, value / p.price[i])
      b.merchants = (b.merchants ?? 0) - cash
      payMine(b, x, i, quantity, value)
      ;(b.oreLots ??= {})[i] = {
        seller: b.ownerId,
        quantity,
        value,
        borrowed,
        day: w.day,
        rate: f.bank?.rate ?? 0,
      }
    }
  }
}
