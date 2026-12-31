import { activeOrder, orderNumber, orderState } from './loanLedger'
import * as jobFields from './workplaceColumns'
import { engine } from '../wasm/engine'
import { merchantFlow, procurementShare } from './merchantOffice'
import { financePurchase, purchaseRoom, settlePurchaseLoan } from './credit'
import { cargoMonths } from './exports'
import { factoryFor, mineProduct } from './factories'
import { askPrice, open, surplus } from './portQuotes'
import { canExport } from './stability'
import type { Base, Business, World } from './types'

export type MineAgreement = {
  seller: string
  monthly: number
  price: number
  expires: number
  last?: number
}

// A subset of physical port stock, never an extra pile of goods.
type Batch = {
  seller: string
  quantity: number
  value: number
  borrowed: number
  day: number
  rate: number
}

// Old saves and single deliveries are already a complete batch.
export type OreLot = Batch & { batches?: Batch[] }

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
  merchantFlow(b).purchases += value
  const cost = s.value[i] * (quantity / s.quantity[i])
  s.value[i] -= cost
  s.quantity[i] -= quantity
  x.reserves += value - applied
  const sale = ((s.purchases ??= {})[i] ??= { revenue: 0, cost: 0 })
  sale.revenue += value
  sale.cost += cost
}

function combine(batches: Batch[]): OreLot {
  // Consolidate adjacent debt-free stock so a stalled port cannot
  // accumulate an unbounded history of expired loans.
  while (batches.length > 1 && !batches[0].borrowed && !batches[1].borrowed) {
    const first = batches.shift()!
    batches[0].quantity += first.quantity
    batches[0].value += first.value
  }
  if (batches.length === 1) return batches[0]
  const lot = { ...batches[0], batches }
  for (let j = 1; j < batches.length; j++) {
    lot.quantity += batches[j].quantity
    lot.value += batches[j].value
    lot.borrowed += batches[j].borrowed
  }
  return lot
}

// Consume oldest deliveries first, retaining their original interest terms.
export function takeOre(b: Base, i: number, quantity: number) {
  const lots = b.oreLots!,
    lot = lots[i]
  if (quantity >= lot.quantity) {
    delete lots[i]
    return lot
  }
  const queue = lot.batches ?? [lot],
    taken: Batch[] = []
  while (quantity > 0 && queue.length) {
    const head = queue[0]
    if (quantity >= head.quantity) {
      taken.push(head)
      queue.shift()
      quantity -= head.quantity
    } else {
      const share = quantity / head.quantity
      const part = {
        ...head,
        quantity,
        value: head.value * share,
        borrowed: head.borrowed * share,
      }
      head.quantity -= quantity
      head.value -= part.value
      head.borrowed -= part.borrowed
      taken.push(part)
      break
    }
  }
  if (queue.length) lots[i] = combine(queue)
  else delete lots[i]
  return combine(taken)
}

export function settleStored(
  w: World,
  b: Base,
  lot: OreLot,
  receipt: number,
  limit = Infinity,
  before = Infinity,
) {
  const draws = []
  for (const batch of lot.batches ?? [lot]) {
    if (batch.day > before || limit <= 0) break
    const amount = Math.min(limit, batch.borrowed)
    if (!amount) continue
    draws.push({ borrowed: amount, day: batch.day, rate: batch.rate })
    limit -= amount
    batch.borrowed -= amount
    if (lot.batches) lot.borrowed = Math.max(0, lot.borrowed - amount)
  }
  if (draws.length) settlePurchaseLoan(w, b, lot.seller, draws, receipt)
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
      settleStored(w, b, takeOre(b, i, lot.quantity - remaining), 0)
    const held = b.oreLots[i]
    if (held?.borrowed)
      settleStored(w, b, held, 0, Infinity, w.day - cargoMonths * 30)
  }
}

// The first pass prices all eligible mine agreements together. Re-read
// cash and remaining inventory after loan reconciliation and earlier lots.
// Only a changed balance or a credit application requires a new quote.
type ExportOrder = { monthly: number; load: number }
function purchasePlan(w: World, orders: Map<Base, Map<number, ExportOrder>>) {
  const live = engine!.world!
  const data = [w.day, cargoMonths]
  const width = 27
  for (const id in w.bases) {
    const b = w.bases[id]
    if (!b.enterpriseStock || !open(b) || !canExport(w, b)) continue
    const p = b.plant
    for (let i = 7; i <= 13; i++) {
      const deal = b.mineAgreements?.[i]
      if (!deal && !b.enterpriseStock.quantity[i]) continue
      const order = orders.get(b)?.get(i),
        x = b.businesses?.[factoryFor(i)!]
      data.push(
        order?.monthly ?? 0,
        order?.load ?? 0,
        b.supplyOrders?.[i] ?? 0,
        p.netback?.[i] ?? 0,
        askPrice(b, i),
        p.inquiries?.[i] ?? 0,
        +(deal?.seller === b.ownerId),
        deal?.expires ?? 0,
        deal?.last ?? -Infinity,
        deal?.monthly ?? 0,
        deal?.price ?? 0,
        +(!!x && !x.newHire && jobFields.state(x) !== '閉鎖'),
        p.price[i],
        surplus(b, i),
        p.stock[i],
        b.oreLots?.[i]?.quantity ?? 0,
        availableOre(b, i),
        x?.customerFunds ?? 0,
        procurementShare(b),
        b.merchants ?? 0,
        Infinity,
        0,
        0,
        0,
        0,
        0,
        0,
      )
    }
  }
  if (data.length === 2) return
  // A bank operation can reuse the monthly ledger during commitment.
  const planned = live.ledger(82, data.length, (d) => d.set(data)).slice()
  let start = 2
  return (b: Base, i: number) => {
    const offset = start
    start += width
    const held = b.oreLots?.[i]?.quantity ?? 0,
      cash = b.merchants ?? 0
    if (
      held === planned[offset + 15] &&
      cash === planned[offset + 19] &&
      !planned[offset + 24]
    )
      return planned.subarray(offset, start)
    const credit = purchaseRoom(w.factions[b.ownerId], b)
    return live
      .ledger(82, 2 + width, (d) => {
        d[0] = w.day
        d[1] = cargoMonths
        d.set(data.slice(offset, start), 2)
        d[2 + 15] = held
        d[2 + 19] = cash
        d[2 + 20] = credit
      })
      .slice(2)
  }
}

