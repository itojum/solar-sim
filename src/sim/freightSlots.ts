import * as jobFields from './workplaceColumns'
import { engine } from '../wasm/engine'
import { available, fundImport } from './importFunds'
import type { Base, Ship, World } from './types'
import type { TradeQuote } from './market'
import type { Contract } from './commerce'
import type { SupplyLine } from './lines'
import { productSize } from './freighter'

// Escrow follows an individual booking until loading, then its contract.
// Returning a hull never returns or duplicates this receivable.
export type Ticket = {
  fee: number
  from: string
  to: string
  buyer: string
  seller: string
  units: number
}
type Booking = Ticket & {
  group: string
  mass: number
  volume: number
  hull: string
  next: number
  until: number
  interval: number
  count: number
  fuel: number
}
export type SlotBook = {
  ports: Record<string, { reserved: number; fuel: number }>
  routes: Record<string, Booking>
  hulls: Record<string, string>
  partners: Record<string, string[]>
  shared: number
  orders: number
  loaded: number
  arrived: number
  failed: number
  cancelled: number
  paid: number
  returned: number
  penalties: number
  earned: number
  inTransit: number
}
function empty(): SlotBook {
  return {
    ports: {},
    routes: {},
    hulls: {},
    partners: {},
    shared: 0,
    orders: 0,
    loaded: 0,
    arrived: 0,
    failed: 0,
    cancelled: 0,
    paid: 0,
    returned: 0,
    penalties: 0,
    earned: 0,
    inTransit: 0,
  }
}
function pay(w: World, id: string, owner: string, n: number) {
  const port = w.bases[id]
  if (port && port.ownerId === owner && port.status !== 'abandoned')
    port.merchants = (port.merchants ?? 0) + n
  else {
    const budget = w.factions[owner]?.budget
    if (budget) budget.reserves += n
    else if (port) port.merchants = (port.merchants ?? 0) + n
  }
}
function remove(book: SlotBook, key: string) {
  const t = book.routes[key]
  const partners = book.partners[t.group]
  partners.splice(partners.indexOf(key), 1)
  if (!partners.length) delete book.partners[t.group]
  book.ports[t.from].fuel -= t.fuel
  for (const id of [t.from, t.to])
    if (!--book.ports[id].reserved) delete book.ports[id]
  delete book.hulls[t.hull]
  delete book.routes[key]
}
function groupKey(a: Base, b: Base, item: number) {
  return a.id + '|' + b.bodyId + '|' + b.ownerId + '|' + item
}
// Enforce port and fuel limits across all partners sharing a route.
// One ship physically loaded for the same line supplies the capacity
// quote; a second serviceable hull is held out of the booking pool.
export function offerSlots(
  w: World,
  key: string,
  l: SupplyLine,
  a: Base,
  b: Base,
  s: Ship,
  roomA: number,
  roomB: number,
) {
  const h = s.freighter
  if (
    b.kind !== 'colony' ||
    l.trips < 2 ||
    !h?.hullId ||
    !s.returnRoute ||
    h.home !== a.id ||
    !l.cycle ||
    !(l.profit > 0) ||
    !(l.quantity > 0) ||
    b.unmanned ||
    w.slots?.routes[key] ||
    w.slots?.hulls[h.hullId] ||
    roomA < 2 ||
    roomB < 2
  )
    return
  const size = productSize(l.item, l.quantity)
  if (
    !a.parked?.some(
      (x) =>
        x.hullId !== h.hullId &&
        x.maxMass >= size.mass &&
        x.maxVolume >= size.volume &&
        x.home === a.id &&
        x.ownerId === a.ownerId &&
        x.bodyId === a.bodyId &&
        (x.usage?.wear ?? 0) < 0.7 &&
        !w.slots?.hulls[x.hullId],
    )
  )
    return
  const interval = Math.max(
    l.interval,
    30 * Math.ceil(Math.max(l.cycle, s.returnRoute.arrive - w.day) / 30),
  )
  const term = interval <= 90 ? 180 : 360
  const count = Math.floor(term / interval)
  if (!count) return
  const fuel = s.cost?.fuel ?? 0
  if (!(fuel > 0)) return
  const origin = w.slots?.ports[a.id]
  const required = fuel + (origin?.fuel ?? 0)
  if (
    roomA - (origin?.reserved ?? 0) < 2 ||
    roomB - (w.slots?.ports[b.id]?.reserved ?? 0) < 2 ||
    a.stock.fuel < a.reserves.fuel * 0.9 + required ||
    size.mass > h.maxMass + 1e-9 ||
    size.volume > h.maxVolume + 1e-9
  )
    return
  // Import settlement may have swept the desk's cash already. Commit at
  // most one fifth of liquid funds, leaving payroll untouched.
  const fee = 0.05 * l.profit
  const price = fee * count
  const liquid = (b.merchants ?? 0) + available(b)
  if (
    !(price > 0 && Number.isFinite(price)) ||
    price > liquid * 0.2 ||
    !fundImport(w, b, price, w.day + term)
  )
    return
  const book = (w.slots ??= empty())
  for (const id of [a.id, b.id])
    (book.ports[id] ??= { reserved: 0, fuel: 0 }).reserved++
  book.ports[a.id].fuel = required
  b.merchants! -= price
  book.paid += price
  book.orders += count
  book.hulls[h.hullId] = key
  const group = groupKey(a, b, l.item)
  ;(book.partners[group] ??= []).push(key)
  book.routes[key] = {
    group,
    ...size,
    fee,
    hull: h.hullId,
    from: a.id,
    to: b.id,
    seller: a.ownerId,
    buyer: b.ownerId,
    units: l.quantity,
    interval,
    until: w.day + term,
    next: w.day + interval,
    count,
    fuel,
  }
}
export function reviewSlots(
  w: World,
  demand: (b: Base, item: number) => number,
  booked: Set<SupplyLine>,
) {
  const book = w.slots
  if (!book) return
  if (engine?.world) return settleSlots(w, book, demand, booked)
  for (const key in book.routes) {
    const t = book.routes[key],
      l = w.lines?.[key],
      a = w.bases[t.from],
      b = w.bases[t.to]
    const market =
      !!l &&
      !!a &&
      !!b &&
      !a.blockade &&
      !b.blockade &&
      a.ownerId === t.seller &&
      b.ownerId === t.buyer
    const drop =
      market &&
      (jobFields.state(b.businesses?.商社) === '閉鎖' || !(demand(b, l.item) > 0))
    const failed =
      market &&
      !drop &&
      (jobFields.state(a.businesses?.商社) === '閉鎖' ||
        (a.merchants ?? 0) < 0 ||
        w.day > t.next + 30)
    if (!failed && market && !drop && w.day <= t.until + 30) continue
    if (l) booked.delete(l)
    const refund = t.count * t.fee
    let penalty = 0
    if (failed) penalty = Math.min(Math.max(0, a.merchants ?? 0), 0.1 * refund)
    else if (drop) penalty = -0.1 * refund
    pay(w, t.from, t.seller, -penalty)
    pay(w, t.to, t.buyer, refund + penalty)
    book.returned += refund
    book.penalties += penalty
    book.cancelled += t.count
    remove(book, key)
  }
}
// Other lines and emergency supplies remain eligible for every actual
// departure. A compatible substitute can honour an absent ship's booking.
export function loadSlot(
  w: World,
  key: string,
  c: Contract | TradeQuote,
  a: Base,
  b: Base,
  item: number,
) {
  const book = w.slots
  if (
    !book ||
    book.orders === book.loaded + book.cancelled ||
    c.ticket ||
    ('item' in c && (c.resale || c.relay)) ||
    b.kind !== 'colony' ||
    !(c.quantity > 0)
  )
    return
  // Cooperating ports on the same body may buy a late, unused slot.
  // Transfer the premium back to its original owner before substituting.
  let t = book.routes[key]
  if (!t || w.day < t.next) {
    const peers = book.partners[groupKey(a, b, item)]
    const spare = peers?.find(
      (k) =>
        book.routes[k].next < w.day &&
        (b.merchants ?? 0) + available(b) >= 5 * book.routes[k].fee,
    )
    if (!spare) return
    key = spare
    t = book.routes[key]
  }
  if (c.buyer !== t.buyer || a.ownerId !== t.seller) return
  if (b.id !== t.to) {
    if (!fundImport(w, b, t.fee)) return
    pay(w, b.id, t.buyer, -t.fee)
    pay(w, t.to, t.buyer, t.fee)
    book.shared++
  }
  const units = Math.min(t.units, c.quantity)
  if (!(units > 0)) return
  const fee = t.fee * (units / t.units)
  pay(w, b.id, t.buyer, t.fee - fee)
  book.returned += t.fee - fee
  c.ticket = {
    fee,
    units,
    from: t.from,
    to: b.id,
    buyer: t.buyer,
    seller: t.seller,
  }
  book.inTransit += fee
  book.loaded++
  t.next = w.day + t.interval
  if (!--t.count) remove(book, key)
}
export function settleSlot(
  w: World,
  c: Contract | TradeQuote,
  received: number,
) {
  const t = c.ticket,
    book = w.slots
  if (!t || !book) return
  delete c.ticket
  const earned = t.fee * Math.min(1, Math.max(0, received) / t.units)
  pay(w, t.from, t.seller, earned)
  pay(w, t.to, t.buyer, t.fee - earned)
  book.inTransit = Math.max(0, book.inTransit - t.fee)
  book.earned += earned
  book.returned += t.fee - earned
  if (received > 0) book.arrived++
  else book.failed++
  if (book.arrived + book.failed === book.loaded) book.inTransit = 0
}

