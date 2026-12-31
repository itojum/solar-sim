import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import type { Route } from '../orbit'
import { orbitalRadius } from '../orbit/kepler'
import { boost } from '../orbit/drive'
import { resources } from './core'
import { methodTech } from './methods'
import { engineLimit, hold } from './depot'
import { available, moorings } from './haul'
import { hulls, type ParkedHull } from './freighter'
import { shipyardLevel, yardPotential, shipParts } from './industry'
import { marketPrices } from './market'
import { products } from './products'
import { orbitalCrew } from './orbitalService'
import { escapeSpeed } from './shipCosts'
import { transfer } from './logistics'
import { turnAway } from './yardBusiness'
import { shipGroups, shipIds } from './shipIds'
import { yardCapacity, type IncomingHulls } from './shipyard'
import type { Base, World, Goods } from './types'

type Size = { mass: number; volume: number }
type Live = ReturnType<typeof liveWorld>
type Trip = { stress: number; minimumDV: number }
const classes = hulls.flatMap((h) => [h.level, h.maxMass, h.maxVolume, h.dry])

function inventory(w: World, b: Base) {
  const prices = marketPrices(w, b.bodyId)
  return [
    ...resources.map((r) => b.stock[r]),
    b.reserves.metal,
    b.reserves.fuel,
    ...resources.map((r, i) => b.plant?.unitCost?.[i] ?? prices[r]),
  ]
}

function yard(w: World, b: Base) {
  const tech = methodTech(b, '造船所', w.factions[b.ownerId])
  return [
    shipyardLevel(b),
    tech.shipbuilding ?? 1,
    tech.propulsion,
    engineLimit(tech.propulsion),
    tech.energy ?? 1,
    +(b.bodyId === 'moon'),
    orbitalCrew(b),
    yardCapacity(b, w.day),
    b.shipOrders?.length ?? 0,
    +!!b.plant,
    ...inventory(w, b),
    ...shipParts.map((_, j) => b.dockParts?.[j] ?? 0),
    ...shipParts.map((i) => b.plant?.stock[i] ?? 0),
    ...shipParts.map((i) => b.plant?.used[i] ?? 0),
    ...shipParts.map((i) => b.plant?.unitCost?.[i] ?? products[i].price),
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ]
}

function postStock(b: Base, d: Float64Array, k: number) {
  for (const [i, r] of resources.entries()) b.stock[r] = d[k + i]
}

// The dock ledger uses the same 50 words for a refit and a new hull.
function postYard(b: Base, d: Float64Array, k: number, refit: boolean) {
  postStock(b, d, k + 10)
  for (const [j, id] of shipParts.entries()) {
    if (b.dockParts) b.dockParts[j] = d[k + 22 + j]
    b.plant!.stock[id] = d[k + 26 + j]
    b.plant!.used[id] = d[k + 30 + j]
  }
  if (!refit && b.orbitalLink) b.orbitalLink.hullMetal += d[k + 49]
  const [water, metal, energy, food, fuel] = d.subarray(k + 38, k + 43)
  const cost: Goods = refit
    ? { water, metal, energy, food, fuel }
    : { water, metal, energy, fuel, food }
  const parts: [number, number, number, number] = [
    d[k + 43],
    d[k + 44],
    d[k + 45],
    d[k + 46],
  ]
  return { cost, parts, days: d[k + 47], priceCr: d[k + 48] }
}
function writeHull(rows: number[], b: Base, h: ParkedHull, engine: number) {
  const u = h.usage
  rows.push(
    h.maxMass,
    h.maxVolume,
    h.hullMass,
    u?.wear ?? 0,
    u?.days ?? 0,
    u?.dv ?? 0,
    u?.buildTech ?? 1,
    +!!u,
    h.engine ?? 1,
    engineLimit(h.engine ?? 1),
    +available(b, h),
    engineLimit(h.engine ?? engine),
  )
}

