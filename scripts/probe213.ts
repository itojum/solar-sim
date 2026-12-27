// An isolated replay. The live economy supplies the same accepted invoices
// to all arms. Only the trial ledger owns the hypothetical cargo.
import { createWorld as init, step as advance } from '../src/sim/index'
import { empty, resources, YEAR } from '../src/sim/core'
import { facilityName } from '../src/sim/factories'
import { handlingRoom, type SupplyLine } from '../src/sim/lines'
import { onSurface } from '../src/sim/baseIndex'
import { productSize, type ParkedHull } from '../src/sim/freighter'
import { canLoad } from '../src/sim/shipCosts'
import { roundTrip } from '../src/sim/haul'
import { transfer } from '../src/sim/logistics'
import { localFaction } from '../src/sim/localTech'
import { canTrade } from '../src/sim/national'
import { retention } from '../src/sim/products'
import { localFreight } from '../src/sim/portQuotes'
import { importRoom } from '../src/sim/importFunds'
import { isLocal } from '../src/orbit'
import type { Base, World, Ship } from '../src/sim/types'
export { bodyNames } from '../src/sim/index'

type Mode = 'base' | 'choice' | 'forced'
type Leg = {
  depart: number
  arrive: number
  release: number
  vehicle: string
  fare: number
  fuel: number
  repair: number
  kind: 'ground' | 'local' | 'line'
}
type Order = {
  from: string
  to: string
  seller: string
  buyer: string
  day: number
  item: number
  quantity: number
  invoice: number
  procurement: number
  stock: number
  daily: number
  prepaid?: number
}
type Trip = {
  order: Order
  first: Leg
  second?: Leg
  hub?: string
  phase: 'first' | 'stored' | 'last'
  cost: number
  storage: number
  ready: number
  stalled: number
  opportunity?: number
  returnDeparture?: number
}

function ledger(mode: Mode) {
  return {
    mode,
    // Deduplicate one outbound invoice across consecutive monthly samples.
    active: {} as Record<string, boolean>,
    pending: [] as Trip[],
    reserved: {} as Record<string, number>,
    firstOrder: {} as Record<string, number>,
    sellers: {} as Record<string, number>,
    leads: {} as Record<string, number>,
    orders: 0,
    delivered: 0,
    lost: 0,
    cancelled: 0,
    routed: 0,
    alternatives: 0,
    lateReturn: 0,
    supplyRisk: 0,
    outbid: 0,
    foregoneDirect: 0,
    hullConflicts: 0,
    opportunity: 0,
    wageExposure: 0,
    unsettled: 0,
    candidates: 0,
    maxCandidates: 0,
    ground: 0,
    local: 0,
    line: 0,
    full: 0,
    blocked: 0,
    abandoned: 0,
    missed: 0,
    rerouted: 0,
    wait: 0,
    stalled: 0,
    storage: 0,
    fuel: 0,
    repair: 0,
    fare: 0,
    profit: 0,
    locked: 0,
    peakLocked: 0,
    shortage: 0,
    inventory: 0,
    arrears: 0,
    periods: 0,
    firstSaleDays: 0,
  }
}
type Study = ReturnType<typeof ledger>
type Trial = World & { relay: Study }
const timing = new WeakMap<Study, { totalMs: number; peakMs: number }>()

export function createWorld(seed: number, mode: Mode = 'base'): Trial {
  return Object.assign(init(seed), { relay: ledger(mode) })
}
function surface(a: Base, b: Base) {
  return a.bodyId === b.bodyId && onSurface(a) && onSurface(b)
}

