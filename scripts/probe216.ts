import { products } from '../src/sim/products'
import { available } from '../src/sim/haul'
import { productSize } from '../src/sim/freighter'
import { tariff } from '../src/sim/tariff'
import { berths, lineKey } from '../src/sim/lines'
import {
  createWorld as initial,
  step as advance,
  type Faction,
  type World,
} from '../src/sim'
import { relationKey, START_DAY } from '../src/sim/core'
import { dependency, withReview } from '../src/sim/sovereignty'
export { bodyNames } from '../src/sim'
type Pact = { source: string; until: number; misses: number; fee: number }
type Receipt = {
  from: string
  to: string
  item: number
  quantity: number
  day: number
}
type Supplier = { value: number; covered: number; recent?: Receipt }
type Model = World & {
  supportStudy?: Record<string, Pact>
  importsYear?: Record<string, Record<string, Supplier>>
}
function counters() {
  return {
    war: 0,
    economic: 0,
    recovered: 0,
    unchanged: 0,
    chosen: 0,
    early: 0,
    diverted: 0,
    evaluated: 0,
    noBudget: 0,
    noCapacity: 0,
    noAccess: 0,
    noCover: 0,
    ranked: 0,
    exhausted: 0,
    periodsWithPact: 0,
    refused: 0,
    exits: 0,
    breaches: 0,
    dues: 0,
    aid: 0,
    paid: 0,
    miss: 0,
    fulfilled: 0,
    peak: 0,
    periods: 0,
    free: 0,
    empty: 0,
    sites: 0,
    observations: 0,
    hhi: 0,
  }
}
let log = counters()
export function createWorld(seed: number, mode: string) {
  const w: Model = initial(seed)
  log = counters()
  if (mode === 'trial') {
    w.supportStudy = {}
    w.importsYear = {}
  }
  return w
}
const busy = (w: World, id: string) =>
  w.wars.some((a) => a.defender === id || a.attacker === id)
function room(f: Faction) {
  const b = f.budget
  return b
    ? Math.max(0, Math.min(b.revenue / 1200, b.reserves - b.spending / 12))
    : 0
}
export function pay(a: Faction, b: Faction, due: number) {
  if (a === b || !a.budget || !b.budget || !(due > 0) || room(a) < due)
    return false
  a.budget.reserves -= due
  b.budget.reserves += due
  return true
}

// Directly consumed supplies, including medical and preserved food deliveries,
// oxygen, replacement machinery and materials for maintenance.
const supplies = (i: number) =>
  i <= 5 || ['生活必需品', '建設資材', '機械産業'].includes(products[i]?.group)

function route(w: World, seller: string, buyer: string, last: Receipt) {
  const a = w.bases[last.from],
    b = w.bases[last.to]
  if (
    a?.ownerId !== seller ||
    b?.ownerId !== buyer ||
    !(berths(a) && berths(b)) ||
    !Number.isFinite(tariff(w, seller, buyer, last.item))
  )
    return false
  // An annual sales total cannot establish physical access on its own.
  if (a.bodyId === b.bodyId && !a.ring && !b.ring) return true
  const key = lineKey(a, b, last.item)
  const line = w.lines?.[key]
  if (
    line?.seller === seller &&
    line.buyer === buyer &&
    line.quantity > 0 &&
    line.misses < 3
  )
    return true
  const order = w.agreements?.[key]
  if (order?.seller === seller && order.buyer === buyer && order.inTransit > 0)
    return true
  const lot = productSize(last.item, last.quantity)
  return (
    w.day - last.day <= 180 &&
    a.parked?.some(
      (h) =>
        available(a, h) && h.maxMass >= lot.mass && h.maxVolume >= lot.volume,
    )
  )
}

function friendly(w: World, a: Faction, b: Faction) {
  return (
    b &&
    !b.overlordId &&
    !b.mergedInto &&
    !busy(w, b.id) &&
    (w.relations[relationKey(a.id, b.id)] ?? -100) >= 0
  )
}

function choose(w: Model, a: Faction, partner: string) {
  const book = w.supportStudy
  if (!book || a.overlordId || a.mergedInto || busy(w, a.id)) return false
  const rows = Object.entries(w.importsYear?.[a.id] ?? {}).sort(
    (x, y) => y[1].value - x[1].value,
  )
  const total = rows.reduce((n, [, s]) => n + s.value, 0)
  if (!total || (!partner && rows[0][1].value < total * 0.4)) return false
  const leader = partner || rows[0][0]
  const offer = partner ? dependency(w, a.id, partner) : undefined
  const pact = book[a.id]
  if (pact && !partner) return true
  log.evaluated++
  for (const [id, s] of rows.filter(([id]) => id !== leader).slice(0, 5)) {
    if (pact && pact.source !== id) continue
    const b = w.factions[id]
    if (!s.recent || !s.covered) {
      log.noCover++
      continue
    }
    if (!friendly(w, a, b)) {
      log.noAccess++
      continue
    }
    const monthly = Math.min(room(b), (s.covered * 0.05) / 12)
    // A retainer is quoted on the actual volume, not the size of the state.
    const fee =
      pact?.fee ?? Math.min(monthly / 10, (a.budget?.revenue ?? 0) / 120000)
    if (!(fee > 0) || room(a) < fee || monthly <= fee) {
      log.noBudget++
      continue
    }
    if (!route(w, id, a.id, s.recent)) {
      log.noCapacity++
      continue
    }
    // Apply a diversification discount to the economic term only. A signed
    // agreement alone never overrides a strong dependency or a peace treaty.
    if (
      offer &&
      offer.acceptance - 0.42 * offer.economic * (s.covered / total) >= 60
    )
      continue
    if (!pact) {
      book[a.id] = { source: id, until: w.day + 1080, misses: 0, fee }
      log.chosen++
      if (!partner) log.early++
    }
    if (partner) log.diverted++
    return true
  }
  log.refused++
  return false
}
export function alternative(w: Model, a: Faction, partner: string) {
  const start = performance.now()
  const chosen = choose(w, a, partner)
  if (!partner && !chosen) log.unchanged++
  log.peak = Math.max(log.peak, performance.now() - start)
  return chosen
}

