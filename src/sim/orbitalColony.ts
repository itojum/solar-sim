import { orbitWage as wages } from './orbitalIndustry'
import { systemOf } from '../orbit/kepler'
import { empty, record, resources } from './core'
import { localTech } from './localTech'
import {
  buildOrbitalDepot,
  dispatchDepotShuttle,
  type OrbitalDepot,
} from './orbitalDepot'
import { staffOrbit, retireOrbit } from './orbitalHabitat'
import { connectOrbit } from './orbitalService'
import { orbitalSite, orbitalDelivery } from './orbitalSites'
import { distributeOrbit, orbitAccess } from './orbitalAccess'
import { canExport } from './stability'
import type { Base, World, Goods } from './types'

export type ColonyBook = {
  lastTrial?: number
  trials?: number
  labFees?: number
  trialNet?: number
  construction?: number
  since: number
  modules: number
  residents: number
  peak: number
  expansions: number
  contractions: number
  idle: number
  surplus: number
  sales: number
  outlay: number
  lifts: number
  propellant: number
  metered: number
  lastMargin: number
}
const complement = 10
const maxModules = 5
const price = (p: Base, i: number) =>
  p.plant!.salePrice?.[i] || p.plant!.price[i]
function value(p: Base, goods: Goods) {
  return resources.reduce((n, r, i) => n + price(p, i) * goods[r], 0)
}
function customer(p: Base) {
  const x = p.businesses?.太陽光パネル群
  return x?.state === '稼働' && !x.arrears && x.reserves > 0 ? x : undefined
}
// The buyer retains at least 35% of fuel savings. Competitive bids
// limit the price to operating costs plus a margin and capital recovery.
function tariff(p: Base, saved: number, run: number, recovery: number) {
  return Math.min(saved * price(p, 4) * 0.65, run * 1.3 + recovery)
}
function forecast(p: Base, recovery = 0) {
  if (!p.grid || !p.plant || !customer(p)) return 0
  // Estimate one module conservatively at steady thermal efficiency.
  const saved = Math.min(p.grid.fuel, Math.min(1.4, 1 / p.grid.au ** 2)) * 30
  return tariff(p, saved, monthly(p, complement), recovery)
}
function monthly(p: Base, people: number) {
  return (
    price(p, 1) +
    2 * price(p, 2) +
    people * (wages(p) + 0.06 * price(p, 0) + 0.03 * price(p, 3))
  )
}
function announce(w: World, p: Base, text: string) {
  record(
    w,
    'development',
    p.name + 'の軌道コロニーが' + text,
    [p.ownerId, p.id],
    p.bodyId,
  )
}

// One project per country and planetary system. Compare local demand
// against 60 closings of capital recovery, never a scripted year.
export function planColonies(w: World) {
  const occupied = new Set<string>()
  for (const d of Object.values(w.orbitalDepots ?? {})) {
    if (!d.retired) occupied.add(d.ownerId + '/' + systemOf(d.bodyId))
    if (d.colony && !d.retired) operate(w, d)
  }
  const bids = new Map<string, { p: Base; net: number }>()
  for (const id in w.bases) {
    const p = w.bases[id],
      f = w.factions[p.ownerId]
    if (
      !f?.budget ||
      f.mergedInto ||
      f.tech.life < 4 ||
      f.tech.shipbuilding < 4 ||
      f.tech.energy < 3 ||
      p.population < 6000 ||
      p.unmanned ||
      p.ring ||
      p.kind === 'station' ||
      p.status === 'abandoned' ||
      p.status === 'evacuating' ||
      w.orbitalDepots?.[id] ||
      !p.plant ||
      !p.grid ||
      !canExport(w, p) ||
      localTech(p, f).life < 4
    )
      continue
    const site = orbitalSite(p.bodyId)
    if (!site) continue
    const key = p.ownerId + '/' + site.system
    if (occupied.has(key)) continue
    if (!forecast(p)) continue
    const kit = { ...empty(), metal: 102, energy: 4 }
    const delivery = orbitalDelivery(w, p, p.bodyId, kit)
    if (!delivery) continue
    const cost = value(p, kit) + value(p, delivery.cost)
    const run = monthly(p, complement)
    const income = forecast(p, cost / 60)
    const net = income - run - cost / 60
    if (
      !(net > 0) ||
      f.budget.reserves < cost + run * 12 ||
      customer(p)!.reserves < income ||
      resources.some(
        (r) => p.stock[r] - kit[r] - delivery.cost[r] < 0.2 * p.reserves[r],
      )
    )
      continue
    if (net > (bids.get(key)?.net ?? 0)) bids.set(key, { p, net })
  }
  for (const { p } of bids.values()) {
    const budget = w.factions[p.ownerId].budget!
    const cash = budget.reserves,
      fuel = p.stock.fuel
    const d = buildOrbitalDepot(w, p)
    if (!d) continue
    d.colony = {
      since: w.day,
      construction: cash - budget.reserves,
      modules: 0,
      residents: 0,
      peak: 0,
      expansions: 0,
      contractions: 0,
      idle: 0,
      surplus: 0,
      sales: 0,
      outlay: cash - budget.reserves,
      lifts: 1,
      propellant: fuel - p.stock.fuel,
      metered: 0,
      lastMargin: 0,
    }
    announce(w, p, '建設を開始')
  }
}

