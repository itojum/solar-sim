import type { Contract } from './commerce'
import type { Base, World } from './types'

// A fresh ledger for one closing. Only scheduled receipts set a horizon.
// Amounts already in transit and unfilled orders are separate collateral.
export type Payment = {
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
      c.resale ||
      !(c.goodsCr && c.goodsCr > 0) ||
      (c.seller && c.seller !== b.ownerId)
    )
      return
    entry(b, c.item, days).afloat += c.goodsCr
  }
  for (const id in w.ships) {
    const s = w.ships[id]
    const b = s.originId && w.bases[s.originId]
    if (!b || !s.route || !(s.route.arrive > w.day)) continue
    const days = s.route.arrive - w.day
    if (s.contract) invoice(b, s.contract, days)
    for (const parcel of s.parcels ?? []) invoice(b, parcel.contract, days)
  }
  for (const key in w.lines) {
    const a = w.agreements?.[key],
      line = w.lines[key]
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
    const row = entry(b, a.item, Math.max(0, a.next - w.day) + line.cycle / 2)
    row.ordered = Math.min(
      b.supplyOrders[a.item],
      row.ordered + (30 * a.quantity) / a.interval,
    )
    row.price = Math.min(row.price, a.unitPrice)
  }
  return plan
}
