import { engine } from '../wasm/engine'
import type { Review } from './monthlyAgreements'
import { agreementReview, portOrders } from './linesWasm'
import { baseIndex } from './baseIndex'
import { products } from './products'
import { clearRow, numericRow } from './numericRows'
import type { Base, Ship, World } from './types'
import { tariffAllowed } from './tariff'
import { cancelDeposit, reserveLot, type PaymentTerms } from './prepayments'
import { credit, lineDemand, lineKey } from './lines'

type Manifest = import('./ownerStock').Manifest
export type Agreement = {
  segregated?: boolean
  suppliers?: Record<
    string,
    { ordered: number; delivered: number; pending: number }
  >
  from: string
  to: string
  item: number
  seller: string
  buyer: string
  start: number
  expires: number
  next: number
  interval: number
  quantity: number
  unitPrice: number
  payment?: PaymentTerms
  deposit?: number
  ordered: number
  delivered: number
  inTransit: number
  renewals: number
  misses: number
  state: '有効' | '保留' | '終了'
  reason: string
  ended?: number
  reprice?: boolean
  fulfilledAtRenewal?: number
}

// The serialized ledger supports lookups by route. Iterate live references in
// the same insertion order without re-enumerating its keys twice per auction.
// A loaded world has a new ledger and rebuilds this index on first use.
type Ledger = NonNullable<World['agreements']>
type Call = {
  agreement: Agreement
  source: number
  target: number
  quoteAt: number
  turn: number
}
export type Entry = {
  key: string
  agreement: Agreement
  from: Base
  to: Base
  call?: Call
  monthly: number
}
type Routes = {
  bases: ReturnType<typeof baseIndex>
  rows: Entry[]
  queue?: LocalQueue
}
export type LocalQueue = {
  turn: number
  slots: Map<Base, number>
  items: Call[][]
}

// A local contract keeps its signing date and endpoints on renewal. Insert
// it once on its first call-off. Subsequent reviews only mark this turn.
// A reload or a new base directory replaces the entire ledger index.
function schedule(queue: LocalQueue, entry: Entry, quoteAt = 0) {
  if (entry.call) {
    entry.call.turn = queue.turn
    entry.call.quoteAt = quoteAt
    return
  }
  const { agreement: a, from, to } = entry
  const calls = queue.items[a.item]
  const call = {
    agreement: a,
    source: queue.slots.get(from)!,
    target: queue.slots.get(to)!,
    quoteAt,
    turn: queue.turn,
  }
  entry.call = call
  let j = calls.length
  // Contracts usually arrive in date order. Keep equal keys stable.
  while (j) {
    const b = calls[j - 1].agreement
    if (b.start < a.start || (b.start === a.start &&
      (b.from < a.from || (b.from === a.from && b.to <= a.to)))) break
    calls[j] = calls[j - 1]
    j--
  }
  calls[j] = call
}
const indexes = new WeakMap<Ledger, Routes>()
function entries(w: World, ledger: Ledger) {
  const bases = baseIndex(w)
  const index = indexes.get(ledger)
  if (index?.bases === bases) return index
  // Only resolve addresses here. Ownership, blockades and every payment
  // condition are still read from the live ports on each pass.
  const rows: Entry[] = []
  for (const key in ledger) {
    const agreement = ledger[key]
    const from = w.bases[agreement.from],
      to = w.bases[agreement.to]
    rows.push({ key, agreement, from, to, call: undefined, monthly: 0 })
  }
  const routes: Routes = { bases, rows }
  indexes.set(ledger, routes)
  return routes
}

export function agreementRows(w: World) {
  return w.agreements ? entries(w, w.agreements).rows : undefined
}

export function lockDeposits(
  w: World,
  lock: (buyer: string, amount: number) => void,
) {
  if (!w.agreements) return
  for (const { agreement: a } of entries(w, w.agreements).rows)
    if (a.deposit) lock(a.buyer, a.deposit)
}

const term = 360
export function agreement(w: World, from: Base, to: Base, item: number) {
  return agreementForKey(w, lineKey(from, to, item))
}