function quote(
  w: Trial,
  a: Base,
  b: Base,
  o: Order,
  start: number,
  scheduled?: number,
): Leg | undefined {
  if (!a.plant || !canTrade(w, a.ownerId, b.ownerId)) return
  if (surface(a, b)) {
    const service = Math.min(
      1,
      ...[a, b].map((p) => (1 - p.damage) * (p.maintenancePaid ?? 1)),
    )
    if (!(service > 0)) return
    const arrive =
      start + Math.ceil((a.ownerId === b.ownerId ? 3 : 8) / service)
    return {
      depart: start,
      arrive,
      release: arrive,
      vehicle: 'ground/' + a.id + '/' + b.id,
      fare: o.quantity * localFreight(a, b, o.item, o.procurement / o.quantity),
      fuel: 0,
      repair: 0,
      kind: 'ground',
    }
  }
  if (!a.parked?.length) return
  const local = isLocal(a.bodyId, b.bodyId)
  if (!local && scheduled === undefined) return
  const day = Math.max(start, scheduled ?? start)
  const route = transfer(
    { day },
    a.bodyId,
    b.bodyId,
    localFaction(a, w.factions[a.ownerId]),
  )
  if (!route) return
  const plan = roundTrip(w, a, b, route, productSize(o.item, o.quantity))
  if (!plan || !plan.freighter.hullId || !canLoad(a, empty(), plan.cost, 0.2))
    return
  const price = a.plant.price
  const materials = resources.reduce(
    (n, r, i) => n + plan.cost[r] * price[i],
    0,
  )
  return {
    depart: route.depart,
    arrive: route.arrive,
    release: plan.returnRoute.arrive,
    vehicle: plan.freighter.hullId,
    fare:
      materials +
      plan.crewCr +
      plan.depotCr +
      (route.arrive - route.depart) * (0.03 + 0.0002 * o.quantity),
    fuel: plan.cost.fuel,
    repair: plan.cost.metal * price[resources.indexOf('metal')],
    kind: local ? 'local' : 'line',
  }
}
function trip(order: Order, first: Leg, hub?: string, second?: Leg): Trip {
  const wait = second ? second.depart - first.arrive : 0
  const storage = (order.procurement * 0.002 * wait) / 30
  const days = (second ?? first).arrive - order.day
  const cost =
    order.procurement +
    first.fare +
    (second?.fare ?? 0) +
    storage +
    (order.procurement * 0.06 * days) / YEAR
  return {
    order,
    first,
    second,
    hub,
    cost,
    storage,
    phase: hub ? 'first' : 'last',
    ready: first.arrive,
    stalled: 0,
  }
}
function revenue(t: Trip, arrive: number) {
  return t.order.invoice * retention(t.order.item, arrive - t.first.depart)
}
const margin = (t: Trip) => revenue(t, (t.second ?? t.first).arrive) - t.cost
const edge = (a: string, b: string) => a + '|' + b

// Compare the best competing sailing on each hull, never all possible
// cargoes at once. SupplyLine.profit is the previous booking's expected
// margin. Missed renewals dilute its value as in haul.roundTrip().
function competingProfit(
  lines: SupplyLine[] | undefined,
  until: number,
  to?: string,
) {
  let best = 0
  for (const l of lines ?? []) {
    if (l.cycle && l.next <= until && (!to || l.to === to))
      best = Math.max(best, l.profit / (1 + l.misses))
  }
  return best
}

export function screen(
  direct: Trip,
  alt: Trip,
  departures: Map<string, SupplyLine[]>,
): number | 'lateReturn' | 'supplyRisk' | 'outbid' | 'foregoneDirect' {
  const o = direct.order,
    second = alt.second!
  // The seller must get its original hull back by its normal return.
  // A borrowed hull must be free before the next round of bookings, even
  // when no next line is visible yet. Ground links do not take a ship.
  if (
    (alt.first.kind !== 'ground' && alt.first.release > direct.first.release) ||
    (second.kind !== 'ground' && second.release > o.day + 30)
  )
    return 'lateReturn'
  // Only use slack that the receiver's inventory can cover. No extra
  // stock-out time and no deterioration of the buyer's accepted quantity.
  const deadline =
    o.daily > 0
      ? Math.max(direct.first.arrive, o.day + o.stock / o.daily)
      : direct.first.arrive
  if (
    second.arrive > deadline ||
    revenue(alt, second.arrive) < revenue(direct, direct.first.arrive)
  )
    return 'supplyRisk'
  const backhaul = competingProfit(
    departures.get(o.to),
    direct.returnDeparture ?? direct.first.arrive,
    o.from,
  )
  const borrowed =
    second.kind === 'ground'
      ? 0
      : competingProfit(departures.get(alt.hub!), second.release)
  const opportunity = backhaul + borrowed
  if (margin(alt) <= margin(direct)) return 'outbid'
  if (margin(alt) - opportunity <= margin(direct)) return 'foregoneDirect'
  return opportunity
}

