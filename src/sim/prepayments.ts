import { activeOrder, orderNumber, orderState } from './loanLedger'
import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { engine } from '../wasm/engine'
import type { liveWorld } from '../wasm/live'
import { purchaseInput, commitPurchase } from './shippingCreditWasm'
import { workshop } from './ownerStock'
import { exportLimit } from './exportFunds'
import { fundImport, hold, legacyInvoice } from './importFunds'
import { tariff } from './tariff'
import { merchantFlow } from './merchantOffice'
import type { Agreement } from './agreements'
import type { Contract } from './commerce'
import { availableOre, payMine, takeOre, settleStored } from './warehouse'
import { financePurchase, settlePurchaseLoan, merchantLoan } from './credit'
import { factoryFor, mineProduct } from './factories'
import { credit, lineDemand, lineKey } from './lines'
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
  const completed = a ? orderNumber(a, 'ordered') - orderNumber(a, 'inTransit') : 0
  const filled = a && completed > 0 ? orderNumber(a, 'delivered') / completed : 0
  const seller =
    x?.badDebt ||
    x?.merchantDue ||
    x?.delinquent ||
    (branchFacts.losses(x) ?? 0) >= 9 ||
    (completed > 0 && filled < 0.8)
      ? -1
      : filled >= 0.95 && (branchFacts.earningsTrend(x) ?? 0) > 0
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
          (orderNumber(a, 'delivered') ?? 0) > 0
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
    merchantFlow(from).advances += amount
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
  if (a.segregated && to) to.merchants = (to.merchants ?? 0) + a.deposit
  else if (from && to) transfer(from, to, a.item, -a.deposit)
  a.segregated = undefined
  a.deposit = undefined
}

export function reserveLot(w: World, a: Agreement, room: number) {
  const from = w.bases[a.from],
    to = w.bases[a.to]
  const x = producer(from, a.item)
  if (
    !x ||
    jobFields.state(x) === '閉鎖' ||
    x.newHire ||
    orderState(a) !== activeOrder ||
    a.reprice ||
    orderNumber(a, 'next') >= orderNumber(a, 'expires') ||
    from.blockade ||
    to.blockade ||
    !lineDemand(to, a.item)
  ) {
    cancelDeposit(w, a)
    return 0
  }
  if (a.deposit) return 0
  const terms = paymentTerms(w, from, to, a.item, a)
  const amount = (terms.deposit / 100) * orderNumber(a, 'quantity') * orderNumber(a, 'unitPrice')
  if (!(amount > 0 && amount <= room)) return undefined
  const voyage = w.lines?.[lineKey(from, to, a.item)]?.cycle ?? orderNumber(a, 'interval')
  if (!fundImport(w, to, amount, orderNumber(a, 'next') + voyage)) return undefined
  if (workshop(from, a.item)?.lots.some((l) => l.owner)) {
    a.segregated = true
    to.merchants = (to.merchants ?? 0) - amount
  } else transfer(from, to, a.item, amount)
  a.payment = terms
  a.deposit = amount
  return amount
}

// Buy only the mine's own uncommitted stock. A deposit already paid to
// the producer counts towards the price. Excess buyer funds stay in escrow.
function buyOre(
  w: World,
  from: Base,
  to: Base,
  c: Contract,
  x: Business | undefined,
  paid: number,
  a?: Agreement,
  plan?: Float64Array,
) {
  const i = c.item
  const lot = from.oreLots?.[i]
  const stocked =
    plan?.[29] ??
    (lot?.seller === from.ownerId ? Math.min(c.quantity, lot.quantity) : 0)
  const quantity =
    plan?.[30] ??
    (x ? Math.min(c.quantity - stocked, availableOre(from, i)) : 0)
  const value = plan?.[28] ?? quantity * from.plant!.price[i]
  const prior = a?.deposit ?? 0
  const cash =
    plan?.[32] ??
    Math.min(Math.max(0, from.merchants ?? 0), Math.max(0, value - paid))
  const borrowed = plan?.[31] ?? Math.max(0, value - paid - cash)
  const f = w.factions[from.ownerId]
  if (!financePurchase(f, from, borrowed)) return false
  if (prior > value) transfer(from, to, i, value - prior)
  const applied = plan?.[33] ?? Math.min(prior, value)
  if (applied && x)
    x.customerFunds = Math.max(0, (x.customerFunds ?? 0) - applied) || undefined
  if (a) a.deposit = undefined
  to.merchants = (to.merchants ?? 0) - paid + applied
  merchantFlow(from).advances += paid
  from.merchants = (from.merchants ?? 0) - cash
  if (quantity > 0 && x) payMine(from, x, i, quantity, value, applied)
  const stored = stocked > 0 ? takeOre(from, i, stocked) : undefined
  // The part already bought is paid for. Use the buyer's cash to retire
  // its warehouse debt first and keep the original date on the remainder.
  const advance = Math.min(stored?.value ?? 0, Math.max(0, paid - value))
  if (stored && advance > 0) {
    from.merchants += advance
    settleStored(w, from, stored, advance, advance)
  }
  c.purchase = {
    stored,
    value: value + (stored?.value ?? 0),
    quantity: quantity + stocked,
    borrowed,
    day: w.day,
    rate: f.bank?.rate ?? 0,
  }
  c.prepaid = paid || undefined
  return true
}

