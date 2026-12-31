import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { engine } from '../wasm/engine'
import { orbitFunding, fundColonies, type ColonyOffer } from './orbitalFunding'
import { orbitWage as wages } from './orbitalIndustry'
import { systemOf } from '../orbit/kepler'
import { empty, record, resources } from './core'
import { localTech } from './localTech'
import {
  buildOrbitalDepot,
  leavesGroundReserves,
  dispatchDepotShuttle,
  type OrbitalDepot,
} from './orbitalDepot'
import { staffOrbit, retireOrbit } from './orbitalHabitat'
import { connectOrbit } from './orbitalService'
import { orbitalSite, orbitalDelivery } from './orbitalSites'
import { payOrbitService } from './orbitalOperator'
import { orbitAccess } from './orbitalAccess'
import { combine } from './shipCosts'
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
  return x && jobFields.state(x) === '稼働' && !x.arrears && x.reserves > 0 ? x : undefined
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

type RunPlan = {
  fee: number
  margin: number
  surplus: number
  idle: number
  jobs: number
  wage: number
  supply: boolean
  expand: boolean
  target: number
  add: boolean
  hardware: number
  water: number
  food: number
  retire: boolean
}
function market(p: Base, active: boolean) {
  return [0, 1, 2, 3, 4]
    .map((i) => (p.plant ? price(p, i) : 0))
    .concat(
      p.labor?.reference ?? 0.15,
      p.housing?.rent ?? 0,
      p.housing?.vacant ?? 0,
      p.grid?.fuel ?? 0,
      p.grid?.au ?? 1,
      active ? (customer(p)?.reserves ?? 0) : 0,
    )
}

function available(w: World, d: OrbitalDepot, p: Base) {
  return (
    !!(d.project ?? w.factions[d.ownerId]?.budget) &&
    !!p.plant &&
    p.ownerId === d.ownerId &&
    p.status !== 'abandoned' &&
    p.status !== 'evacuating' &&
    !p.blockade &&
    orbitAccess(w, d, p.ownerId)
  )
}

function runColonies(w: World, depots: OrbitalDepot[]) {
  const live = engine?.world
  if (!live || !depots.length) return
  // Plans depend on the customer and the project's own reserve only.
  // Apply charters and actual cross-project payments in the original order.
  const plans = live.ledger(90, 40 * depots.length, (data) => {
    let i = 0
    for (const d of depots) {
      const p = w.bases[d.builderId],
        a = d.colony!,
        h = d.habitat
      const active = available(w, d, p)
      data.set(
        [
          ...market(p, active),
          Number(active),
          a.residents,
          h?.people ?? 0,
          p.orbitalLink?.gridFuel ?? a.metered,
          a.metered,
          w.day - a.since,
          a.construction ?? 0,
          a.trialNet ?? 0,
          a.surplus,
          a.idle,
          a.modules,
          Number(!!d.flight),
          Number(!!d.project),
          d.project?.reserves ?? 0,
          d.project?.target ?? 0,
          h?.arrears ?? 0,
          Number(!!(p.plots && p.population && !p.unmanned)),
        ],
        i,
      )
      i += 40
    }
  })
  for (let k = 0; k < depots.length; k++) {
    const i = k * 40
    operate(w, depots[k], {
      fee: plans[i + 28],
      margin: plans[i + 29],
      surplus: plans[i + 19],
      idle: plans[i + 20],
      jobs: plans[i + 30],
      wage: plans[i + 31],
      supply: !!plans[i + 32],
      expand: !!plans[i + 33],
      target: plans[i + 34],
      add: !!plans[i + 35],
      hardware: plans[i + 36],
      water: plans[i + 37],
      food: plans[i + 38],
      retire: !!plans[i + 39],
    })
  }
}