function select(
  w: Trial,
  direct: Trip,
  from: Base,
  to: Base,
  lines: Map<string, number>,
  departures: Map<string, SupplyLine[]>,
) {
  const s = w.relay,
    o = direct.order
  const start = performance.now()
  const candidates = Object.values(w.bases)
    .filter(
      (h) =>
        h.id !== from.id &&
        h !== to &&
        h.plant &&
        h.status !== 'abandoned' &&
        !h.blockade &&
        (isLocal(from.bodyId, h.bodyId) || lines.has(edge(from.id, h.id))) &&
        (isLocal(h.bodyId, to.bodyId) || lines.has(edge(h.id, to.id))) &&
        (surface(h, to) || h.parked?.length),
    )
    .sort((a, b) => handlingRoom(w, b) - handlingRoom(w, a))
    .slice(0, 6)
  s.candidates += candidates.length
  s.maxCandidates = Math.max(s.maxCandidates, candidates.length)
  let best: Trip | undefined
  for (const hub of candidates) {
    if (handlingRoom(w, hub) <= 0) continue
    const first = quote(
      w,
      from,
      hub,
      o,
      w.day,
      lines.get(edge(from.id, hub.id)),
    )
    if (!first) continue
    const second = quote(
      w,
      hub,
      to,
      o,
      first.arrive + 1,
      lines.get(edge(hub.id, to.id)),
    )
    if (
      !second ||
      first.vehicle === second.vehicle ||
      s.reserved[second.vehicle] ||
      s.reserved[first.vehicle]
    )
      continue
    const alt = trip(o, first, hub.id, second)
    // Same buyer, price and committed principal. A more expensive route
    // must be financeable out of the seller's incremental liquidity.
    const extra = s.pending.reduce(
      (n, p) =>
        n +
        (p.order.from === o.from
          ? Math.max(0, p.cost - p.order.procurement)
          : 0),
      0,
    )
    if (alt.cost > direct.cost + Math.max(0, importRoom(w, from) - extra))
      continue
    s.alternatives++
    if (s.mode === 'choice') {
      const decision = screen(direct, alt, departures)
      if (typeof decision === 'string') {
        s[decision]++
        continue
      }
      alt.opportunity = decision
    }
    if (
      !best ||
      margin(alt) - (alt.opportunity ?? 0) >
        margin(best) - (best.opportunity ?? 0)
    )
      best = alt
  }
  const ms = performance.now() - start
  const clock = timing.get(s) ?? { totalMs: 0, peakMs: 0 }
  clock.totalMs += ms
  clock.peakMs = Math.max(clock.peakMs, ms)
  timing.set(s, clock)
  if (s.mode === 'forced') return best
  return best ?? direct
}

function book(
  w: Trial,
  ship: Ship,
  lines: Map<string, number>,
  departures: Map<string, SupplyLine[]>,
) {
  const s = w.relay,
    c = ship.contract!,
    h = ship.freighter!,
    r = ship.route!
  const a = w.bases[ship.originId!],
    b = w.bases[ship.targetId!]
  if (
    !a?.plant ||
    !b?.plant ||
    !h.hullId ||
    !c.quantity ||
    c.procurement == null
  )
    return
  const o: Order = {
    from: a.id,
    to: b.id,
    seller: a.ownerId,
    buyer: b.ownerId,
    day: w.day,
    item: c.item,
    quantity: c.quantity,
    invoice: c.unitPrice * c.quantity,
    procurement: c.procurement,
    stock: b.plant.stock[c.item],
    daily: b.plant.used[c.item] / 30,
    prepaid: c.prepaid,
  }
  s.orders++
  s.firstOrder[o.from] ??= w.day
  const direct = trip(o, {
    depart: r.depart,
    arrive: r.arrive,
    release: ship.returnRoute?.arrive ?? r.arrive,
    vehicle: h.hullId,
    fare:
      c.cost -
      c.procurement -
      (c.quantity * a.plant.price[c.item] * 0.06 * (r.arrive - w.day)) / YEAR,
    kind: isLocal(a.bodyId, b.bodyId) ? 'local' : 'line',
    fuel: ship.cost?.fuel ?? 0,
    repair: h.service?.materialsCr ?? 0,
  })
  direct.cost = c.cost
  direct.returnDeparture = ship.returnRoute?.depart
  let chosen: Trip | undefined = direct
  if (s.mode !== 'base') {
    // Reconstitute the original ship and its supplies before dispatch.
    const vessel: ParkedHull = {
      ...h,
      hullId: h.hullId,
      built: h.built ?? w.day,
      voyage: (h.voyage ?? 1) - 1,
      bodyId: a.bodyId,
      ownerId: a.ownerId,
    }
    const stock = { ...a.stock }
    for (const r of resources) stock[r] += ship.cost?.[r] ?? 0
    chosen = select(
      w,
      direct,
      { ...a, parked: [vessel], stock },
      b,
      lines,
      departures,
    )
  }
  if (!chosen || s.reserved[chosen.first.vehicle]) {
    if (chosen) s.hullConflicts++
    // Neither an unserved order nor a busy ship can settle a sale.
    exposure(s, o, Infinity, 0)
    s.cancelled++
    return
  }
  if (chosen.second) {
    s.routed++
    s.opportunity += chosen.opportunity ?? 0
    s.reserved[chosen.first.vehicle] = chosen.first.release
    s.reserved[chosen.second.vehicle] = chosen.second.release
    s[chosen.first.kind]++
    s[chosen.second.kind]++
  }
  s.locked += chosen.cost
  s.peakLocked = Math.max(s.peakLocked, s.locked)
  s.pending.push(chosen)
}

