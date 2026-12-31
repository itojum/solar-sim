import { regionalBooks } from './regionalBooks'
import {
  activeOrder,
  bindOrder,
  endedOrder,
  orderNumber,
  orderRow,
  orderState,
  pendingOrder,
  releaseOrder,
  setOrderNumber,
  setOrderState,
} from './loanLedger'
import { GroundIndex } from './groundIndex'
import { engine } from '../wasm/engine'
import { agreementReview, portOrders } from './linesWasm'
import { baseIndex } from './baseIndex'
import { clearRow, numericRow } from './numericRows'
import type { Base, Ship, World } from './types'
import { tariff } from './tariff'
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
type Entry = {
  key: string
  agreement: Agreement
  from: Base
  to: Base
  groundId?: number
}
const groundBooks = new WeakMap<Entry[], GroundIndex>()
type OrderRow = ReturnType<typeof bindOrder>
type Routes = {
  bases: ReturnType<typeof baseIndex>
  rows: Entry[]
  retired: Map<number, Entry[]>
  active?: { ids: Uint32Array; columns: OrderRow['columns'] }
}
const indexes = new WeakMap<Ledger, Routes>()

// Keep route order independent of physical slots. A transition from plain
// terms to columns must not discard the auction's item and port indexes.
function entries(w: World, ledger: Ledger) {
  const bases = baseIndex(w)
  let index = indexes.get(ledger)
  if (!index || index.bases !== bases) {
    const rows: Entry[] = []
    for (const key in ledger) {
      const agreement = ledger[key]
      const from = w.bases[agreement.from], to = w.bases[agreement.to]
      rows.push({ key, agreement, from, to })
    }
    index = { bases, rows, retired: new Map() }
    indexes.set(ledger, index)
  }
  if (!index.active && regionalBooks && !engine?.world && index.rows.length) {
    const ids = new Uint32Array(Math.max(64, index.rows.length))
    const first = bindOrder(ledger, index.rows[0].agreement)
    ids[0] = first.id
    for (let i = 1; i < index.rows.length; i++)
      ids[i] = bindOrder(ledger, index.rows[i].agreement).id
    index.active = { ids, columns: first.columns }
  }
  return index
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
  return record && orderState(record) !== endedOrder ? record : undefined
}

// A posted price is fixed for each term. Repricing requires a fresh,
// mutually acceptable quote. Unprofitable loads remain in their warehouse.
export function agreedPrice(
  a: Agreement | undefined,
  floor: number,
  bid: number,
) {
  return quotedPrice(a && !a.reprice ? orderNumber(a, 'unitPrice') : undefined, floor, bid)
}

export function quotedPrice(price: number | undefined, floor: number, bid: number) {
  if (!(floor < bid)) return 0
  if (price === undefined) return (floor + bid) / 2
  return price > floor && price <= bid ? price : 0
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
  if (old && (shipment === 'spot' || orderState(old) === endedOrder)) return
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
    inTransit: 0,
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
  const row = !old && regionalBooks && !engine?.world ? bindOrder(books, a) : orderRow(a)
  if (!old) {
    const index = indexes.get(books)
    if (index) {
      const active = index.active
      if (!row) index.active = undefined
      else if (active) {
        const i = index.rows.length
        if (i === active.ids.length) {
          const ids = new Uint32Array(i * 2)
          ids.set(active.ids)
          active.ids = ids
        }
        active.ids[i] = row.id
      }
      index.rows.push({ key, agreement: a, from, to })
    }
  }
  if (payment || a.reprice) a.payment = payment
  confirmOrder(w, a, quantity, price, demand, interval, row)
  bindSellers(a, manifest, !!ship || delayed)
  if (ship) {
    if (row) row.columns.inTransit[row.id] += quantity
    else a.inTransit += quantity
    ship.agreement = { key, start: a.start, quantity }
    const line = w.lines?.[key]
    if (line) {
      line.interval = row ? row.columns.interval[row.id] : a.interval
      line.next = row ? row.columns.next[row.id] : a.next
    }
    a.reason = '輸送中'
  } else delivered(a, quantity, row)
  return a
}

function confirmOrder(
  w: World,
  a: Agreement,
  quantity: number,
  price: number,
  demand: number,
  interval: number,
  row: ReturnType<typeof orderRow>,
) {
  if (a.reprice) {
    const lot = Math.min(quantity, (demand * interval) / 30)
    if (row) {
      const { columns: c, id } = row
      c.unitPrice[id] = price
      c.renewals[id]++
      c.expires[id] = w.day + term
      c.quantity[id] = lot
    } else {
      a.unitPrice = price
      a.renewals++
      a.expires = w.day + term
      a.quantity = lot
    }
    // Raw JSON can enter here before layOutWorld restores the empty
    // slots. Append the flag again after the counter and first manifest.
    if ('ended' in a) a.reprice = undefined
    else delete a.reprice
    a.fulfilledAtRenewal = row ? row.columns.delivered[row.id] : a.delivered
  }
  // A cargo larger than the agreed lot also covers the following ones.
  if (row) {
    const { columns: c, id } = row
    c.ordered[id] += quantity
    c.next[id] = w.day + Math.max(c.interval[id], interval)
    c.misses[id] = 0
    c.state[id] = activeOrder
  } else {
    a.ordered += quantity
    a.next = w.day + Math.max(a.interval, interval)
    a.misses = 0
    a.state = '有効'
  }
}

