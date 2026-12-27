import { financePurchase, purchaseRoom } from './credit'
import type { Base, World } from './types'

// Only old saves can contain shipments with no escrow. During the transition
// keep the affected desk out of the new-order market until they clear. Avoid
// scanning every ship on every bid once all shipments have funded contracts.
const fundedWorlds = new WeakSet<World>()
function legacyInvoice(w: World, b: Base) {
  if (fundedWorlds.has(w)) return false
  let pending = false
  for (const load of w.ground?.transit ?? []) {
    if (!load.items.some((p) => p.escrow === undefined)) continue
    if (load.to === b.id) return true
    pending = true
  }
  for (const id in w.ships) {
    const s = w.ships[id]
    if (
      (s.contract && s.contract.escrow === undefined) ||
      (s.quote && s.quote.escrow === undefined)
    ) {
      if (s.targetId === b.id) return true
      pending = true
    }
    for (const p of s.parcels ?? []) {
      if (p.contract.escrow !== undefined) continue
      if ((p.stop?.targetId ?? s.targetId) === b.id) return true
      pending = true
    }
  }
  if (!pending) fundedWorlds.add(w)
  return false
}

// The founding team may buy before a formal office exists. Insolvent desks
// must clear their old overdraft from receipts or their own free reserves before taking new orders.
export function importRoom(w: World, b: Base) {
  const desk = b.businesses?.商社
  const cash = b.merchants ?? 0
  if (desk?.state === '閉鎖' || legacyInvoice(w, b)) return 0
  const net = cash + available(b)
  return net < 0 ? 0 : net + purchaseRoom(w.factions[b.ownerId], b)
}

function available(b: Base) {
  const x = b.businesses?.商社
  return x ? Math.max(0, x.reserves - (x.payroll ?? 0) - (x.arrears ?? 0)) : 0
}

// Commit cash at the last decision point. Every other port sees the reduced
// bank balance, even in a different market or transport mode on the same day.
export function fundImport(w: World, b: Base, amount: number) {
  const cash = b.merchants ?? 0
  if (
    b.businesses?.商社?.state === '閉鎖' ||
    cash + available(b) < 0 ||
    !Number.isFinite(amount) ||
    amount < 0 ||
    legacyInvoice(w, b)
  )
    return false
  if (amount <= cash) return true
  const own = Math.min(available(b), amount - cash)
  const loan = amount - cash - own
  if (!financePurchase(w.factions[b.ownerId], b, loan, true)) return false
  if (own) b.businesses!.商社.reserves -= own
  b.merchants = amount
  return true
}

// Cash in transit belongs to this particular order. It cannot be distributed
// as dividends or used by another order. Old orders had no such deposit.
export type Escrow = { escrow?: number }
export function hold(b: Base, order: Escrow, amount: number) {
  order.escrow = amount
  b.merchants = (b.merchants ?? 0) - amount
}
export function release(b: Base, order: Escrow) {
  if (order.escrow === undefined) return
  b.merchants = (b.merchants ?? 0) + order.escrow
  order.escrow = undefined
}