// Hold demand constant and compare the same 90-day window per order,
// including cancellations and losses. Convert residual stock to invoice value.
function exposure(s: Study, o: Order, days: number, sale: number) {
  const before = Math.min(days, 90)
  const stock = Math.max(0, o.stock - o.daily * before)
  const received =
    days <= 90 && o.invoice > 0 ? (o.quantity * sale) / o.invoice : 0
  if (o.daily > 0)
    s.shortage +=
      Math.max(0, before - o.stock / o.daily) +
      Math.max(0, 90 - before - (stock + received) / o.daily)
  s.inventory +=
    (Math.max(0, stock + received - o.daily * (90 - before)) * o.invoice) /
    o.quantity
}
export function processArrivals(w: Trial) {
  const s = w.relay
  const handled = new Map<string, number>()
  s.pending = s.pending.filter((t) => {
    if (
      t.ready > w.day &&
      !(t.phase === 'stored' && w.bases[t.hub!]?.status === 'abandoned')
    )
      return true
    const o = t.order
    const port = w.bases[t.phase === 'last' ? o.to : t.hub!]
    const lost = !port || port.status === 'abandoned'
    const blocked =
      !lost &&
      (port.blockade ||
        port.status === 'evacuating' ||
        !canTrade(w, o.seller, port.ownerId) ||
        !canTrade(w, port.ownerId, o.buyer) ||
        (t.phase === 'last' && port.ownerId !== o.buyer))
    const full =
      !lost &&
      !blocked &&
      t.phase !== 'last' &&
      handlingRoom(w, port) <= (handled.get(port.id) ?? 0)
    if (lost) s.abandoned++
    else if (blocked || full) {
      if (full) s.full++
      else s.blocked++

      if (t.stalled < 30) {
        t.stalled++
        s.stalled++
        t.ready = w.day + 1
        return true
      }
    } else if (t.phase !== 'last') {
      handled.set(port.id, (handled.get(port.id) ?? 0) + 1)
      const next = t.second!
      if (t.phase === 'first' && w.day < next.depart) {
        t.phase = 'stored'
        t.ready = next.depart
        return true
      }
      if (w.day <= next.depart) {
        t.phase = 'last'
        t.ready = next.arrive
        return true
      }
      // The connection was missed. Requote from the actual location only.
      s.missed++
      const replacement =
        w.bases[o.to] &&
        quote(
          w,
          port,
          w.bases[o.to],
          o,
          w.day,
          next.kind === 'line' ? w.day : undefined,
        )
      if (
        replacement &&
        replacement.vehicle !== t.first.vehicle &&
        (s.mode !== 'choice' ||
          replacement.kind === 'ground' ||
          replacement.release <= o.day + 30) &&
        (!s.reserved[replacement.vehicle] ||
          replacement.vehicle === next.vehicle)
      ) {
        s.rerouted++
        s.reserved[replacement.vehicle] = replacement.release
        const revised = trip(o, t.first, port.id, replacement)
        s.locked += revised.cost - t.cost
        s.peakLocked = Math.max(s.peakLocked, s.locked)
        Object.assign(t, revised, { phase: 'last', ready: replacement.arrive })
        return true
      }
    }
    const ok = !lost && !blocked && !full && t.phase === 'last'
    const days = w.day - o.day
    const sale = ok ? revenue(t, w.day) : 0
    if (!ok || sale <= 0) s.lost++
    else {
      s.delivered++
      s.leads[days] = (s.leads[days] ?? 0) + 1
      if (!s.sellers[o.from]) {
        s.sellers[o.from] = w.day
        s.firstSaleDays += w.day - s.firstOrder[o.from]
      }
    }
    exposure(s, o, days, sale)
    s.profit += sale - t.cost + (t.phase !== 'last' ? (t.second?.fare ?? 0) : 0)
    s.locked -= t.cost
    s.wait +=
      t.first.depart - o.day + (t.second ? t.second.depart - t.first.arrive : 0)
    s.storage += t.storage
    for (const leg of [t.first, t.phase === 'last' ? t.second : undefined])
      if (leg) {
        s.fuel += leg.fuel
        s.fare += leg.fare
        s.repair += leg.repair
      }
    return false
  })
}