// Merchant cargo is never delivered into the producer's sales ledger.
// Undo the buyer's advance before billing accepted units at contract price.
export function releasePurchase(from: Base, to: Base, c: Contract) {
  if (!c.purchase || !c.prepaid) return
  merchantFlow(from).advances -= c.prepaid
  to.merchants = (to.merchants ?? 0) + c.prepaid
  from.merchants = (from.merchants ?? 0) - Math.min(c.purchase.value, c.prepaid)
  c.prepaid = undefined
}
export function closePurchase(w: World, from: Base, c: Contract, receipt = 0) {
  const p = c.purchase
  if (!p) return
  const lot = p.stored
  if (lot?.borrowed || p.borrowed)
    settlePurchaseLoan(
      w,
      from,
      lot?.seller ?? c.seller ?? from.ownerId,
      lot ? [...(lot.batches ?? [lot]), p] : [p],
      receipt,
    )
  c.purchase = undefined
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
  backhaul = false,
) {
  const x = producer(from, c.item)
  if (c.resale) return true
  if (!x || x.newHire || jobFields.state(x) === '閉鎖')
    return !from.oreLots?.[c.item] || buyOre(w, from, to, c, undefined, 0, a)
  const mine = !!from.enterpriseStock && mineProduct(c.item)
  if (backhaul || !lineDemand(to, c.item))
    return !mine || buyOre(w, from, to, c, x, 0, a)
  const terms = paymentTerms(w, from, to, c.item, a)
  const paid =
    ((terms.deposit + terms.loading) / 100) * c.quantity * c.unitPrice
  const change = paid - (a?.deposit ?? 0)
  if (change > room - (from.ownerId === to.ownerId ? c.cost : 0)) return false
  if (mine) {
    if (!buyOre(w, from, to, c, x, paid, a)) return false
    c.payment = terms
    return true
  }
  // Do not lend the buyer's advance to a different operator. Move an
  // existing deposit out of its original ledger before changing form.
  if (a?.segregated || workshop(from, c.item)?.lots.some((l) => l.owner)) {
    if (a?.deposit) cancelDeposit(w, a)
    to.merchants = (to.merchants ?? 0) - paid
    c.segregated = true
  } else transfer(from, to, c.item, change)
  if (a) a.deposit = undefined
  c.payment = terms
  c.prepaid = paid
  return true
}

// Commit the whole landed bill, net of a deposit already paid. Only the
// unadvanced part remains in escrow until inspection.
export function fundShipment(
  w: World,
  from: Base,
  to: Base,
  c: Contract,
  a?: Agreement,
  backhaul = false,
  arrival = w.day,
) {
  if (
    !mineProduct(c.item) &&
    c.quantity > exportLimit(from, c.item, c.unitPrice)
  )
    return false
  if (engine?.world)
    return reserveShipment(engine.world, w, from, to, c, a, backhaul, arrival)
  const bill =
    c.quantity * c.unitPrice * (1 + tariff(w, from.ownerId, to.ownerId, c.item))
  const prior = a?.deposit ?? 0
  if (
    !fundImport(w, to, Math.max(0, bill - prior), arrival, () =>
      loadPayment(w, from, to, c, a, Infinity, backhaul),
    )
  )
    return false
  if (a?.deposit) cancelDeposit(w, a)
  hold(to, c, bill - (c.prepaid ?? 0))
  return true
}