function delivered(a: Agreement, quantity: number, row: ReturnType<typeof orderRow>) {
  if (row) row.columns.delivered[row.id] += quantity
  else a.delivered += quantity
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
) {
  bindSellers(a, manifest, delayed)
  const demand = a.reprice ? lineDemand(w.bases[a.to], a.item) : 0
  const row = orderRow(a)
  confirmOrder(w, a, quantity, price, demand, 30, row)
  delivered(a, quantity, row)
}

export function acceptOrder(
  w: World,
  ship: Pick<Ship, 'agreement'>,
  received: number,
  manifest?: Manifest,
) {
  const tag = ship.agreement
  if (!tag) return
  delete ship.agreement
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
  const row = orderRow(a)
  const amount = Math.max(0, Math.min(tag.quantity, received))
  if (row) {
    const { columns: c, id } = row
    c.inTransit[id] = Math.max(0, c.inTransit[id] - tag.quantity)
    c.delivered[id] += amount
  } else {
    a.inTransit = Math.max(0, a.inTransit - tag.quantity)
    a.delivered += amount
  }
  if (orderState(a, row) === endedOrder) return
  a.reason = received > 0 ? '荷受け済み' : '未納・輸送失敗'
  if (!(received > 0)) setOrderState(a, pendingOrder, row)
}

function end(w: World, key: string, a: Agreement, reason: string) {
  cancelDeposit(w, a)
  setOrderState(a, endedOrder)
  a.reason = reason
  a.ended = w.day
  if (w.lines) delete w.lines[key]
}

// Ended contracts remain addressable by key for deliveries and saves, but
// do not participate in subsequent port orders or route reviews. Group by
// retention deadline so only expired groups need their cargo checked.
function retain(routes: Routes, entry: Entry, deadline: number) {
  const batch = routes.retired.get(deadline)
  if (batch) batch.push(entry)
  else routes.retired.set(deadline, [entry])
}

function prune(routes: Routes, ledger: Ledger, day: number) {
  for (const [deadline, batch] of routes.retired) {
    if (deadline > day) continue
    let count = 0
    for (const entry of batch) {
      if (orderNumber(entry.agreement, 'inTransit')) batch[count++] = entry
      else {
        releaseOrder(entry.agreement)
        delete ledger[entry.key]
      }
    }
    if (count) batch.length = count
    else routes.retired.delete(deadline)
  }
}

