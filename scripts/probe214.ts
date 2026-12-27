// Paid, opt-in counterfactual for surface settlements. No UI or gameplay default.
import type { Base, World } from '../src/sim/types'
import { YEAR } from '../src/sim/core'
import { createWorld as initial, step as advance } from '../src/sim/index'
import { fundExpedition } from '../src/sim/colonization'
import { monthlyRepairBill } from '../src/sim/facilities'
import { material } from '../src/sim/materialId'
import { foodCover } from '../src/sim/spoilage'
import { reactorCore, usesRods } from '../src/sim/grid'
import { resources } from '../src/data/economy.json'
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
  passengers: 0,
  cores: 0,
  fuel: 0,
  water: 0,
  repairs: 0,
  fallback: 0,
})
type Row = ReturnType<typeof counts>
type Flight = { key: string; bill: number; parts: number; retry: boolean }
type Stay = {
  key: string
  start: number
  retry: boolean
}
type Ledger = {
  trial: boolean
  rows: Record<string, Row>
  flights: Record<string, Flight>
  active: Record<string, Stay>
  visits: Record<string, { landed: number; withdrew: number }>
  previous: Record<string, Signals>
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

type Quote = { price: number; days: number }
// Preserve the regular complement, stores and review schedule. Only change the
// manifest if a paid upgrade can help the installed equipment.
export function choose(
  site: Base,
  last: Signals,
  passengers: number,
  bill: number,
  quote: (p: RetryPlan) => Quote | undefined,
): RetryPlan | undefined {
  if (!last.power || !site.grid || !site.facilities[2]?.level) return
  const { tech, nuclear } = site.grid
  const demand = (passengers / 1000) * resources.energy.demand
  // Seven reviews span the normal evacuation window. Account for rods already
  // held by the grid or its owner. Combustion and fusion only need a bridge.
  const core = usesRods(tech)
    ? Math.max(
        0,
        reactorCore(demand, 210) - nuclear - (site.plant?.stock[39] ?? 0),
      )
    : 0
  const fuel = tech === 2 ? (demand * 0.62 * 90) / 3.4 : 0
  const water = tech === 5 ? demand * 90 * 0.00015 : 0
  const parts = last.damage && site.damage >= 0.62 ? 7 * bill : 0
  if (!(core || fuel || water || parts)) return
  const base = quote({})
  if (!base) return
  const energy = { core, fuel, water }
  const bids: RetryPlan[] = []
  if (core || fuel || water) {
    if (parts) bids.push({ ...energy, parts })
    bids.push(energy)
  }
  if (parts) bids.push({ parts })
  for (const bid of bids) {
    const cost = quote(bid)
    if (cost && cost.days >= base.days && cost.price <= base.price * 1.1)
      return bid
  }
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
        ? choose(b, last, n, monthlyRepairBill(b, f), (p) => {
            let result: Quote | undefined
            fundExpedition(w, f, o, route, n, 0, b, p, (price, days) => {
              result = { price, days }
            })
            return result
          })
        : undefined
      if (a.trial && last.power && !choice) row.fallback++
      timing.peakMs = Math.max(timing.peakMs, performance.now() - t)
      return choice
    },
    dispatch(s, bill, plan) {
      const key = s.ownerId + '|' + s.route!.to
      const row = (a.rows[key] ??= counts())
      row.missions++
      row.invested += bill
      if (plan?.parts) row.repairs++
      row.passengers += s.passengers
      if (plan?.core) row.cores++
      if (plan?.fuel) row.fuel++
      if (plan?.water) row.water++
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
      if (s.core && b.grid) b.grid.nuclear += s.core
      if (parts && b.plant) {
        const due = monthlyRepairBill(b, w.factions[b.ownerId])
        const used = Math.min(parts, b.plant.stock[material])
        if (due > 0 && used > 0) {
          b.plant.stock[material] -= used
          b.damage = Math.max(0, b.damage - (0.01 * used) / due)
        }
      }
      a.active[b.id] = {
        key,
        start: w.day,
        retry,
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
      const { key, start, retry } = stay
      const row = a.rows[key]
      row.withdrawals++
      a.visits[b.id].withdrew++
      if (retry) row.again++
      row.days += w.day - start
      row.lostSite += Math.floor(b.population)
      const signals = evidence(b)
      for (const k of Object.keys(signals) as (keyof Signals)[])
        if (signals[k]) row[k]++
      a.previous[b.id] = signals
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