export function agreementForKey(w: World, key: string) {
  const record = w.agreements?.[key]
  return record && record.state !== '終了' ? record : undefined
}

// A posted price is fixed for each term. Repricing requires a fresh,
// mutually acceptable quote. Unprofitable loads remain in their warehouse.
export function agreedPrice(
  a: Agreement | undefined,
  floor: number,
  bid: number,
) {
  if (!(floor < bid)) return 0
  if (!a || a.reprice) return (floor + bid) / 2
  return a.unitPrice > floor && a.unitPrice <= bid ? a.unitPrice : 0
}

// The route sets common freight terms. Each call-off is a separate
// obligation for the sellers actually supplying that load.
function bindSellers(
  a: Agreement,
  manifest: Manifest | undefined,
  delayed: boolean,
) {
  if (!manifest) return
  const suppliers = (a.suppliers ??= {})
  for (const line of manifest) {
    const seller = (suppliers[line.owner] ??= {
      ordered: 0,
      delivered: 0,
      pending: 0,
    })
    seller.ordered += line.units
    if (delayed) seller.pending += line.units
    else seller.delivered += line.units
  }
}
export function placeOrder(
  w: World,
  from: Base,
  to: Base,
  item: number,
  quantity: number,
  price: number,
  shipment?: Pick<Ship, 'agreement'> | 'spot',
  payment?: PaymentTerms,
  manifest?: Manifest,
  delayed = false,
) {
  const key = lineKey(from, to, item)
  const old = w.agreements?.[key]
  // An extra spot purchase cannot fulfil or reopen an existing contract.
  if (old && (shipment === 'spot' || old.state === '終了')) return
  const ship = shipment === 'spot' ? undefined : shipment
  const demand = lineDemand(to, item)
  if (!demand || !(price > 0 && quantity > 0)) return
  const interval = ship ? (w.lines?.[key]?.interval ?? 30) : 30
  const books = (w.agreements ??= {})
  const a = (books[key] ??= {
    from: from.id,
    to: to.id,
    item,
    seller: from.ownerId,
    buyer: to.ownerId,
    start: w.day,
    expires: w.day + term,
    next: w.day + interval,
    interval,
    quantity: Math.min(quantity, (demand * interval) / 30),
    unitPrice: price,
    ordered: 0,
    delivered: 0,
    inTransit: NaN,
    renewals: 0,
    misses: 0,
    state: '有効',
    reason: '初回受注',
    // Keep contract records uniform across spot, prepaid and shared lots.
    payment: undefined,
    segregated: undefined,
    deposit: undefined,
    ended: undefined,
    fulfilledAtRenewal: undefined,
    suppliers: undefined,
    reprice: undefined,
  })
  if (!old) {
    a.inTransit = 0
    indexes.get(books)?.rows.push({ key, agreement: a, from, to, call: undefined, monthly: 0 })
  }
  if (payment || a.reprice) a.payment = payment
  confirmOrder(w, a, quantity, price, demand, interval)
  bindSellers(a, manifest, !!ship || delayed)
  if (ship) {
    a.inTransit += quantity
    ship.agreement = { key, start: a.start, quantity }
    const line = w.lines?.[key]
    if (line) {
      line.interval = a.interval
      line.next = a.next
    }
    a.reason = '輸送中'
  } else delivered(a, quantity)
  return a
}

function confirmOrder(
  w: World,
  a: Agreement,
  quantity: number,
  price: number,
  demand: number,
  interval: number,
) {
  if (a.reprice) {
    a.unitPrice = price
    a.renewals++
    a.expires = w.day + term
    // Raw JSON can enter here before layOutWorld restores the empty
    // slots. Append the flag again after the counter and first manifest.
    // An active contract has an empty ended slot only in the full layout.
    if ('ended' in a) a.reprice = undefined
    else delete a.reprice
    a.fulfilledAtRenewal = a.delivered
    a.quantity = Math.min(quantity, (demand * interval) / 30)
  }
  a.ordered += quantity
  // A cargo larger than the agreed lot also covers the following ones.
  a.next = w.day + Math.max(a.interval, interval)
  a.state = '有効'
  a.misses = 0
}

