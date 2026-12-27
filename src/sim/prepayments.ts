import type { Agreement } from './agreements'
import type { Contract } from './commerce'
import { factoryFor } from './factories'
import { lineDemand } from './lines'
import type { Base, Business, World } from './types'

function producer(b: Base, item: number) {
  const name = factoryFor(item)
  return name ? b.businesses?.[name] : undefined
}

// Import merchants fund one lot. The producer can use the cash, but has
// earned nothing until inspection. The exporting port guarantees refunds.
function transfer(from: Base, to: Base, item: number, amount: number) {
  if (!amount) return
  const x = producer(from, item)
  to.merchants = (to.merchants ?? 0) - amount
  if (!x) {
    from.merchants = (from.merchants ?? 0) + amount
    return
  }
  const usable = Math.max(-Math.max(0, x.reserves), amount)
  x.reserves += usable
  x.customerFunds = Math.max(0, (x.customerFunds ?? 0) + amount) || undefined
  if (usable > amount) {
    const short = usable - amount
    from.merchants = (from.merchants ?? 0) - short
    x.merchantDue = (x.merchantDue ?? 0) + short
  }
}

export function cancelDeposit(w: World, a: Agreement) {
  if (!a.deposit) return
  const from = w.bases[a.from],
    to = w.bases[a.to]
  if (from && to) transfer(from, to, a.item, -a.deposit)
  a.deposit = undefined
}

export function reserveLot(w: World, a: Agreement, room: number) {
  const from = w.bases[a.from],
    to = w.bases[a.to]
  const x = producer(from, a.item)
  if (
    !x ||
    x.state === '閉鎖' ||
    x.newHire ||
    a.state !== '有効' ||
    a.reprice ||
    a.next >= a.expires ||
    from.blockade ||
    to.blockade ||
    !lineDemand(to, a.item)
  ) {
    cancelDeposit(w, a)
    return 0
  }
  if (a.deposit) return 0
  const amount = 0.3 * a.quantity * a.unitPrice
  if (!(amount > 0 && amount <= room)) return undefined
  transfer(from, to, a.item, amount)
  a.deposit = amount
  return amount
}

// A new route is signed at loading. On repeat voyages the deposit for the
// next lot is already on the books. Reconcile differences in lot size here.
export function loadPayment(
  from: Base,
  to: Base,
  c: Contract,
  a: Agreement | undefined,
  room: number,
) {
  const x = producer(from, c.item)
  if (
    c.resale ||
    !x ||
    x.newHire ||
    x.state === '閉鎖' ||
    !lineDemand(to, c.item)
  )
    return true
  const paid = 0.7 * c.quantity * c.unitPrice
  const change = paid - (a?.deposit ?? 0)
  if (change > room - (from.ownerId === to.ownerId ? c.cost : 0)) return false
  transfer(from, to, c.item, change)
  if (a) a.deposit = undefined
  c.prepaid = paid
  return true
}

// Reverse the advance before bookSale posts the invoice exactly once.
// The merchant settles the spread between contract and producer prices.
export function clearPayment(
  from: Base,
  to: Base,
  c: Contract,
  accepted: number,
) {
  if (!c.prepaid) return
  transfer(from, to, c.item, -c.prepaid)
  const spread =
    accepted * (c.unitPrice - (from.plant?.price[c.item] ?? c.unitPrice))
  from.merchants = (from.merchants ?? 0) + spread
  to.merchants = (to.merchants ?? 0) - spread
  c.prepaid = undefined
}

export function repayMerchants(b: Base, x: Business, cash: Business) {
  if (!x.merchantDue || cash.arrears || !(cash.reserves > 0)) return
  const paid = Math.min(
    Math.max(0, cash.reserves - (cash.customerFunds ?? 0)),
    x.merchantDue,
  )
  cash.reserves -= paid
  x.merchantDue = x.merchantDue - paid || undefined
  b.merchants = (b.merchants ?? 0) + paid
}
