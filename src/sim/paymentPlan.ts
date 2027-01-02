import { shipIds } from './shipIds'
import type { Contract } from './commerce'
import { mineProduct } from './factories'
import { cargoMonths } from './exports'
import type { Base, World } from './types'

// A fresh ledger for one closing. Prefer scheduled receipts to estimates.
// Amounts already in transit and unfilled orders are separate collateral.
export type Payment = {
  deposit?: number
  waiting?: boolean
  days: number
  afloat: number
  ordered: number
  price: number
}
export function paymentPlan(w: World) {
  const plan = new Map<Base, Map<number, Payment>>()
  function entry(b: Base, i: number, days: number) {
    let port = plan.get(b)
    if (!port) plan.set(b, (port = new Map()))
    let row = port.get(i)
    if (!row)
      port.set(i, (row = { days, afloat: 0, ordered: 0, price: Infinity }))
    row.days = Math.min(row.days, days)
    return row
  }
  function invoice(b: Base, c: Contract, days: number) {
    if (
      c.purchase ||
      c.resale ||
      !(c.goodsCr && c.goodsCr > 0) ||
      (c.seller && c.seller !== b.ownerId)
    )
      return
    let pledged = c.goodsCr
    if (c.manifest)
      for (const line of c.manifest)
        pledged -= c.goodsCr * (line.units / c.quantity)
    entry(b, c.item, days).afloat += Math.max(0, pledged - (c.prepaid ?? 0))
  }
  for (const s of w.lastMile ?? [])
    invoice(w.bases[s.originId!], s.contract!, s.route!.arrive - w.day)
  for (const id of shipIds(w)) {
    const s = w.ships[id]
    if (!s) continue
    const b = s.originId && w.bases[s.originId]
    if (!b || !s.route || !(s.route.arrive > w.day)) continue
    const days = s.route.arrive - w.day
    if (s.contract)
      invoice(
        b,
        s.contract,
        (s.contract.relay?.arrival ?? s.route.arrive) - w.day,
      )
    for (const parcel of s.parcels ?? [])
      invoice(
        b,
        parcel.contract,
        parcel.stop ? parcel.stop.route.arrive - w.day : days,
      )
  }
  // A merchant inquiry has no guaranteed departure or invoice. Budget one
  // loading cycle, plus a provisional leg only for producers paid on arrival.
  const waiting = new Map<Base, Map<number, number>>()
  for (const id in w.bases) {
    const b = w.bases[id],
      p = b.plant,
      held = b.enterpriseStock?.quantity
    if (!p || !held || b.blockade || b.unmanned) continue
    for (let i = 0; i < held.length; i++) {
      if (
        !(held[i] > 0 && p.stock[i] > 0) ||
        !((p.inquiries?.[i] ?? 0) > 0 || (b.supplyOrders?.[i] ?? 0) > 0) ||
        plan.get(b)?.has(i)
      )
        continue
      let items = waiting.get(b)
      if (!items) waiting.set(b, (items = new Map()))
      items.set(i, (mineProduct(i) ? 1 : 2) * cargoMonths * 30)
    }
  }
  for (const key in w.lines) {
    const a = w.agreements?.[key],
      line = w.lines[key]
    if (waiting.size && line.cycle) {
      const origin = w.bases[line.from]
      const items = waiting.get(origin)
      const prior = items?.get(line.item)
      if (prior !== undefined) {
        const target = w.bases[line.to]
        if (target && !target.blockade && target.status !== 'abandoned' &&
            line.seller === origin.ownerId && line.buyer === target.ownerId) {
          const days = Math.max(0, line.next - w.day) +
            (mineProduct(line.item) ? 0 : line.cycle / 2)
          items!.set(line.item, Math.min(prior, days))
        }
      }
    }
    if (
      !a ||
      !line.cycle ||
      a.state !== '有効' ||
      a.reprice ||
      a.expires < Math.max(w.day, a.next) ||
      a.interval <= 0
    )
      continue
    const b = w.bases[a.from],
      buyer = w.bases[a.to]
    if (
      !b?.supplyOrders?.[a.item] ||
      !buyer ||
      buyer.blockade ||
      buyer.status === 'abandoned' ||
      a.seller !== b.ownerId ||
      a.buyer !== buyer.ownerId
    )
      continue
    // The last round trip is known, the next transfer window is not.
    const row = entry(
      b,
      a.item,
      Math.max(0, a.next - w.day) + (mineProduct(a.item) ? 0 : line.cycle / 2),
    )
    let privateOrders = 0
    for (const id in a.suppliers) privateOrders += a.suppliers[id].ordered
    const share = a.ordered > 0 ? Math.max(0, 1 - privateOrders / a.ordered) : 1
    row.ordered = Math.min(
      b.supplyOrders[a.item],
      row.ordered + (30 * a.quantity * share) / a.interval,
    )
    row.price = Math.min(row.price, a.unitPrice)
    if (a.deposit && !a.segregated) row.deposit = (row.deposit ?? 0) + a.deposit
  }
  // Post estimates last in port/item order. A dated order supersedes even
  // an earlier pickup estimate, regardless of the order of the lines.
  for (const [b, items] of waiting)
    for (const [i, days] of items)
      if (!plan.get(b)?.has(i)) entry(b, i, days).waiting = true
  return plan
}