// Upper bound only. Proceeds and wage arrears are compared at the same
// producer, once per closing even if it has several outstanding invoices.
export function exposureAtClosing(w: Trial) {
  const s = w.relay
  const unpaid = new Map<object, number>()
  for (const t of s.pending) {
    const o = t.order
    const port = w.bases[o.from]
    if (!port || port.ownerId !== o.seller) continue
    const name = facilityName(port, o.item)
    const firm = name && port.businesses?.[name]
    const due = Math.max(
      0,
      revenue(t, Math.max(w.day, (t.second ?? t.first).arrive)) -
        (o.prepaid ?? 0),
    )
    s.unsettled += due
    if (!firm || !firm.arrears) continue
    const covered = Math.min(due, firm.arrears - (unpaid.get(firm) ?? 0))
    unpaid.set(firm, (unpaid.get(firm) ?? 0) + covered)
    s.wageExposure += covered
  }
}
export function step(w: Trial) {
  advance(w)
  processArrivals(w)
  if (w.accountsDay !== w.day) return
  const s = w.relay
  for (const k in s.reserved) if (s.reserved[k] <= w.day) delete s.reserved[k]
  const lines = new Map<string, number>()
  const departures = new Map<string, SupplyLine[]>()
  if (s.mode !== 'base')
    for (const l of Object.values(w.lines ?? {})) {
      const key = edge(l.from, l.to)
      let sailing = departures.get(l.from)
      if (!sailing) departures.set(l.from, (sailing = []))
      sailing.push(l)
      lines.set(key, Math.min(lines.get(key) ?? Infinity, l.next))
    }
  const active: Study['active'] = {}
  for (const ship of Object.values(w.ships)) {
    if (
      !ship.contract ||
      !ship.route ||
      ship.freighter?.leg !== 'outbound' ||
      ship.parcels?.length ||
      ship.contract.resale ||
      ship.contract.purchase ||
      !ship.originId ||
      !ship.targetId
    )
      continue
    const key = ship.id + '/' + ship.route.depart
    active[key] = true
    if (!s.active[key] && ship.route.depart >= w.day)
      book(w, ship, lines, departures)
  }
  s.active = active
  exposureAtClosing(w)
  for (const b of Object.values(w.bases))
    for (const x of Object.values(b.businesses ?? {}))
      s.arrears += x.arrears ?? 0
  s.periods++
}
export function report(w: Trial) {
  const {
    active: _active,
    pending,
    firstOrder,
    reserved: _reserved,
    leads,
    sellers,
    mode,
    ...s
  } = w.relay
  if (s.orders !== s.cancelled + s.delivered + s.lost + pending.length)
    throw Error('Unbalanced waybills')
  function pct(k: number) {
    let n = 0
    for (const day of Object.keys(leads)
      .map(Number)
      .sort((a, b) => a - b)) {
      n += leads[day]
      if (n >= s.delivered * k) return day
    }
    return null
  }
  const cr = w.usdPerCr ?? 1
  return {
    ...s,
    mode,
    cr,
    pending: pending.length,
    p50: pct(0.5),
    p95: pct(0.95),
    sellersOffered: Object.keys(firstOrder).length,
    firstSellers: Object.keys(sellers).length,
    meanWageExposureCr: (s.wageExposure * cr) / s.periods,
    meanUnsettledCr: (s.unsettled * cr) / s.periods,
    meanArrearsCr: (s.arrears * cr) / s.periods,
    offEarth: Object.values(w.bases).reduce(
      (n, b) => n + (b.bodyId === 'earth' ? 0 : b.population),
      0,
    ),
    ...timing.get(w.relay),
  }
}
