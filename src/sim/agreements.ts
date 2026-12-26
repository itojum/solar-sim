import type { Base, Ship, World } from './types'
import { tariff } from './tariff'
import { lineDemand, lineKey } from './lines'

export type Agreement = {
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

const term = 360
export function agreement(w: World, from: Base, to: Base, item: number) {
  const record = w.agreements?.[lineKey(from, to, item)]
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

export function placeOrder(
  w: World,
  from: Base,
  to: Base,
  item: number,
  quantity: number,
  price: number,
  ship?: Pick<Ship, 'agreement'>,
) {
  const key = lineKey(from, to, item)
  const demand = lineDemand(to, item)
  const old = w.agreements?.[key]
  if (!demand || !(price > 0 && quantity > 0) || old?.state === '終了') return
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
  })
  if (a.reprice) {
    a.unitPrice = price
    a.renewals++
    a.expires = w.day + term
    a.fulfilledAtRenewal = a.delivered
    a.quantity = Math.min(quantity, (demand * interval) / 30)
    delete a.reprice
  }
  a.ordered += quantity
  // A cargo larger than the agreed lot also covers the following ones.
  a.next = w.day + Math.max(a.interval, interval)
  a.state = '有効'
  a.misses = 0
  if (ship) {
    a.inTransit += quantity
    ship.agreement = { key, start: a.start, quantity }
    const line = w.lines?.[key]
    if (line) {
      line.interval = a.interval
      line.next = a.next
    }
    a.reason = '輸送中'
  } else {
    a.delivered += quantity
    a.reason = '域内納入済み'
  }
}
export function acceptOrder(
  w: World,
  ship: Pick<Ship, 'agreement'>,
  received: number,
) {
  const tag = ship.agreement
  if (!tag) return
  delete ship.agreement
  const a = w.agreements?.[tag.key]
  if (!a || a.start !== tag.start) return
  a.inTransit = Math.max(0, a.inTransit - tag.quantity)
  a.delivered += Math.max(0, Math.min(tag.quantity, received))
  if (a.state === '終了') return
  a.reason = received > 0 ? '荷受け済み' : '未納・輸送失敗'
  if (!(received > 0)) a.state = '保留'
}

function end(w: World, key: string, a: Agreement, reason: string) {
  a.state = '終了'
  a.reason = reason
  a.ended = w.day
  if (w.lines) delete w.lines[key]
}

export function dueAgreements(w: World) {
  const local: Agreement[] = []
  for (const key in w.agreements) {
    const a = w.agreements[key]
    const from = w.bases[a.from],
      to = w.bases[a.to]
    if (a.state === '終了') {
      if (!a.inTransit && w.day - (a.ended ?? a.expires) >= 90)
        delete w.agreements[key]
      continue
    }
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
    if (from.bodyId === to.bodyId && !from.ring && !to.ring && a.next <= w.day)
      local.push(a)
  }
  return local
}

// Record future factory orders, never credits, output or virtual inventory.
export function ordersByPort(w: World) {
  for (const id in w.bases) w.bases[id].supplyOrders?.fill(0)
  for (const key in w.agreements) {
    const a = w.agreements[key]
    if (a.state === '終了') continue
    const from = w.bases[a.from],
      to = w.bases[a.to]
    if (a.next <= w.day) {
      a.misses++
      a.state = '保留'
      a.reason =
        from.blockade || to.blockade
          ? '封鎖中'
          : !lineDemand(to, a.item)
            ? '発注需要なし'
            : '在庫・価格・輸送条件を再確認'
      a.next = w.lines?.[key]?.next ?? w.day + 30
      if (a.misses >= 6) {
        end(w, key, a, '連続見送りで打ち切り')
        continue
      }
    }
    if (a.misses > 1 || from.blockade || to.blockade || a.reprice) continue
    const demand = lineDemand(to, a.item)
    if (!demand) continue
    const orders = (from.supplyOrders ??= Array(40).fill(0))
    orders[a.item] += Math.min(demand, (a.quantity * 30) / a.interval)
  }
}
