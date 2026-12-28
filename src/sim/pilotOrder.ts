import type { Port } from './portQuotes'

// A call-off for a pilot batch. Its legs are ordinary independent contracts:
// cancelling the outstanding request cannot undo a voyage or erase its debt.
export type PilotOrder = {
  product: number
  margin: number
  inputs: [number, number][]
  since?: number
  status?: 'waiting' | 'ordered' | 'inbound' | 'cancelled' | 'ready'
}
type Quote = {
  quantity: number
  landed: number
}
export function planPilot(
  to: Port,
  order: PilotOrder,
  day: number,
  incoming: Float64Array | undefined,
  offers: ReadonlyMap<number, Quote> | undefined,
  room: number,
) {
  const missing: number[] = []
  let cost = 0,
    book = 0,
    partial = false,
    inbound = false
  for (const [i, units] of order.inputs) {
    const stock = to.plant.stock[i]
    if (stock >= units) continue
    const sent = incoming?.[i] ?? 0
    if (sent > 0) inbound = true
    const gap = units - stock - sent
    if (gap <= 0) continue
    missing.push(i)
    const quote = offers?.get(i)
    if (!quote) partial = true
    else {
      const lot = Math.min(gap, quote.quantity)
      cost += lot * quote.landed
      book += lot * to.plant.price[i]
    }
  }
  if (!missing.length) {
    order.status = inbound ? 'inbound' : 'ready'
    if (!inbound) order.since = undefined
    return
  }
  const since = (order.since ??= day)
  // Compare the extra cost of replacing the missing items with another
  // review at book prices. The annual option lapses after 12 closings.
  const cancel = order.margin
  const delay = (cancel * (day - since + 30)) / 360
  const replace = partial || cost > room ? Infinity : cost - book
  if (day - since >= 360 || Math.min(replace, delay) >= cancel) {
    order.status = 'cancelled'
    order.since = undefined
    return
  }
  if (replace > delay) {
    order.status = 'waiting'
    return
  }
  order.status = 'ordered'
  return missing
}
