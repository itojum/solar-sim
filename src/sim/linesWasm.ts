import { engine } from '../wasm/engine'
import type { Agreement } from './agreements'
import { priority } from './companyContracts'
import { resources } from './core'
import { reviewSlots } from './freightSlots'
import { lineDemand, type SupplyLine } from './lines'
import { rations } from './materialId'
import { tariff } from './tariff'
import type { Base, World } from './types'

type Entry = { key: string; agreement: Agreement; from: Base; to: Base }
function trading(a: Agreement | SupplyLine, from?: Base, to?: Base) {
  return !!(
    from &&
    to &&
    from.ownerId === a.seller &&
    to.ownerId === a.buyer &&
    from.status !== 'abandoned' &&
    to.status !== 'abandoned'
  )
}

// Closing a contract refunds the original deposit. Apply those cash
// movements on the host in insertion order, after classifying all rows.
export function agreementReview(w: World, index: Entry[]) {
  const rows = [w.day]
  for (const { agreement: a, from, to } of index) {
    const live = a.state !== '終了' && trading(a, from, to)
    rows.push(
      +(a.state === '終了'),
      a.ended ?? a.expires,
      a.inTransit,
      +live,
      +(live && Number.isFinite(tariff(w, a.seller, a.buyer, a.item))),
      a.misses,
      a.expires,
      a.delivered,
      a.fulfilledAtRenewal ?? 0,
      live && a.expires <= w.day ? lineDemand(to, a.item) : 0,
      +(live && from.bodyId === to.bodyId && !from.ring && !to.ring),
      a.next,
      0,
      0,
    )
  }
  return engine!.world!.ledger(138, rows.length, (d) => d.set(rows))
}

export function portOrders(w: World, index: Entry[]) {
  const rows = [w.day]
  for (const { key, agreement: a, from, to } of index) {
    if (a.state === '終了') continue
    const i = a.item,
      p = to.plant
    rows.push(
      a.next,
      a.misses,
      +!!(from.blockade || to.blockade),
      +!!a.reprice,
      w.lines?.[key]?.next ?? -1,
      a.quantity,
      a.interval,
      +(!!p && i < 5),
      i < 5 ? to.balance[resources[i]] : 0,
      p?.used[i] ?? 0,
      p?.made[i] ?? 0,
      0,
      0,
    )
  }
  // reserveLot can reuse working memory while later commitments still
  // need their quantities, so detach the results from the shared ledger.
  if (rows.length > 1)
    return engine!.world!.ledger(139, rows.length, (d) => d.set(rows)).slice()
}

function primary(w: World, l: SupplyLine) {
  return +(!!w.companyPriority && !!priority(w, l))
}
export function lineReview(w: World, booked?: Set<SupplyLine>) {
  const rows = [w.day, 0, +!!booked]
  const keys: string[] = []
  const due: SupplyLine[] = []
  const lines = w.lines
  for (const key in lines) {
    const l = lines[key]
    const valid =
      trading(l, w.bases[l.from], w.bases[l.to]) &&
      Number.isFinite(tariff(w, l.seller, l.buyer, l.item))
    rows.push(
      keys.length,
      +valid,
      l.misses,
      l.next,
      booked ? (w.slots?.routes[key]?.next ?? -1) : -1,
      0,
      primary(w, l),
      l.profit,
      0,
    )
    keys.push(key)
  }
  if (keys.length && lines) {
    const plan = engine!.world!.ledger(140, rows.length, (d) => d.set(rows))
    for (let k = 3; k < plan.length; k += 9) {
      const key = keys[plan[k]],
        l = lines[key],
        status = plan[k + 8]
      if (status < 0) delete lines[key]
      else if (status > 0) {
        if (status === 2) {
          booked!.add(l)
          l.next = plan[k + 3]
        }
        due.push(l)
      }
    }
  }
  if (!booked) return due
  reviewSlots(w, lineDemand, booked)
  if (due.length < 2) return due
  // Slot refunds can remove priority from a surviving line. Even if the
  // last reservation was cancelled, still keep the revised departure day.
  const out = engine!.world!.ledger(140, 3 + 9 * due.length, (d) => {
    d.set([w.day, 1, +!!booked.size])
    for (let j = 0; j < due.length; j++) {
      const l = due[j],
        i = l.item
      d.set(
        [
          j,
          1,
          l.misses,
          l.next,
          +booked.has(l),
          +(i === 0 || i === 3 || i === 4 || i === rations),
          primary(w, l),
          l.profit,
          0,
        ],
        3 + 9 * j,
      )
    }
  })
  return due.map((_, i) => due[out[3 + i * 9]])
}