function delivered(a: Agreement, quantity: number) {
  a.delivered += quantity
  a.reason = '域内納入済み'
}

// A scheduled ground sale already has the validated contract in hand.
export function fillLocalOrder(
  w: World,
  a: Agreement,
  quantity: number,
  price: number,
  manifest?: Manifest,
  delayed = false,
  knownDemand?: number,
) {
  bindSellers(a, manifest, delayed)
  const demand = a.reprice ? knownDemand ?? lineDemand(w.bases[a.to], a.item) : 0
  confirmOrder(w, a, quantity, price, demand, 30)
  delivered(a, quantity)
}

export function acceptOrder(
  w: World,
  ship: Pick<Ship, 'agreement'>,
  received: number,
  manifest?: Manifest,
) {
  const tag = ship.agreement
  if (!tag) return
  ship.agreement = undefined
  const a = w.agreements?.[tag.key]
  if (!a || a.start !== tag.start) return
  if (manifest)
    for (const line of manifest) {
      const seller = a.suppliers?.[line.owner]
      if (!seller) continue
      seller.pending = Math.max(0, seller.pending - line.units)
      seller.delivered +=
        line.units * Math.max(0, Math.min(1, received / tag.quantity))
    }
  a.inTransit = Math.max(0, a.inTransit - tag.quantity)
  a.delivered += Math.max(0, Math.min(tag.quantity, received))
  if (a.state === '終了') return
  a.reason = received > 0 ? '荷受け済み' : '未納・輸送失敗'
  if (!(received > 0)) a.state = '保留'
}

function end(w: World, key: string, a: Agreement, reason: string) {
  cancelDeposit(w, a)
  a.state = '終了'
  a.reason = reason
  a.ended = w.day
  if (w.lines) delete w.lines[key]
}

// The public review and Wasm path retain ledger order. The TS clearing
// can consume the ordered per-item queue directly, without another pass
// over all due agreements or two ID lookups per contract.
export function auctionAgreements(w: World, monthly?: Review) {
  if (engine?.world || !w.agreements) return dueAgreements(w)
  const routes = entries(w, w.agreements)
  const queue = (routes.queue ??= {
    slots: new Map(routes.bases.all.map((b, index) => [b, index])),
    items: products.map(() => []),
    turn: 0,
  })
  queue.turn++
  dueAgreements(w, queue, monthly)
  return queue
}

export function dueAgreements(w: World, queue?: LocalQueue, monthly?: Review) {
  const local: Agreement[] = []
  if (!w.agreements) return local
  const index = entries(w, w.agreements).rows
  // Keep the surviving routes in insertion order. A later agreement for a
  // retired route will be appended, just as it is in the serialized ledger.
  const review =
    engine?.world && index.length ? agreementReview(w, index) : undefined
  const decisions = review ?? monthly?.data
  let offset = 13
  let kept = 0
  for (const entry of index) {
    const { key, agreement: a, from, to } = entry
    const at = monthly?.review(entry) ?? 0
    if (decisions && (review || at)) {
      const first = review ? offset : at + 11
      const status = decisions[first], due = decisions[first + 1]
      offset += 14
      if (status === 1) {
        delete w.agreements[key]
        continue
      }
      index[kept++] = entry
      if (status === 2) end(w, key, a, '所有国変更・通商停止')
      else if (status === 3) end(w, key, a, '連続見送りで打ち切り')
      else if (status === 5) end(w, key, a, '満期・需要または納入実績不足')
      else if (status === 4 || status === 6) {
        a.state = '保留'
        if (status === 6) a.reprice = true
        a.reason = status === 4 ? '初回の荷受け待ち' : '満期・価格再交渉'
      }
      if (due) {
        if (queue) schedule(queue, entry, at)
        else local.push(a)
      }
      continue
    }
    if (
      a.state === '終了' &&
      !a.inTransit &&
      w.day - (a.ended ?? a.expires) >= 90
    ) {
      delete w.agreements[key]
      continue
    }
    index[kept++] = entry
    if (a.state === '終了') continue
    if (
      !from ||
      !to ||
      from.ownerId !== a.seller ||
      to.ownerId !== a.buyer ||
      from.status === 'abandoned' ||
      to.status === 'abandoned' ||
      !tariffAllowed(w, a.seller, a.buyer, a.item)
    ) {
      end(w, key, a, '所有国変更・通商停止')
      continue
    }
    if (a.misses >= 6) {
      end(w, key, a, '連続見送りで打ち切り')
      continue
    }
    if (w.day >= a.expires) {
      if (a.inTransit > 0 && a.delivered <= (a.fulfilledAtRenewal ?? 0)) {
        a.state = '保留'
        a.reason = '初回の荷受け待ち'
      } else if (
        !lineDemand(to, a.item) ||
        a.misses >= 3 ||
        a.delivered <= (a.fulfilledAtRenewal ?? 0)
      ) {
        end(w, key, a, '満期・需要または納入実績不足')
        continue
      } else {
        a.reprice = true
        a.state = '保留'
        a.reason = '満期・価格再交渉'
      }
    }
    if (from.bodyId === to.bodyId && !from.ring && !to.ring && a.next <= w.day) {
      if (queue) schedule(queue, entry)
      else local.push(a)
    }
  }
  index.length = kept
  return local
}

