import * as jobFields from './workplaceColumns'
import { engine } from '../wasm/engine'
import {
  quote,
  reservePurchase,
  commitPurchase,
  currentGroundTerms,
  type GroundFunding,
} from './shippingCreditWasm'
import { merchantLoan, financePurchase, purchaseRoom, type PurchaseDesk } from './credit'
import { START_DAY } from './core'
import type { Base, World } from './types'

// Only old saves can contain shipments with no escrow. During the transition
// keep the affected desk out of the new-order market until they clear. Avoid
// scanning every ship on every bid once all shipments have funded contracts.
const fundedWorlds = new WeakSet<World>()
export function legacyInvoice(w: World, b: Base) {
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

// The deficit itself consumes credit. Allow a small first draw, and
// refinance larger gaps only against demonstrated collections.
function creditRoom(w: World, b: Base, net: number, desk?: PurchaseDesk) {
  const room = purchaseRoom(w.factions[b.ownerId], b, true, desk)
  if (net >= 0) return room
  const repaid =
    b.merchantCredit?.owner === b.ownerId ? b.merchantCredit.repaid : 0
  const sales = Math.max(0, b.office?.last?.sales ?? 0)
  return -net <= Math.max(room * 0.01, repaid, sales) ? room : 0
}
export function canImport(w: World, b: Base) {
  return jobFields.stateCode(b.businesses?.商社) !== jobFields.closedState && cleared(w, b)
}

// Re-entry funds the old deficit and operating buffer separately.
// Do not pledge those reserves twice or assume new sales before delivery.
export function reopeningRoom(w: World, b: Base) {
  if (engine?.world)
    return quote(
      engine.world,
      w.factions[b.ownerId],
      b,
      0,
      w,
      legacyInvoice(w, b),
    )[2]
  if (!cleared(w, b)) return 0
  const cash = Math.max(0, b.merchants ?? 0)
  return cash + creditRoom(w, b, cash)
}

function cleared(w: World, b: Base) {
  if (legacyInvoice(w, b)) return false
  const debts = w.external?.debts[b.id]
  if (debts)
    for (const d of debts)
      if (d.due <= w.day && d.balance > 0) return false
  return true
}
export function importRoom(w: World, b: Base) {
  if (engine?.world) {
    const row = quote(
      engine.world,
      w.factions[b.ownerId],
      b,
      0,
      w,
      legacyInvoice(w, b),
    )
    return row[3] ? row[1] : 0
  }
  return canImport(w, b) ? approvedRoom(w, b) : 0
}

// A single market can reuse eligibility, but never cash or bank balances.
export function approvedRoom(w: World, b: Base, desk?: PurchaseDesk) {
  if (engine?.world)
    return quote(
      engine.world,
      w.factions[b.ownerId],
      b,
      0,
      w,
      legacyInvoice(w, b),
    )[1]
  const net = (b.merchants ?? 0) + available(b)
  return Math.max(0, net + creditRoom(w, b, net, desk))
}

export function available(b: Base) {
  const x = b.businesses?.商社
  return x ? Math.max(0, x.reserves - (jobFields.payroll(x) ?? 0) - (x.arrears ?? 0)) : 0
}

// Commit cash at the last decision point. Every other port sees the reduced
// bank balance, even in a different market or transport mode on the same day.
export function fundImport(
  w: World,
  b: Base,
  amount: number,
  arrival = w.day,
  confirm?: () => boolean,
  desk?: PurchaseDesk,
) {
  if (engine?.world) {
    if (amount <= (b.merchants ?? 0) && Number.isFinite(amount) && amount >= 0)
      return canImport(w, b) && (confirm?.() ?? true)
    return reservePurchase(
      engine.world,
      w.factions[b.ownerId],
      b,
      amount,
      arrival,
      confirm,
      { w, legacy: legacyInvoice(w, b) },
    )
  }
  const cash = b.merchants ?? 0
  if (!Number.isFinite(amount) || amount < 0 || !canImport(w, b)) return false
  if (amount <= cash) return confirm?.() ?? true
  const own = Math.min(available(b), amount - cash)
  const loan = amount - cash - own
  if (loan > 0) {
    if (cash + own < 0 && loan > creditRoom(w, b, cash + own, desk)) return false
    const due =
      START_DAY +
      90 * (1 + Math.ceil((Math.max(w.day, arrival) - START_DAY) / 90))
    if (!financePurchase(w.factions[b.ownerId], b, loan, due, confirm, desk))
      return false
  } else if (confirm && !confirm()) return false
  if (own) b.businesses!.商社.reserves -= own
  b.merchants = amount + ((b.merchants ?? 0) - cash)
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

// Used only with the invoice computed alongside this row. Any intervening
// change to the bank, imports, reserves or eligibility requires a fresh draw.
export function fundGroundImport(
  w: World,
  b: Base,
  amount: number,
  arrival: number,
  funding?: GroundFunding,
) {
  const row = funding?.reservation
  if (
    !row?.[37] ||
    row[30] !== amount ||
    row[31] !== arrival ||
    !currentGroundTerms(w, b, funding!.opening)
  )
    return fundImport(w, b, amount, arrival)
  if (!canImport(w, b)) return false
  const f = w.factions[b.ownerId],
    old = f.bank && merchantLoan(f.bank, b.id)
  return commitPurchase(f, b, old, row)
}