export function surveyHulls(
  live: Live,
  w: World,
  b: Base,
  size: Size,
  sites: readonly Base[],
  route?: Route,
  back?: Route,
  incoming?: IncomingHulls,
  ahead = false,
  refit?: Trip,
) {
  const tech = w.factions[b.ownerId].tech
  const rows = [
    w.day,
    b.hails?.day === w.day ? b.hails.count : 0,
    +ahead,
    size.mass,
    size.volume,
    +!!route,
    +!!route?.cruise,
    route ? route.arrive - route.depart : 0,
    route?.dv ?? 0,
    back ? back.arrive - back.depart : 0,
    back?.dv ?? 0,
    b.maintenancePaid ?? 1,
    tech.navigation ?? 1,
    tech.shipbuilding ?? 1,
    moorings(b),
    +!!b.shipOrders?.some((o) => o.service),
    b.parked?.length ?? 0,
    0,
    0,
    +!!refit,
    refit?.minimumDV ?? 0,
    refit?.stress ?? 0,
    0,
    0,
    0,
    0,
  ]
  if ((refit || route) && b.parked?.length && b.plant) rows.push(...yard(w, b))
  else {
    rows.length = 76
    rows.fill(0, 26)
  }
  for (const h of b.parked ?? []) writeHull(rows, b, h, tech.propulsion)
  if (!refit && !ahead) {
    const fleet = incoming ? incoming.get(b.id) : w.ships
    if (fleet) {
      const groups = incoming ? undefined : shipGroups(w)
      const ids = incoming
        ? Object.keys(fleet)
        : groups
          ? (groups.hulls.get(b.id) ?? [])
          : shipIds(w)
      for (const id of ids) {
        const s = fleet[id]
        if (!s) continue
        if (s.delivery && s.targetId === b.id) rows.push(1, 0, 0, 0)
        else if (
          s.freighter?.home === b.id &&
          s.ownerId === b.ownerId &&
          s.returnRoute
        )
          rows.push(
            0,
            s.returnRoute.arrive,
            s.freighter.maxMass,
            s.freighter.maxVolume,
          )
        else continue
        rows[17]++
      }
    }
    for (const site of sites)
      for (const order of site.shipOrders ?? []) {
        if (order.targetId !== b.id || order.buyer !== b.ownerId) continue
        rows.push(+!!site.shipOrders!.some((o) => o.service))
        rows[18]++
      }
  }
  const d = live.ledger(226, rows.length, (d) => d.set(rows))
  if (!refit) {
    if (b.hails?.day !== w.day) b.hails = { day: w.day, count: 0 }
    b.hails.count = d[1]
  }
  switch (d[22]) {
    case 0:
      return false
    case 1:
      return hold(b, w.day, '配備船の到着待ち')
    case 2:
      return hold(b, w.day, '建造待ち')
    case 3:
      return hold(b, w.day, '整備待ち')
    case 4:
      return {
        minimumDV: d[20],
        stress: d[21],
        obsolete: b.parked?.[d[23]],
        limit: rows[14],
        count: rows[16],
      }
    default: {
      const upgrade = d[22] === 6
      const [hull] = b.parked!.splice(d[24], 1)
      const { cost, parts, days, priceCr } = postYard(b, d, 26, true)
      ;(b.shipOrders ??= []).push({
        service: upgrade ? '機関換装' : '大規模整備',
        targetEngine: d[25],
        hull,
        buyer: b.ownerId,
        targetId: b.id,
        started: w.day,
        days,
        progress: 0,
        cost,
        parts,
        priceCr,
      })
      hold(b, w.day, upgrade ? '機関換装中' : '整備待ち')
      return true
    }
  }
}

export function suppliers(
  live: Live,
  w: World,
  port: Base,
  size: Size,
  minimumDV: number,
  sites: readonly Base[],
  allowed: (w: World, a: Base, b: Base) => boolean,
) {
  const rows = [
    size.mass,
    size.volume,
    minimumDV,
    orbitalRadius(port.bodyId),
    -1,
    -1,
    -1,
    -1,
  ]
  const ports: { b: Base; offset: number }[] = []
  for (const b of sites) {
    if (
      b === port ||
      b.blockade ||
      b.status === 'abandoned' ||
      b.status === 'evacuating'
    )
      continue
    const closed =
      b.ownerId === port.ownerId && jobFields.state(b.businesses?.造船所) === '閉鎖'
    const parked = b.parked?.length ?? 0,
      potential = yardPotential(b)
    if (!closed && parked < 2 && !potential) continue
    ports.push({ b, offset: rows.length })
    rows.push(
      +(b.ownerId === port.ownerId),
      +closed,
      +allowed(w, b, port),
      orbitalRadius(b.bodyId),
      potential,
      b.facilities[5]?.level ?? 0,
      b.shipOrders?.length ?? 0,
      parked,
      -1,
    )
    for (const h of b.parked ?? []) writeHull(rows, b, h, 1)
  }
  const bids: { b: Base; h?: ParkedHull }[] = []
  if (!ports.length) return { bids, closed: undefined }
  const d = live.ledger(227, rows.length, (d) => d.set(rows))
  for (let j = 5; j < 8 && d[j] >= 0; j++) {
    const { b, offset } = ports[d[j]]
    bids.push({ b, h: b.parked?.[d[offset + 8]] })
  }
  return { bids, closed: ports[d[4]]?.b }
}