function operate(w: World, d: OrbitalDepot) {
  const p = w.bases[d.builderId],
    a = d.colony!,
    budget = w.factions[d.ownerId]?.budget
  if (!p) return
  const old = a.residents
  const h = d.habitat
  const people = h?.people ?? 0
  const active =
    !!budget &&
    !!p.plant &&
    p.ownerId === d.ownerId &&
    p.status !== 'abandoned' &&
    p.status !== 'evacuating' &&
    !p.blockade &&
    orbitAccess(w, d, p.ownerId)
  const buyer = active ? customer(p) : undefined
  const link = p.orbitalLink
  const delta = link ? Math.max(0, link.gridFuel - a.metered) : 0
  if (link) a.metered = link.gridFuel
  const recovery = w.day - a.since <= 60 * 30 ? (a.construction ?? 0) / 60 : 0
  const run = active ? monthly(p, old) : 0
  const fee = buyer
    ? Math.min(buyer.reserves * 0.1, tariff(p, delta, run, recovery))
    : 0
  if (buyer && fee > 0) {
    distributeOrbit(w, d, fee, buyer)
    buyer.profit -= fee
    buyer.cost = (buyer.cost ?? 0) + fee
    a.sales += fee
  }

  a.lastMargin = active ? fee + (a.trialNet ?? 0) - run - recovery : 0
  a.trialNet = 0
  a.surplus = old && a.lastMargin > 0 ? a.surplus + a.lastMargin : 0
  const viable =
    active && buyer && !h?.arrears && forecast(p) > monthly(p, complement)
  if (!viable || (old && a.lastMargin < 0) || (old && people < old)) a.idle++
  else a.idle = 0
  if (h && a.idle >= 2) h.offer.jobs = Math.max(0, people - complement)
  if (h && !a.idle) {
    h.offer.jobs = people
    h.offer.wage = wages(p) + h.offer.rent
  }
  if (!people && a.idle >= 6 && retireOrbit(w, p)) {
    if (link) connectOrbit(p, 0, 0)
    announce(w, p, '操業を終了し在庫を回収')
    return
  }
  if (viable && !a.idle && !d.flight) {
    const expand =
      !people ||
      (a.surplus > monthly(p, people) * 3 && people < maxModules * complement)
    const target = expand
      ? Math.min(maxModules * complement, people + complement)
      : people
    const add = target > a.modules * complement
    // Buy one panel and control package per new module in addition to the ring.
    const hardware = add ? 5 : 0
    if (expand && d.stock.metal >= hardware) {
      d.stock.metal -= hardware
      if (
        staffOrbit(w, p, { jobs: target, wage: wages(p) + 0.05, rent: 0.05 })
      ) {
        if (add) a.modules++
        a.surplus = 0
      } else d.stock.metal += hardware
    }
    // Consolidate up to four periods of provisions on one local flight.
    const cargo = {
      ...empty(),
      metal: Math.max(0, 20 - d.stock.metal),
      energy: Math.max(0, 10 - d.stock.energy),
      water: Math.max(0, 0.24 * target - d.stock.water),
      food: Math.max(0, 0.12 * target - d.stock.food),
    }
    if (
      ((d.stock.metal < 15 && expand) ||
        d.stock.metal < 3 ||
        d.stock.energy < 4 ||
        d.stock.water < 0.12 * target ||
        d.stock.food < 0.06 * target) &&
      resources.every((r) => p.stock[r] - cargo[r] > 0.2 * p.reserves[r])
    ) {
      const cash = budget.reserves,
        fuel = p.stock.fuel
      if (dispatchDepotShuttle(w, p, 'up', cargo)) {
        a.outlay += cash - budget.reserves
        a.propellant += fuel - p.stock.fuel
        a.lifts++
      }
    }
  }
  const current = d.habitat?.people ?? 0
  if (current > old) {
    if (old) a.expansions++
    announce(w, p, (old ? '増設' : '入居を開始') + '（' + current + '人）')
  } else if (current < old) {
    a.contractions++
    announce(w, p, (current ? '縮小' : '無人化') + '（' + current + '人）')
  }
  a.residents = current
  a.peak = Math.max(a.peak, current)
  if (active && (d.serviceUntil ?? 0) > w.day)
    connectOrbit(p, current, a.modules)
  else if (link) connectOrbit(p, 0, 0)
}