export function dueAgreements(w: World): Agreement[]
export function dueAgreements(w: World, items: number): Agreement[] | GroundIndex
export function dueAgreements(w: World, items = 0) {
  const local: Agreement[] = []
  if (!w.agreements) return local
  const routes = entries(w, w.agreements)
  const { rows: index, active } = routes
  const ids = active?.ids, table = active?.columns
  if (routes.retired.size) prune(routes, w.agreements, w.day)
  let book = groundBooks.get(index)
  if (items && !engine?.world && !book) {
    book = new GroundIndex(items)
    groundBooks.set(index, book)
  }
  const ground = items && !engine?.world ? book : undefined
  ground?.begin()
  // Keep the surviving routes in insertion order. A later agreement for a
  // retired route will be appended, just as it is in the serialized ledger.
  const review =
    engine?.world && index.length ? agreementReview(w, index) : undefined
  let offset = 13
  let kept = 0
  for (let i = 0; i < index.length; i++) {
    const entry = index[i]
    const { key, agreement: a, from, to } = entry
    if (review) {
      const status = review[offset],
        due = review[offset + 1]
      offset += 14
      if (status === 1) {
        book?.retire(entry)
        releaseOrder(a)
        delete w.agreements[key]
        continue
      }
      if (ids && kept !== i) ids[kept] = ids[i]
      index[kept++] = entry
      if (status === 2) end(w, key, a, '所有国変更・通商停止')
      else if (status === 3) end(w, key, a, '連続見送りで打ち切り')
      else if (status === 5) end(w, key, a, '満期・需要または納入実績不足')
      else if (status === 4 || status === 6) {
        a.state = '保留'
        if (status === 6) a.reprice = true
        a.reason = status === 4 ? '初回の荷受け待ち' : '満期・価格再交渉'
      }
      if (due) local.push(a)
      continue
    }
    const row = ids ? undefined : orderRow(a)
    const columns = table ?? row?.columns
    const id = ids ? ids[i] : row?.id ?? -1
    const inTransit = columns ? columns.inTransit[id] : a.inTransit
    const expires = columns ? columns.expires[id] : a.expires
    if (columns ? columns.state[id] === endedOrder : a.state === '終了') {
      book?.retire(entry)
      const deadline = (a.ended ?? expires) + 90
      if (!inTransit && w.day >= deadline) {
        releaseOrder(a)
        delete w.agreements[key]
        continue
      }
      if (ids) {
        retain(routes, entry, deadline)
        continue
      }
      index[kept++] = entry
      continue
    }
    if (ids && kept !== i) ids[kept] = id
    index[kept++] = entry
    if (
      !from ||
      !to ||
      from.ownerId !== a.seller ||
      to.ownerId !== a.buyer ||
      from.status === 'abandoned' ||
      to.status === 'abandoned' ||
      !Number.isFinite(tariff(w, a.seller, a.buyer, a.item))
    ) {
      end(w, key, a, '所有国変更・通商停止')
      continue
    }
    const misses = columns ? columns.misses[id] : a.misses
    if (misses >= 6) {
      end(w, key, a, '連続見送りで打ち切り')
      continue
    }
    if (w.day >= expires) {
      const delivered = columns ? columns.delivered[id] : a.delivered
      if (inTransit > 0 && delivered <= (a.fulfilledAtRenewal ?? 0)) {
        if (columns) columns.state[id] = pendingOrder
        else a.state = '保留'
        a.reason = '初回の荷受け待ち'
      } else if (
        !lineDemand(to, a.item) ||
        misses >= 3 ||
        delivered <= (a.fulfilledAtRenewal ?? 0)
      ) {
        end(w, key, a, '満期・需要または納入実績不足')
        continue
      } else {
        a.reprice = true
        if (columns) columns.state[id] = pendingOrder
        else a.state = '保留'
        a.reason = '満期・価格再交渉'
      }
    }
    const next = columns ? columns.next[id] : a.next
    if (from.bodyId === to.bodyId && !from.ring && !to.ring && next <= w.day) {
      if (ground) ground.mark(entry, kept)
      else local.push(a)
    }
  }
  index.length = kept
  return ground ?? local
}

// Reserve buyer credit for one future lot without booking output or a sale.
export function ordersByPort(w: World, locked = new Map<string, number>()) {
  for (const b of baseIndex(w).all) {
    const row = b.supplyOrders
    if (row) clearRow(row)
  }
  if (!w.agreements) return
  const { rows: index, active } = entries(w, w.agreements)
  const ids = active?.ids, table = active?.columns
  const plan = engine?.world ? portOrders(w, index) : undefined
  let offset = 1
  for (let i = 0; i < index.length; i++) {
    const { key, agreement: a, from, to } = index[i]
    const row = ids ? undefined : orderRow(a)
    const columns = table ?? row?.columns
    const id = ids ? ids[i] : row?.id ?? -1
    if (columns ? columns.state[id] === endedOrder : a.state === '終了') continue
    const line = w.lines?.[key]
    let demand: number | undefined
    const k = offset
    offset += 13
    if (plan) {
      const status = plan[k + 11]
      if (status !== 0) {
        setOrderNumber(a, 'next', plan[k])
        setOrderNumber(a, 'misses', plan[k + 1])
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
    } else if ((columns ? columns.next[id] : a.next) <= w.day) {
      const misses = columns ? ++columns.misses[id] : ++a.misses
      if (columns) columns.state[id] = pendingOrder
      else a.state = '保留'
      if (from.blockade || to.blockade) a.reason = '封鎖中'
      else {
        demand = lineDemand(to, a.item)
        a.reason = demand ? '在庫・価格・輸送条件を再確認' : '発注需要なし'
      }
      const next = line?.next ?? w.day + 30
      if (columns) columns.next[id] = next
      else a.next = next
      if (misses >= 6) {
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
    if (plan) {
      const quantity = plan[k + 12]
      if (quantity >= 0)
        (from.supplyOrders ??= numericRow(40))[a.item] += quantity
      continue
    }
    const misses = columns ? columns.misses[id] : a.misses
    if (misses > 1 || from.blockade || to.blockade || a.reprice) continue
    demand ??= lineDemand(to, a.item)
    if (!demand) continue
    const orders = (from.supplyOrders ??= numericRow(40))
    const units = columns
      ? (columns.quantity[id] * 30) / columns.interval[id]
      : (a.quantity * 30) / a.interval
    orders[a.item] += Math.min(demand, units)
  }
}