// Compare feasible offers only. An expected rebate affects the search order,
// never the bid ceiling, cargo, inventory, or sale price.
export function supportedCost(
  w: Model,
  seller: string,
  buyer: string,
  item: number,
  qty: number,
  cost: number,
) {
  const pact = w.supportStudy?.[buyer]
  if (
    pact?.source !== seller ||
    pact.until <= w.day ||
    !supplies(item) ||
    !(qty > 0) ||
    !Number.isFinite(cost)
  )
    return cost
  const a = w.factions[buyer],
    b = w.factions[seller]
  if (busy(w, a.id) || !friendly(w, a, b) || room(a) < pact.fee) return cost
  const reduction = Math.min(cost * 0.05, room(b) / qty)
  if (reduction > 0) log.ranked++
  return cost - reduction
}
export function receipts(w: Model) {
  const start = performance.now()
  const imports: Record<string, Record<string, number>> = {}
  for (const d of w.unposted ?? []) {
    if (!w.factions[d.buyer]?.parentId || d.buyer === d.seller || d.value <= 0)
      continue
    if (w.importsYear && d.quantity > 0) {
      const bySeller = (w.importsYear[d.buyer] ??= {})
      const s = (bySeller[d.seller] ??= { value: 0, covered: 0 })
      s.value += d.value
      if (!d.resale && supplies(d.item)) {
        s.covered += d.value
        s.recent = {
          from: d.from,
          to: d.to,
          item: d.item,
          quantity: d.quantity,
          day: d.day,
        }
      }
    }
    const row = (imports[d.buyer] ??= {})
    row[d.seller] = (row[d.seller] ?? 0) + d.value
  }
  for (const amounts of Object.values(imports)) {
    const values = Object.values(amounts),
      total = values.reduce((a, b) => a + b, 0)
    log.hhi += values.reduce((a, b) => a + (b / total) ** 2, 0)
    log.observations++
  }
  for (const a of Object.values(w.factions)) {
    if (!a.parentId || a.mergedInto) continue
    log.periods++
    if (!a.overlordId) log.free++
  }
  for (const b of Object.values(w.bases)) {
    if (!b.population || b.unmanned || !w.factions[b.ownerId].parentId) continue
    log.sites++
    if (b.stock.food <= 0) log.empty++
  }
  const allowance = new Map<string, number>()
  for (const [id, p] of Object.entries(w.supportStudy ?? {})) {
    log.periodsWithPact++
    const a = w.factions[id],
      b = w.factions[p.source]
    const end = () => {
      delete w.supportStudy![id]
      log.exits++
    }
    if (
      w.day >= p.until ||
      a.overlordId ||
      b.overlordId ||
      a.mergedInto ||
      b.mergedInto ||
      busy(w, id) ||
      busy(w, b.id) ||
      (w.relations[relationKey(id, b.id)] ?? 0) < 0
    ) {
      end()
      continue
    }
    // A monthly retainer in exchange for a reimbursement on actual arrivals.
    const fee = p.fee
    if (!pay(a, b, fee)) {
      log.breaches++
      end()
      continue
    }
    log.dues += fee
    let eligible = 0
    for (const d of w.unposted ?? [])
      if (
        d.buyer === id &&
        d.seller === b.id &&
        !d.resale &&
        supplies(d.item) &&
        d.quantity > 0 &&
        d.value > 0
      )
        eligible += d.value
    const limit = allowance.get(b.id) ?? room(b)
    const amount = Math.min(eligible * 0.05, limit, room(b))
    if (eligible > 0 && amount === 0) log.exhausted++
    if (pay(b, a, amount)) {
      allowance.set(b.id, limit - amount)
      log.fulfilled++
      log.aid += amount
      log.paid += eligible
      p.misses = 0
    } else {
      log.miss++
      if (++p.misses >= 3) {
        log.breaches++
        end()
      }
    }
  }
  log.peak = Math.max(log.peak, performance.now() - start)
}
function decision(kind: string, source: string, country: Faction) {
  if (!country.parentId) return
  if (kind === 'liberate') log.recovered++
  else if (source === 'war') log.war++
  else log.economic++
}
const observer = { alternative, receipts, decision, supportedCost }
export function step(w: Model) {
  withReview(observer, () => advance(w))
  if (w.importsYear && (w.day - START_DAY) % 360 === 0) w.importsYear = {}
}
export function report(w: Model) {
  const n = Object.values(w.factions).filter((f) => f.parentId).length
  const cr = w.usdPerCr ?? 1
  return {
    ...log,
    n,
    dues: log.dues * cr,
    aid: log.aid * cr,
    paid: log.paid * cr,
    hhi: log.observations ? log.hhi / log.observations : null,
    meanFreeYears: n ? (log.free * 30) / 365.25 / n : null,
  }
}
