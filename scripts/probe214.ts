// Paid, opt-in counterfactual for surface settlements. No UI or gameplay default.
import type { Base, Faction, World } from '../src/sim/types'
import { YEAR } from '../src/sim/core'
import { createWorld as initial, step as advance } from '../src/sim/index'
import { fundExpedition } from '../src/sim/colonization'
import { monthlyRepairBill } from '../src/sim/facilities'
import { material } from '../src/sim/materialId'
import { foodCover, pantry } from '../src/sim/spoilage'
import { pioneerCrew } from '../src/sim/strategy'
import {
  retryStudies,
  type RetryPlan,
  type RetryStudy,
} from '../src/sim/retryStudy'
export { bodyNames } from '../src/sim/index'

export function evidence(b: Base) {
  const known = {
    supplies: foodCover(b) < 0.045 || b.stock.water < 0.045 * b.reserves.water,
    power: b.stock.energy < 0.045 * b.reserves.energy,
    damage: b.damage >= 0.62,
    labour: (b.labor?.vacancyRate ?? 0) >= 0.15,
    blockade: !!b.blockade,
  }
  return { ...known, unknown: !Object.values(known).some(Boolean) }
}
type Signals = ReturnType<typeof evidence>
const counts = () => ({
  missions: 0,
  failed: 0,
  landed: 0,
  reopened: 0,
  withdrawals: 0,
  again: 0,
  days: 0,
  evacuated: 0,
  lostAboard: 0,
  lostSite: 0,
  invested: 0,
  lostBill: 0,
  supplies: 0,
  power: 0,
  damage: 0,
  labour: 0,
  blockade: 0,
  unknown: 0,
  stores: 0,
  repairs: 0,
  smaller: 0,
  deferred: 0,
})
type Row = ReturnType<typeof counts>
type Flight = { key: string; bill: number; parts: number; retry: boolean }
type Stay = {
  origin: string
  key: string
  start: number
  retry: boolean
  price: number
}
type Memory = { signals: Signals; tech: number; price: number; supply: number }
type Ledger = {
  trial: boolean
  rows: Record<string, Row>
  flights: Record<string, Flight>
  active: Record<string, Stay>
  visits: Record<string, { landed: number; withdrew: number }>
  previous: Record<string, Memory>
}
type StudyWorld = World & { retry214: Ledger }
const perf = new WeakMap<World, { peakMs: number; reviews: number }>()
export function createWorld(seed: number, mode: string) {
  if (mode !== 'base' && mode !== 'trial')
    throw new Error('Unknown re-entry mode')
  const w = initial(seed) as StudyWorld
  w.retry214 = {
    trial: mode === 'trial',
    rows: {},
    flights: {},
    active: {},
    previous: {},
    visits: {},
  }
  return w
}
const tech = (f: Faction) => f.tech.life + f.tech.energy + f.tech.terraform
const supply = (b: Base) =>
  Math.min(
    2,
    (b.stock.food + pantry(b)) / Math.max(1, b.reserves.food),
    b.stock.energy / Math.max(1, b.reserves.energy),
    b.stock.water / Math.max(1, b.reserves.water),
  )

type Bid = RetryPlan & { score: number }
export function choose(
  site: Base,
  last: Memory,
  passengers: number,
  bill: number,
  wait: number,
  improved: boolean,
  quote: (p: RetryPlan) => number,
): RetryPlan | null {
  const s = last.signals
  // Immediate overhaul uses the equivalent of a month's parts per percentage
  // point repaired. Only material actually delivered can be consumed.
  const parts =
    site.damage >= 0.62 ? Math.ceil((site.damage - 0.55) * 100) * bill : 0
  const smaller = Math.max(pioneerCrew, Math.floor(passengers / 2))
  const plans: RetryPlan[] = [{ passengers }, { passengers, foodDays: 360 }]
  if (parts) plans.push({ passengers, parts })
  if (smaller < passengers) plans.push({ passengers: smaller })
  // Cost per passenger plus the prior dispatch cost exposed to a repeat.
  // The opportunity cost of waiting rises after the existing two-year pause.
  let best: Bid | undefined
  for (const p of plans) {
    const price = quote(p)
    if (!Number.isFinite(price)) continue
    const exposure =
      (s.supplies && !p.foodDays ? 0.4 : 0) +
      (s.power && p.passengers === passengers ? 0.35 : 0) +
      (s.damage && !p.parts ? 0.8 : 0) +
      (s.labour && p.passengers < passengers ? 0.5 : 0)
    const score =
      price / p.passengers + last.price * exposure * (improved ? 0.5 : 1)
    if (!best || score < best.score) best = { ...p, score }
  }
  if (
    !best ||
    (!improved &&
      best.score > last.price * (1.1 + Math.max(0, wait) / (4 * YEAR)))
  )
    return null
  return best
}