// One project per country and planetary system. Compare local demand
// against 60 closings of capital recovery, never a scripted year.
export function planColonies(w: World) {
  const live = engine?.world
  const depots: OrbitalDepot[] = []
  const occupied = new Set<string>()
  for (const d of Object.values(w.orbitalDepots ?? {})) {
    if (!d.retired) occupied.add(d.ownerId + '/' + systemOf(d.bodyId))
    if (d.colony && !d.retired) {
      if (!live) operate(w, d)
      else if (w.bases[d.builderId]) depots.push(d)
    }
  }
  runColonies(w, depots)
  if (live) return planSites(w, occupied)
  const bids = new Map<
    string,
    { p: Base; net: number; cost: number; run: number }
  >()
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
      customer(p)!.reserves < income ||
      !leavesGroundReserves(p, combine(kit, delivery.cost))
    )
      continue
    if (net <= (bids.get(key)?.net ?? 0)) continue
    if (!canFund(w, p, cost, run)) continue
    bids.set(key, { p, net, cost, run })
  }
  for (const { p, cost, run } of bids.values()) {
    const budget = w.factions[p.ownerId].budget!
    const cash = budget.reserves,
      fuel = p.stock.fuel
    const bid = canFund(w, p, cost, run)
    if (!bid) continue
    const d = buildOrbitalDepot(w, p, bid.funding)
    if (!d) continue
    startColony(
      w,
      p,
      d,
      d.project?.construction ?? cash - budget.reserves,
      fuel - p.stock.fuel,
    )
  }
}
function startColony(
  w: World,
  p: Base,
  d: OrbitalDepot,
  construction: number,
  propellant: number,
) {
  d.colony = {
    since: w.day,
    construction,
    modules: 0,
    residents: 0,
    peak: 0,
    expansions: 0,
    contractions: 0,
    idle: 0,
    surplus: 0,
    sales: 0,
    outlay: construction,
    lifts: 1,
    propellant,
    metered: 0,
    lastMargin: 0,
  }
  announce(w, p, '建設を開始')
}

function planSites(w: World, occupied: Set<string>) {
  const live = engine!.world!
  const sites: {
    p: Base
    f: World['factions'][string]
    buyer: NonNullable<Base['businesses']>[string]
    key: string
  }[] = []
  for (const id in w.bases) {
    const p = w.bases[id],
      f = w.factions[p.ownerId],
      buyer = p.businesses?.太陽光パネル群
    if (!f?.budget || !p.plant || !p.grid || !buyer) continue
    const site = orbitalSite(p.bodyId)
    if (!site) continue
    sites.push({ p, f, buyer, key: p.ownerId + '/' + site.system })
  }
  if (!sites.length) return
  const qualified = live.ledger(205, 18 * sites.length, (data) => {
    let i = 0
    for (const { p, f, buyer, key } of sites) {
      data.set(
        [
          Number(!!f.mergedInto),
          f.tech.life,
          f.tech.shipbuilding,
          f.tech.energy,
          p.population,
          Number(!!p.unmanned),
          Number(!!p.ring),
          Number(p.kind === 'station'),
          Number(p.status === 'abandoned' || p.status === 'evacuating'),
          Number(!!w.orbitalDepots?.[p.id]),
          Number(canExport(w, p)),
          localTech(p, f).life,
          Number(occupied.has(key)),
          Number(jobFields.state(buyer) === '稼働'),
          Number(!!buyer.arrears),
          buyer.reserves,
          p.grid!.fuel,
        ],
        i,
      )
      i += 18
    }
  })
  const offers: ColonyOffer[] = []
  for (const [i, { p, key }] of sites.entries()) {
    if (!qualified[i * 18 + 17]) continue
    const kit = { ...empty(), metal: 102, energy: 4 }
    const delivery = orbitalDelivery(w, p, p.bodyId, kit)
    if (delivery) offers.push({ p, key, kit, delivery })
  }
  if (!offers.length) return
  const rows = live.ledger(89, 34 * offers.length, (data) => {
    let i = 0
    for (const { p, kit, delivery } of offers) {
      data.set(market(p, true), i)
      i += 11
      for (const goods of [kit, delivery.cost, p.stock, p.reserves])
        for (const r of resources) data[i++] = goods[r]
      i += 3
    }
  })

  const profitable = []
  for (const [j, offer] of offers.entries()) {
    const i = j * 34 + 31
    if (rows[i + 2] > 0)
      profitable.push({
        ...offer,
        cost: rows[i],
        run: rows[i + 1],
        net: rows[i + 2],
      })
  }
  if (!profitable.length) return
  for (const { p, d, construction, propellant } of fundColonies(
    w,
    profitable,
  )) {
    const depots: Record<string, OrbitalDepot> = (w.orbitalDepots ??= {})
    depots[p.id] = d
    startColony(w, p, d, construction, propellant)
  }
}

function canFund(w: World, p: Base, cost: number, run: number) {
  const budget = w.factions[p.ownerId].budget!
  // Cash for the first consolidated supply flight as well as a year of operation.
  const initial = { ...empty(), metal: 20, energy: 10, water: 2.4, food: 1.2 }
  const route =
    w.companies &&
    w.orbitCompanies !== false &&
    orbitalDelivery(w, p, p.bodyId, initial)
  if (route) {
    const reserve = 12 * run + value(p, combine(initial, route.cost))
    const capital = cost + reserve
    const funding = orbitFunding(w, p.ownerId, capital, reserve)
    if (funding) {
      const units = Object.values(funding.companies).reduce(
        (sum, n) => sum + n,
        0,
      )
      if (budget.reserves >= (capital * (100 - units)) / 100) return { funding }
    }
  }
  if (budget.reserves >= cost + 12 * run) return { funding: undefined }
}