// Undo the advance once. bookSale handles both sides of the spread.
export function clearPayment(from: Base, to: Base, c: Contract) {
  if (!c.prepaid) return
  if (c.segregated) to.merchants = (to.merchants ?? 0) + c.prepaid
  else transfer(from, to, c.item, -c.prepaid)
  c.segregated = undefined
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

function reserveShipment(
  live: ReturnType<typeof liveWorld>,
  w: World,
  from: Base,
  to: Base,
  c: Contract,
  a: Agreement | undefined,
  backhaul: boolean,
  arrival: number,
) {
  const f = w.factions[to.ownerId],
    old = f.bank && merchantLoan(f.bank, to.id)
  const inputs = purchaseInput(
    f,
    to,
    old,
    0,
    0,
    arrival,
    w.day,
    legacyInvoice(w, to),
    w.external?.debts[to.id],
  )
  const k = inputs.length,
    item = c.item,
    x = producer(from, item)
  const active = x && !x.newHire && jobFields.state(x) !== '閉鎖'
  const ore = !!from.enterpriseStock && mineProduct(item)
  const stock = from.oreLots?.[item]
  const prior = a?.payment && !a.reprice ? a.payment : undefined
  let mode = 0
  if (!c.resale) {
    if (!active) mode = stock ? 4 : 0
    else if (backhaul || !lineDemand(to, item)) mode = ore ? 4 : 0
    else if (ore) mode = 3
    else
      mode =
        a?.segregated || workshop(from, item)?.lots.some((l) => l.owner) ? 2 : 1
  }
  inputs.push(
    c.quantity,
    c.unitPrice,
    tariff(w, from.ownerId, to.ownerId, item),
    a?.deposit ?? 0,
    c.prepaid ?? 0,
    mode,
    +!!prior,
    prior?.seller ?? 0,
    prior?.buyer ?? 0,
    prior?.deposit ?? 0,
    prior?.loading ?? 0,
    prior?.acceptance ?? 0,
    orderNumber(a, 'ordered') ?? 0,
    orderNumber(a, 'inTransit') ?? 0,
    orderNumber(a, 'delivered') ?? 0,
    +!!(x?.badDebt || x?.merchantDue || x?.delinquent),
    branchFacts.losses(x) ?? 0,
    branchFacts.earningsTrend(x) ?? 0,
    +!!f.bank,
    f.budget?.reserves ?? 0,
    f.accounts?.gdp ?? 0,
    f.tradeProfit ?? 0,
    stock?.seller === from.ownerId ? stock.quantity : 0,
    mode >= 3 && active ? availableOre(from, item) : 0,
    from.plant?.price[item] ?? 0,
    from.merchants ?? 0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  )
  const result = live.ledger(225, inputs.length, (d) => d.set(inputs))
  if (!result[37]) return false
  // The seller may borrow at the same bank or redeem an older warehouse
  // loan. Preserve the buyer's plan before the next ledger reuses memory.
  const s = result.slice(k)
  const paid = s[26]
  const confirmed = commitPurchase(
    f,
    to,
    old,
    result,
    () => {
      if (!mode) return true
      if (mode >= 3) {
        if (!buyOre(w, from, to, c, active ? x : undefined, paid, a, s))
          return false
        if (mode === 4) return true
      } else {
        if (mode === 2) {
          if (a?.deposit) cancelDeposit(w, a)
          c.segregated = true
        } else transfer(from, to, item, s[27])
        if (a) a.deposit = undefined
      }
      c.payment = prior ?? {
        seller: s[7],
        buyer: s[8],
        deposit: s[9],
        loading: s[10],
        acceptance: s[11],
      }
      if (mode < 3) c.prepaid = paid
      return true
    },
    true,
  )
  if (!confirmed) return false
  if (a?.deposit) cancelDeposit(w, a)
  c.escrow = s[34]
  to.merchants = s[35]
  return true
}