export function observe(w: StudyWorld) {
  const a = w.retry214
  const timing = { peakMs: 0, reviews: 0 }
  perf.set(w, timing)
  const hooks: RetryStudy = {
    plan(f, o, route, b, n) {
      const last = a.previous[b.id]
      if (!last) return
      const t = performance.now()
      const key = f.id + '|' + route.to
      const row = (a.rows[key] ??= counts())
      timing.reviews++
      const choice = a.trial
        ? choose(
            b,
            last,
            n,
            monthlyRepairBill(b, f),
            w.day - (b.abandonedAt ?? w.day) - 730,
            tech(f) > last.tech || supply(o) > last.supply + 0.1,
            (p) => {
              let price = Infinity
              fundExpedition(
                w,
                f,
                o,
                route,
                p.passengers,
                0,
                b,
                p,
                (x) => (price = x),
              )
              return price
            },
          )
        : undefined
      if (choice === null) row.deferred++
      if (choice && choice.passengers < n) row.smaller++
      timing.peakMs = Math.max(timing.peakMs, performance.now() - t)
      return choice
    },
    dispatch(s, bill, plan) {
      const key = s.ownerId + '|' + s.route!.to
      const row = (a.rows[key] ??= counts())
      row.missions++
      row.invested += bill
      if (plan?.parts) row.repairs++
      if (plan?.foodDays) row.stores++
      a.flights[s.id] = {
        key,
        bill,
        parts: plan?.parts ?? 0,
        retry: !!s.targetId,
      }
    },
    land(s, b) {
      const flight = a.flights[s.id]
      if (!flight) return
      delete a.flights[s.id]
      const { key, bill, parts, retry } = flight
      const row = a.rows[key]
      if (!b) {
        row.failed++
        row.lostAboard += s.passengers
        row.lostBill += bill
        return
      }
      row.landed++
      const visits = (a.visits[b.id] ??= { landed: 0, withdrew: 0 })
      visits.landed++
      if (retry) row.reopened++
      if (parts && b.plant) {
        const due = monthlyRepairBill(b, w.factions[b.ownerId])
        const used = Math.min(parts, b.plant.stock[material])
        if (due > 0 && used > 0) {
          b.plant.stock[material] -= used
          b.damage = Math.max(0, b.damage - (0.01 * used) / due)
        }
      }
      a.active[b.id] = {
        origin: s.originId!,
        key,
        start: w.day,
        retry,
        price: bill / s.passengers,
      }
      delete a.previous[b.id]
    },
    evacuate(b, n) {
      const stay = a.active[b.id]
      if (stay) a.rows[stay.key].evacuated += n
    },
    withdraw(b) {
      const stay = a.active[b.id]
      if (!stay) return
      delete a.active[b.id]
      const { key, start, retry, price } = stay
      const row = a.rows[key]
      row.withdrawals++
      a.visits[b.id].withdrew++
      if (retry) row.again++
      row.days += w.day - start
      row.lostSite += Math.floor(b.population)
      const signals = evidence(b)
      for (const k of Object.keys(signals) as (keyof Signals)[])
        if (signals[k]) row[k]++
      const f = w.factions[b.ownerId]
      const home = w.bases[stay.origin]
      a.previous[b.id] = {
        signals,
        tech: tech(f),
        price,
        supply: home ? supply(home) : 0,
      }
    },
  }
  retryStudies.set(w, hooks)
  return hooks
}
export function step(w: StudyWorld) {
  if (!retryStudies.has(w)) observe(w)
  advance(w)
}

export function report(w: StudyWorld) {
  const a = w.retry214
  const total = counts()
  const cr = w.usdPerCr ?? 1
  for (const row of Object.values(a.rows))
    for (const k of Object.keys(total) as (keyof Row)[]) total[k] += row[k]
  const bySite = Object.values(w.bases).filter((b) => b.bodyId !== 'earth')
  const openDays = Object.values(a.active).reduce(
    (n, s) => n + w.day - s.start,
    0,
  )
  return {
    ...total,
    invested: total.invested * cr,
    lostBill: total.lostBill * cr,
    byNationBody: Object.keys(a.rows).length,
    callisto: Object.fromEntries(
      Object.entries(a.rows)
        .filter(([k]) => k.endsWith('|callisto'))
        .slice(0, 4),
    ),
    mostVisits: Object.entries(a.visits)
      .sort((x, y) => y[1].landed - x[1].landed)
      .slice(0, 3)
      .map(([id, r]) => [id, w.bases[id]?.name, w.bases[id]?.bodyId, r]),
    mirai: bySite
      .filter((b) => b.name === 'みらい基地')
      .map((b) => [b.id, b.ownerId, b.bodyId, b.status, a.visits[b.id]]),
    offEarth: bySite.reduce((n, b) => n + b.population, 0),
    retryWithdrawal: total.reopened ? total.again / total.reopened : null,
    meanCompletedYears: total.withdrawals
      ? total.days / (YEAR * total.withdrawals)
      : null,
    meanObservedYears: total.landed
      ? (total.days + openDays) / (YEAR * total.landed)
      : null,
    historyBytes: new TextEncoder().encode(JSON.stringify(a)).length,
    ...perf.get(w),
  }
}
