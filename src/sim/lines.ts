import { setOrderNumber } from './loanLedger'
import { engine } from '../wasm/engine'
import { lineReview } from './linesWasm'
import { rations } from './materialId'
import { reviewSlots } from './freightSlots'
import { priority } from './companyContracts'
import type { Base, World } from './types'
import { separation } from './strategy'
import { resources } from './core'
import { tariff } from './tariff'

export type SupplyLine = {
  from: string
  to: string
  item: number
  start: number
  last: number
  interval: number
  quantity: number
  trips: number
  profit: number
  // Days a hull is away on this route, the return included. Absent in old saves.
  cycle?: number
  next: number
  misses: number
  seller: string
  buyer: string
}
// Index route labels by the dispatch port. Keep the direction and the
// product in the key, but always look up the live agreement or line.
const labels = new WeakMap<
  Base,
  { origin: string; routes: Map<string, string[]> }
>()
export function lineKey(a: Base, b: Base, item: number) {
  let book = labels.get(a)
  if (!book || book.origin !== a.id) {
    book = { origin: a.id, routes: new Map() }
    labels.set(a, book)
  }
  let items = book.routes.get(b.id)
  if (!items) {
    if (book.routes.size >= 128) book.routes.clear()
    book.routes.set(b.id, (items = []))
  }
  return (items[item] ??= a.id + '|' + b.id + '|' + item)
}

// Damage, maintenance and infrastructure can change at any time. Only
// the installed scale and yard contribute to the two nonlinear terms.
const terminals = new WeakMap<Base, { scale: number; yard: number; quays: number }>()
function installedQuays(b: Base) {
  const scale = b.industry ?? 0
  const yard = Math.min(1, b.facilities[5]?.level ?? 0)
  const cache = terminals.get(b)
  if (cache && cache.scale === scale && cache.yard === yard) return cache.quays
  const quays = Math.max(1 + Math.log10(1 + scale) + yard, (scale / 10) ** 0.3)
  terminals.set(b, { scale, yard, quays })
  return quays
}