function settleSlots(
  w: World,
  book: SlotBook,
  demand: (b: Base, item: number) => number,
  booked: Set<SupplyLine>,
) {
  const keys = Object.keys(book.routes)
  if (!keys.length) return
  // Route payments can refer to lost ports. Resolve the target account once,
  // including two payments redirected to the very same treasury.
  const refs = new Map<object, number>(),
    funds: number[] = [],
    payees: ((v: number) => void)[] = []
  function account(id: string, owner: string) {
    const b = w.bases[id]
    const budget =
      !b || b.ownerId !== owner || b.status === 'abandoned'
        ? w.factions[owner]?.budget
        : undefined
    const ref = budget ?? b ?? {}
    let k = refs.get(ref)
    if (k === undefined) {
      k = refs.size
      refs.set(ref, k)
      funds.push(budget ? budget.reserves : (b?.merchants ?? 0), 0)
      payees.push((v) => {
        if (budget) budget.reserves = v
        else if (b) b.merchants = v
      })
    }
    return k
  }
  const rows: number[] = []
  for (const key of keys) {
    const t = book.routes[key],
      l = w.lines?.[key],
      a = w.bases[t.from],
      b = w.bases[t.to]
    const market =
      !!l &&
      !!a &&
      !!b &&
      !a.blockade &&
      !b.blockade &&
      a.ownerId === t.seller &&
      b.ownerId === t.buyer
    rows.push(
      account(t.from, t.seller),
      account(t.to, t.buyer),
      +market,
      +(jobFields.state(b?.businesses?.商社) === '閉鎖'),
      market ? demand(b, l.item) : 0,
      +(jobFields.state(a?.businesses?.商社) === '閉鎖'),
      t.next,
      t.until,
      t.count,
      t.fee,
      0,
    )
  }
  const at = 5 + funds.length
  const out = engine!.world!.ledger(191, at + rows.length, (d) => {
    d.set([w.day, book.returned, book.penalties, book.cancelled, refs.size])
    d.set(funds, 5)
    d.set(rows, at)
  })
  book.returned = out[1]
  book.penalties = out[2]
  book.cancelled = out[3]
  for (let j = 0; j < payees.length; j++)
    if (out[6 + 2 * j]) payees[j](out[5 + 2 * j])
  for (let j = 0; j < keys.length; j++)
    if (out[at + 11 * j + 10]) {
      const key = keys[j],
        line = w.lines?.[key]
      if (line) booked.delete(line)
      remove(book, key)
    }
}
