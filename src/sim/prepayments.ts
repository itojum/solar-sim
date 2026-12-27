import type { Agreement } from './agreements'
import type { Contract } from './commerce'
import { factoryFor } from './factories'
import { credit, lineDemand } from './lines'
import type { Base, Business, World } from './types'

function producer(b: Base, item: number) {
  const name = factoryFor(item)
  return name ? b.businesses?.[name] : undefined
}

export type PaymentTerms = {
  seller: number
  buyer: number
  deposit: number
  loading: number
  acceptance: number
}

// Scores are -1 (impaired), 0 (unproven) or +1 (established).
// A voyage still underway says nothing about the seller's reliability.
export function paymentTerms(
  w: World,
  from: Base,
  to: Base,
  item: number,
  a?: Agreement,
): PaymentTerms {
  if (a?.payment && !a.reprice) return a.payment
  const x = producer(from, item)
  const completed = a ? a.ordered - a.inTransit : 0
  const filled = a && completed > 0 ? a.delivered / completed : 0
  const seller =
    x?.badDebt ||
    x?.merchantDue ||
    x?.delinquent ||
    (x?.losses ?? 0) >= 9 ||
    (completed > 0 && filled < 0.8)
      ? -1
      : filled >= 0.95 && (x?.earningsTrend ?? 0) > 0
        ? 1
        : 0
  const bank = w.factions[to.ownerId].bank
  const debt = Math.max(0, -(to.merchants ?? 0))
  const limit = credit(w, to)
  const buyer =
    bank?.crisis || debt > 0.5 * limit
      ? -1
      : bank &&
          bank.stress < 0.22 &&
          limit > 0 &&
          debt < 0.1 * limit &&
          (a?.delivered ?? 0) > 0
        ? 1
        : 0
  const deposit = 30 + 10 * seller - 5 * buyer
  const acceptance = 30 + 10 * buyer - 5 * seller
  return {
    seller,
    buyer,
    deposit,
    loading: 100 - deposit - acceptance,
    acceptance,
  }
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
  const terms = paymentTerms(w, from, to, a.item, a)
  const amount = (terms.deposit / 100) * a.quantity * a.unitPrice
  if (!(amount > 0 && amount <= room)) return undefined
  transfer(from, to, a.item, amount)
  a.payment = terms
  a.deposit = amount
  return amount
}

// A new route is signed at loading. On repeat voyages the deposit for the
// next lot is already on the books. Reconcile differences in lot size here.
export function loadPayment(
  w: World,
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
  const terms = paymentTerms(w, from, to, c.item, a)
  const paid =
    ((terms.deposit + terms.loading) / 100) * c.quantity * c.unitPrice
  const change = paid - (a?.deposit ?? 0)
  if (change > room - (from.ownerId === to.ownerId ? c.cost : 0)) return false
  transfer(from, to, c.item, change)
  if (a) a.deposit = undefined
  c.payment = terms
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