// Reserve buyer credit for one future lot without booking output or a sale.
export function ordersByPort(w: World, locked = new Map<string, number>(), monthly?: Review) {
  for (const b of baseIndex(w).all) {
    const row = b.supplyOrders
    if (row) clearRow(row)
  }
  if (!w.agreements) return
  const index = entries(w, w.agreements).rows
  const plan = engine?.world ? portOrders(w, index) : undefined
  const outcomes = plan ?? monthly?.data
  let offset = 1
  for (const entry of index) {
    const { key, agreement: a, from, to } = entry
    if (a.state === '終了') continue
    const line = w.lines?.[key]
    let demand: number | undefined
    const k = offset
    offset += 13
    const quantityAt = plan ? k + 12 : monthly?.order(entry)
    if (outcomes && quantityAt) {
      const status = a.next <= w.day ? outcomes[quantityAt - 1] : 0
      if (status !== 0) {
        a.next = plan ? plan[k] : line?.next ?? w.day + 30
        a.misses = plan ? plan[k + 1] : a.misses + 1
        if (status === 4) {
          end(w, key, a, '連続見送りで打ち切り')
          continue
        }
        a.state = '保留'
        a.reason =
          status === 1
            ? '封鎖中'
            : status === 2
              ? '在庫・価格・輸送条件を再確認'
              : '発注需要なし'
      }
    } else if (a.next <= w.day) {
      a.misses++
      a.state = '保留'
      if (from.blockade || to.blockade) a.reason = '封鎖中'
      else {
        demand = lineDemand(to, a.item)
        a.reason = demand ? '在庫・価格・輸送条件を再確認' : '発注需要なし'
      }
      a.next = line?.next ?? w.day + 30
      if (a.misses >= 6) {
        end(w, key, a, '連続見送りで打ち切り')
        continue
      }
    }
    if (line) {
      const used = locked.get(a.buyer) ?? 0
      const added = reserveLot(w, a, credit(w, to) - used)
      if (added === undefined) continue
      if (added) locked.set(a.buyer, used + added)
    } else if (a.deposit) cancelDeposit(w, a)
    if (outcomes && quantityAt) {
      const quantity = outcomes[quantityAt]
      if (quantity >= 0)
        (from.supplyOrders ??= numericRow(40))[a.item] += quantity
      continue
    }
    if (a.misses > 1 || from.blockade || to.blockade || a.reprice) continue
    demand ??= lineDemand(to, a.item)
    if (!demand) continue
    const orders = (from.supplyOrders ??= numericRow(40))
    orders[a.item] += Math.min(demand, (a.quantity * 30) / a.interval)
  }
}