// Cargo handling is independent of construction: an imported ship can
// operate from a small landing pad even without local hull production.
export function berths(b: Base) {
  if (
    b.blockade ||
    b.status === 'abandoned' ||
    b.status === 'evacuating' ||
    b.damage >= 0.7
  )
    return 0
  const quays = installedQuays(b)
  return Math.max(
    1,
    Math.floor(
      quays *
        Math.min(
          (1 - b.damage) * (b.maintenancePaid ?? 1),
          0.5 + 0.5 * (b.infrastructure?.coverage ?? 1),
        ),
    ),
  )
}
export function lineDemand(b: Base, item: number) {
  const p = b.plant
  if (!p) return 0
  const deficit = item < 5 ? Math.max(0, -b.balance[resources[item]] * 30) : 0
  return Math.max(deficit, p.used[item] - p.made[item], p.used[item] * 0.2)
}
export function recordShipment(
  w: World,
  a: Base,
  b: Base,
  item: number,
  quantity: number,
  profit: number,
  cycle?: number,
  manifest?: import('./ownerStock').Manifest,
) {
  const demand = lineDemand(b, item)
  const key = lineKey(a, b, item)
  const lines = (w.lines ??= {})
  const old = lines[key]
  if (w.companyPriority && old && priority(w, old)) {
    const award = w.priority![old.buyer]
    award.sent += manifest?.find((m) => m.owner === award.company)?.units ?? 0
  }
  if (!(demand > 0) || !(profit > 0)) return
  const interval = Math.max(
    30,
    Math.min(360, 30 * Math.ceil(quantity / demand)),
  )
  lines[key] = {
    from: a.id,
    to: b.id,
    item,
    seller: a.ownerId,
    buyer: b.ownerId,
    start: old?.start ?? w.day,
    last: w.day,
    interval,
    quantity,
    trips: (old?.trips ?? 0) + 1,
    profit,
    cycle: cycle ?? old?.cycle,
    next: w.day + interval,
    misses: 0,
  }
}
// A framework agreement reserves priority, never guarantees an unprofitable
// sailing. Reprice on each renewal and release idle capacity after six reviews.
export function reviewLines(w: World) {
  const due: SupplyLine[] = []
  const slots = w.slots
  const active = slots && slots.orders > slots.loaded + slots.cancelled
  const booked = active ? new Set<SupplyLine>() : undefined
  if (engine?.world) return lineReview(w, booked)
  for (const key in w.lines) {
    const l = w.lines[key],
      a = w.bases[l.from],
      b = w.bases[l.to]
    if (
      !a ||
      !b ||
      l.seller !== a.ownerId ||
      l.buyer !== b.ownerId ||
      a.status === 'abandoned' ||
      b.status === 'abandoned' ||
      !Number.isFinite(tariff(w, a.ownerId, b.ownerId, l.item)) ||
      l.misses >= 6
    ) {
      delete w.lines[key]
      continue
    }
    const slot = active && slots.routes[key]
    if (slot && slot.next <= w.day) {
      booked!.add(l)
      l.next = Math.min(l.next, slot.next)
    }
    if (l.next <= w.day) due.push(l)
  }
  if (booked) reviewSlots(w, lineDemand, booked)
  if (booked?.size) {
    const rank = (l: SupplyLine) =>
      l.item === 0 || l.item === 3 || l.item === 4 || l.item === rations
        ? 2
        : Number(booked.has(l))
    return due.sort(
      (a, b) =>
        rank(b) - rank(a) ||
        (w.companyPriority
          ? Number(priority(w, b)) - Number(priority(w, a))
          : 0) ||
        a.next - b.next ||
        b.profit - a.profit,
    )
  }
  if (!w.companyPriority)
    return due.sort((a, b) => a.next - b.next || b.profit - a.profit)
  return due.sort(
    (a, b) =>
      Number(priority(w, b)) - Number(priority(w, a)) ||
      a.next - b.next ||
      b.profit - a.profit,
  )
}
export function defer(w: World, l: SupplyLine) {
  if (w.lines?.[l.from + '|' + l.to + '|' + l.item] !== l) return
  l.misses++
  l.next = w.day + Math.min(90, 30 * l.misses)
}
// Cargo that waits for the next sailing is reviewed again in a month. The
// buyer has not let the contract down.
export function postpone(w: World, l: SupplyLine) {
  const key = l.from + '|' + l.to + '|' + l.item
  if (w.lines?.[key] !== l) return
  l.next = w.day + 30
  const terms = w.agreements?.[key]
  if (terms) setOrderNumber(terms, 'next', l.next)
}
// Private working capital: cash and trade credit against value added.
// Account for funds already tied up until cargo is delivered.
export function credit(w: World, b: Base) {
  const f = w.factions[b.ownerId]
  return Math.max(
    0,
    (f.budget?.reserves ?? 0) * 0.12 +
      Math.max(0, f.accounts?.gdp ?? 0) * 0.04 +
      Math.max(0, f.tradeProfit ?? 0) * 0.02,
  )
}
export function handlingRoom(w: World, b: Base, capacity = berths(b)) {
  const h = b.handling
  return capacity - (h && w.day - h.day < 30 ? h.count : 0)
}
export function reserveHandling(w: World, b: Base) {
  if (!b.handling || w.day - b.handling.day >= 30)
    b.handling = { day: w.day, count: 0 }
  b.handling.count++
}

// A pair's rotation depends only on the immutable IDs and orbital radii.
// Keep old saves and replaced bases independent. Recheck IDs for edits.
type Rotation = {
  from: string
  to: string
  origin: string
  target: string
  spacing: number
  offset: number
}
const rotations = new WeakMap<Base, WeakMap<Base, Rotation>>()

// Rotate distant prospecting across months. Existing agreements are always
// reviewed on their due date. Never delay a local sale or an emergency.
export function survey(
  w: World,
  a: Base,
  b: Base,
  period = Math.floor(w.day / 30),
) {
  let routes = rotations.get(a)
  if (!routes) rotations.set(a, (routes = new WeakMap()))
  let r = routes.get(b)
  if (
    !r ||
    r.from !== a.id ||
    r.to !== b.id ||
    r.origin !== a.bodyId ||
    r.target !== b.bodyId
  ) {
    const distance = separation(a.bodyId, b.bodyId)
    r = {
      from: a.id,
      to: b.id,
      origin: a.bodyId,
      target: b.bodyId,
      spacing: distance < 0.1 ? 1 : Math.min(8, 2 + Math.ceil(distance)),
      offset: Number(a.id.slice(1)) * 7 + Number(b.id.slice(1)) * 11,
    }
    routes.set(b, r)
  }
  return r.spacing === 1 || (period + r.offset) % r.spacing === 0
}