function operate(w: World, d: OrbitalDepot, plan?: RunPlan) {
  const p = w.bases[d.builderId],
    a = d.colony!,
    budget = d.project ?? w.factions[d.ownerId]?.budget
  if (!p) return
  const old = a.residents
  const h = d.habitat
  const people = h?.people ?? 0
  const active = available(w, d, p)
  const buyer = active ? customer(p) : undefined
  const link = p.orbitalLink
  const delta = !plan && link ? Math.max(0, link.gridFuel - a.metered) : 0
  if (link) a.metered = link.gridFuel
  const recovery =
    !plan && w.day - a.since <= 60 * 30 ? (a.construction ?? 0) / 60 : 0
  const run = !plan && active ? monthly(p, old) : 0
  const fee = plan
    ? plan.fee
    : buyer
      ? Math.min(buyer.reserves * 0.1, tariff(p, delta, run, recovery))
      : 0
  let serviceFee = 0
  if (buyer && fee > 0) {
    serviceFee = payOrbitService(w, d, fee, buyer)
    branchFacts.setProfit(buyer, branchFacts.profit(buyer) - fee)
    branchFacts.setCost(buyer, (branchFacts.cost(buyer) ?? 0) + fee)
    a.sales += fee
  }

  let supply: boolean
  if (plan) {
    a.lastMargin = plan.margin
    a.trialNet = 0
    a.surplus = plan.surplus
    a.idle = plan.idle
    supply = plan.supply
  } else {
    a.lastMargin = active
      ? fee - serviceFee + (a.trialNet ?? 0) - run - recovery
      : 0
    a.trialNet = 0
    a.surplus = old && a.lastMargin > 0 ? a.surplus + a.lastMargin : 0
    const viable =
      active &&
      (!d.project ||
        people ||
        d.flight ||
        d.project.reserves >= monthly(p, complement)) &&
      buyer &&
      !h?.arrears &&
      forecast(p) > monthly(p, complement)
    supply = !!viable && !d.flight
    if (!viable || (old && a.lastMargin < 0) || (old && people < old)) a.idle++
    else a.idle = 0
  }
  if (h && a.idle >= 2)
    h.offer.jobs = plan?.jobs ?? Math.max(0, people - complement)
  if (h && !a.idle) {
    h.offer.jobs = people
    h.offer.wage = (plan?.wage ?? wages(p)) + h.offer.rent
  }
  if ((plan?.retire ?? (!people && a.idle >= 6)) && retireOrbit(w, p)) {
    if (link) connectOrbit(p, 0, 0)
    announce(w, p, '操業を終了し在庫を回収')
    return
  }
  if (supply && budget && !a.idle) {
    const expand = plan
      ? plan.expand
      : !people ||
        (a.surplus > monthly(p, people) * 3 && people < maxModules * complement)
    const target = plan
      ? plan.target
      : expand
        ? Math.min(maxModules * complement, people + complement)
        : people
    const add = plan?.add ?? target > a.modules * complement
    // Buy one panel and control package per new module in addition to the ring.
    const hardware = plan?.hardware ?? (add ? 5 : 0)
    if (expand && d.stock.metal >= hardware) {
      d.stock.metal -= hardware
      if (
        staffOrbit(w, p, {
          jobs: target,
          wage: (plan?.wage ?? wages(p)) + 0.05,
          rent: 0.05,
        })
      ) {
        if (add) a.modules++
        a.surplus = 0
      } else d.stock.metal += hardware
    }
    // Consolidate up to four periods of provisions on one local flight.
    const water = plan?.water ?? 0.24 * target,
      food = plan?.food ?? 0.12 * target
    const cargo = {
      ...empty(),
      metal: Math.max(0, 20 - d.stock.metal),
      energy: Math.max(0, 10 - d.stock.energy),
      water: Math.max(0, water - d.stock.water),
      food: Math.max(0, food - d.stock.food),
    }
    if (
      (d.stock.metal < 15 && expand) ||
      d.stock.metal < 3 ||
      d.stock.energy < 4 ||
      d.stock.water < water / 2 ||
      d.stock.food < food / 2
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