export function buyForExport(w: World) {
  const orders = new Map<Base, Map<number, ExportOrder>>()
  for (const key in w.lines) {
    const a = w.agreements?.[key]
    if (
      !a ||
      orderState(a) !== activeOrder ||
      !mineProduct(a.item) ||
      a.reprice ||
      orderNumber(a, 'next') >= orderNumber(a, 'expires')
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
    const order = row.get(a.item) ?? { monthly: 0, load: 0 }
    order.monthly +=
      (Math.min(orderNumber(a, 'quantity'), w.lines![key].quantity) * 30) / orderNumber(a, 'interval')
    order.load += orderNumber(a, 'quantity')
    row.set(a.item, order)
  }
  const plan = engine?.world ? purchasePlan(w, orders) : undefined
  for (const id in w.bases) {
    const b = w.bases[id]
    // The ground market runs after the production close. Reconcile goods
    // it removed before checking whether there is room for a new lot.
    if (b.oreLots) reviewOreLots(w, b)
    if (!b.enterpriseStock || !open(b) || !canExport(w, b)) {
      if (b.mineAgreements) b.mineAgreements = undefined
      continue
    }
    const p = b.plant,
      f = w.factions[b.ownerId]
    for (let i = 7; i <= 13; i++) {
      let deal = b.mineAgreements?.[i]
      if (!deal && !b.enterpriseStock.quantity[i]) continue
      const x = b.businesses?.[factoryFor(i)!]
      let cash: number, borrowed: number, value: number, quantity: number
      const held = b.oreLots?.[i]
      if (plan) {
        const row = plan(b, i)
        if (!row[21] || !x) {
          if (deal) delete b.mineAgreements![i]
          continue
        }
        if (!deal || row[21] === 2) {
          deal = (b.mineAgreements ??= {})[i] = {
            seller: b.ownerId,
            monthly: row[9],
            price: row[10],
            expires: row[7],
          }
        }
        cash = row[23]
        borrowed = row[24]
        value = row[25]
        quantity = row[26]
        if (!(value > 0)) continue
      } else {
        const order = orders.get(b)?.get(i)
        const firm = Math.min(order?.monthly ?? 0, b.supplyOrders?.[i] ?? 0)
        const renew =
          !deal || deal.seller !== b.ownerId || w.day >= deal.expires
        const inquiry =
          (p.netback?.[i] ?? 0) >
          Math.max(askPrice(b, i), renew || !deal ? 0 : deal.price)
            ? (p.inquiries?.[i] ?? 0)
            : 0
        const demand = firm + inquiry
        if (
          !x ||
          x.newHire ||
          jobFields.state(x) === '閉鎖' ||
          !(demand > 0 && p.price[i] > 0)
        ) {
          if (deal) delete b.mineAgreements![i]
          continue
        }
        if (!deal || renew) {
          deal = (b.mineAgreements ??= {})[i] = {
            seller: b.ownerId,
            monthly: demand,
            price: p.price[i],
            expires: w.day + 360,
          }
        }
        if (deal.last !== undefined && w.day - deal.last < 30) continue
        // A voyage can take longer than a term. Only unsent goods occupy
        // the local buffer. Cut deliveries if downstream demand falls.
        const room =
          Math.min(
            surplus(b, i),
            p.stock[i],
            Math.max(firm * cargoMonths, order?.load ?? 0) +
              inquiry * cargoMonths,
          ) - (held?.quantity ?? 0)
        const free = Math.min(
          room,
          availableOre(b, i) - (x.customerFunds ?? 0) / p.price[i],
          Math.min(deal.monthly, demand) * procurementShare(b),
        )
        const ask = free * deal.price
        if (!(ask > 0)) continue
        cash = Math.min(ask, Math.max(0, b.merchants ?? 0))
        borrowed = Math.min(ask - cash, purchaseRoom(f, b))
        value = cash + borrowed
        if (!(value > 0)) continue
        quantity = Math.min(free, value / deal.price)
      }
      if (!financePurchase(f, b, borrowed)) continue
      b.merchants = (b.merchants ?? 0) - cash
      payMine(b, x, i, quantity, value)
      deal.last = w.day
      const batch = {
        seller: b.ownerId,
        quantity,
        value,
        borrowed,
        day: w.day,
        rate: f.bank?.rate ?? 0,
      }
      ;(b.oreLots ??= {})[i] = held
        ? combine([...(held.batches ?? [held]), batch])
        : batch
    }
  }
}