export function orderHull(
  live: Live,
  w: World,
  b: Base,
  target: Base,
  size: Size,
  stress: number,
  minimumDV: number,
  gain?: number,
  prospect = false,
) {
  const buyer = w.factions[target.ownerId],
    seller = w.factions[b.ownerId]
  const rows = [
    size.mass,
    size.volume,
    stress,
    minimumDV,
    gain ?? Infinity,
    target.maintenancePaid ?? 1,
    buyer.tech.navigation ?? 1,
    +(buyer !== seller),
    seller.budget ? (buyer.budget?.reserves ?? -Infinity) : -Infinity,
    +prospect,
    0,
    0,
    0,
    0,
    ...yard(w, b),
    ...classes,
  ]
  const d = live.ledger(228, rows.length, (d) => d.set(rows))
  if (d[10] === 1) turnAway(b)
  if (d[10] === 3)
    b.yardActivity!.prospect = { day: w.day, asset: d[62], months: d[13] }
  if (d[10] !== 2) return false
  // The route solver can grow Wasm memory. Keep a committed quote only
  // when the buyer can actually take delivery from another port.
  const out = b === target ? d : d.slice()
  if (b !== target && !transfer(w, b.bodyId, target.bodyId, buyer)) return false
  const { cost, parts, priceCr, days } = postYard(b, out, 14, false)
  const { className, maxMass, maxVolume } = hulls[out[11]]
  const hull: ParkedHull = {
    engine: out[16],
    originYard: b.id,
    builder: b.ownerId,
    acquisition: 'built',
    ownerId: b.ownerId,
    bodyId: b.bodyId,
    home: b.id,
    className,
    maxMass,
    maxVolume,
    hullMass: out[12],
    assetCr: priceCr,
    built: w.day,
    hullId: 'H-' + w.serial++,
    voyage: 0,
    usage: { buildTech: out[15], dv: 0, wear: 0, days: 0, maintenanceCr: 0 },
  }
  ;(b.shipOrders ??= []).push({
    hull,
    buyer: target.ownerId,
    targetId: target.id,
    started: w.day,
    days,
    progress: 0,
    cost,
    parts,
    priceCr,
  })
  return true
}

export function ferryQuote(
  live: Live,
  w: World,
  from: Base,
  to: Base,
  h: ParkedHull,
  route: Route,
  stress: number,
) {
  const buyer = w.factions[to.ownerId],
    seller = w.factions[from.ownerId],
    u = h.usage,
    engine = h.engine ?? buyer.tech.propulsion
  const lift = from.ring ? 0 : escapeSpeed(route.from)
  const rows = [
    route.depart,
    route.arrive,
    route.dv,
    u?.buildTech ?? 1,
    u?.wear ?? 0,
    from.maintenancePaid ?? 1,
    buyer.tech.navigation ?? 1,
    to.maintenancePaid ?? 1,
    stress,
    h.hullMass,
    buyer.tech.energy ?? 1,
    route.from === route.to ? 0.55 * lift : lift,
    boost[engine - 1].exhaust,
    h.assetCr,
    +(buyer !== seller),
    buyer.budget?.reserves ?? NaN,
    seller.budget?.reserves ?? NaN,
    buyer.settlementBill ?? 0,
    seller.yardReceipts ?? 0,
    u?.days ?? 0,
    u?.dv ?? 0,
    u?.maintenanceCr ?? 0,
    marketPrices(w, from.bodyId).metal,
    engineLimit(engine),
    ...inventory(w, from),
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ]
  const d = live.ledger(229, rows.length, (d) => d.set(rows))
  if (!d[42]) return
  if (buyer !== seller) {
    buyer.budget!.reserves = d[15]
    seller.budget!.reserves = d[16]
    buyer.settlementBill = d[17]
    seller.yardReceipts = d[18]
  }
  postStock(from, d, 24)
  return {
    cost: {
      metal: d[37],
      fuel: d[40],
      water: d[36],
      energy: d[38],
      food: d[39],
    },
    priceCr: d[41],
    assetCr: d[13],
    dvLeft: d[23],
    usage: {
      ...(u ?? { buildTech: 1 }),
      days: d[19],
      dv: d[20],
      wear: d[4],
      maintenanceCr: d[21],
    },
  }
}
