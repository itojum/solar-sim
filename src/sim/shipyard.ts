import { surveyHulls, suppliers, orderHull, ferryQuote } from './shipSupplyWasm'
import { engine as wasm } from '../wasm/engine'
import { recoveredMetal } from './orbitalService'
import { baseIndex, regionKey } from './baseIndex'
import { addShip, layOutShip, shipGroups, shipIds } from './shipIds'
import { methodTech } from './methods'
import { engineLimit, onboard, hold } from './depot'
import type { Route } from '../orbit'
import { empty, resources, dvLimit, record } from './core'
import {
  loadRatio,
  hulls,
  newFreighter,
  wearForLeg,
  servicePlan,
  type ParkedHull,
} from './freighter'
import {
  available,
  berth,
  canServe,
  retireSpent,
  recycleHull,
  moorings,
} from './haul'
import { shipyardLevel, yardPotential, hullParts, shipParts } from './industry'
import { hasParts, takeParts } from './dockParts'
import { quoteYard, turnAway, yardWork } from './yardBusiness'
import { transfer } from './logistics'
import { marketPrices } from './market'
import { products } from './products'
import { canLoad, costForLeg, load } from './shipCosts'
import { separation } from './strategy'
import { tariffAllowed } from './tariff'
import type { Base, Goods, Ship, World } from './types'

type Size = { mass: number; volume: number }
export { hullParts, shipParts } from './industry'
export type HullDelivery = {
  hull: ParkedHull
  buyer: string
  priceCr: number
}
export type ShipOrder = HullDelivery & {
  service?: '機関換装' | '大規模整備'
  targetEngine?: number
  targetId: string
  started: number
  stoppedSince?: number
  days: number
  progress: number
  cost: Goods
  parts: ReturnType<typeof hullParts>
}

// Freighters that can be on the slips at once. A special mission takes one.
export function yardCapacity(port: Base, day?: number) {
  if (!(shipyardLevel(port) > 0)) return 0
  const mission = day !== undefined && (port.buildUntil ?? 0) > day ? 1 : 0
  return port.facilities[5].level - mission
}
const baseDays = (mass: number) => 14 + 8 * Math.sqrt(mass)
export function yardDays(port: Base, mass: number) {
  return Math.ceil(baseDays(mass) / Math.max(0.1, shipyardLevel(port)))
}
export function canBuild(port: Base, mass: number) {
  if (
    !(mass > 0) ||
    !Number.isFinite(mass) ||
    !port.plant ||
    (port.shipOrders?.length ?? 0) >= yardCapacity(port)
  )
    return false
  return hasParts(port, mass)
}
function ready(port: Base) {
  return (
    !port.blockade &&
    port.status !== 'abandoned' &&
    port.status !== 'evacuating'
  )
}
function value(w: World, b: Base, cost: Goods) {
  const prices = marketPrices(w, b.bodyId)
  let total = 0
  for (let i = 0; i < resources.length; i++) {
    const r = resources[i]
    total += cost[r] * (b.plant?.unitCost?.[i] ?? prices[r])
  }
  return total
}
function design(w: World, yard: Base, size: Size) {
  const owner = w.factions[yard.ownerId]
  const f = { tech: methodTech(yard, '造船所', owner) }
  const tech = f.tech.shipbuilding ?? 1
  if (!hulls.some((h) => h.level <= tech && loadRatio(size, h) <= 1 + 1e-10))
    return
  const { className, maxMass, maxVolume, hullMass } = newFreighter(
    f,
    yard.id,
    size,
  )
  const factor =
    1 - shipyardLevel(yard) * (yard.bodyId === 'moon' ? 0.065 : 0.045)
  const cost: Goods = {
    water: 0.006 * hullMass,
    metal: hullMass * factor,
    energy: 0.6 * hullMass * factor * (1 - 0.09 * ((f.tech.energy ?? 1) - 1)),
    fuel: 0,
    food: 0,
  }
  const recovered = yard.orbitalLink ? recoveredMetal(yard, cost.metal) : 0
  cost.metal -= recovered
  const parts = hullParts(hullMass)
  let assetCr = value(w, yard, cost)
  for (let i = 0; i < parts.length; i++) {
    const id = shipParts[i]
    assetCr += parts[i] * (yard.plant?.unitCost?.[id] ?? products[id].price)
  }
  const hull: ParkedHull = {
    engine: f.tech.propulsion,
    originYard: yard.id,
    builder: yard.ownerId,
    acquisition: 'built',
    ownerId: yard.ownerId,
    bodyId: yard.bodyId,
    home: yard.id,
    className,
    maxMass,
    maxVolume,
    hullMass,
    assetCr,
    built: w.day,
    hullId: '',
    voyage: 0,
    usage: { buildTech: tech, dv: 0, wear: 0, days: 0, maintenanceCr: 0 },
  }
  return { cost, parts, hull, recovered }
}

// Two civilian hulls at each founding yard predate the simulation. They never
// enter newly founded colonies or appear on save restoration.
export function seedFreighters(w: World) {
  for (const id in w.bases) {
    const port = w.bases[id]
    if (
      port.kind !== 'city' ||
      port.bodyId !== 'earth' ||
      !port.facilities[5]?.level ||
      port.parked
    )
      continue
    const pair: ParkedHull[] = []
    for (let i = 0; i < 2; i++) {
      const h = design(w, port, { mass: 480, volume: 660 })!.hull
      h.acquisition = 'initial'
      h.hullId = 'H-' + id + '-' + i
      pair.push(h)
    }
    port.parked = pair
  }
}
function allowed(w: World, from: Base, to: Base) {
  return (
    ready(from) &&
    ready(to) &&
    tariffAllowed(w, from.ownerId, to.ownerId, shipParts)
  )
}

// Title passes at the yard. The buyer funds the actual repositioning leg,
// bears voyage risk and cannot use the ship before its arrival. Domestic
// reallocations move no treasury cash; assembly and flight still cost goods.
function ferry(w: World, from: Base, to: Base, h: ParkedHull, stress = 0) {
  if (from === to || !allowed(w, from, to) || !available(from, h)) return false
  const buyer = w.factions[to.ownerId],
    seller = w.factions[from.ownerId]
  const vessel = onboard(buyer, h.engine)
  const route = transfer(w, from.bodyId, to.bodyId, vessel)
  if (!route) return false
  const quote = wasm?.world
    ? ferryQuote(wasm.world, w, from, to, h, route, stress)
    : ferryTS(w, from, to, h, route, stress)
  if (!quote) return false
  const { cost, priceCr, assetCr, usage, dvLeft } = quote
  const id = 's' + w.serial++
  const hull: ParkedHull = {
    ...h,
    acquisition: buyer === seller ? 'transfer' : 'purchase',
    ownerId: buyer.id,
    home: to.id,
    bodyId: to.bodyId,
    assetCr,
    usage,
  }
  const ship = layOutShip({
    id,
    name: h.className + '「' + h.hullId + '」',
    kind: 'cargo',
    ownerId: buyer.id,
    bodyId: from.bodyId,
    originId: from.id,
    targetId: to.id,
    route,
    trade: true,
    cargo: empty(),
    cost,
    passengers: 0,
    strength: 0,
    engine: vessel.tech.propulsion,
    dvLeft,
    purpose: buyer === seller ? '配備のため回航' : '購入船を回航',
    delivery: { hull, buyer: buyer.id, priceCr },
  })
  addShip(w, ship)
  record(
    w,
    'launch',
    buyer.name +
      'が' +
      from.name +
      'から' +
      to.name +
      'へ' +
      h.className +
      'を回航',
    [buyer.id, from.id, to.id, id],
    from.bodyId,
  )
  return ship
}

function ferryTS(
  w: World,
  from: Base,
  to: Base,
  h: ParkedHull,
  route: Route,
  stress: number,
) {
  const buyer = w.factions[to.ownerId],
    seller = w.factions[from.ownerId]
  const vessel = onboard(buyer, h.engine)
  const u = h.usage ?? {
    buildTech: 1,
    days: 0,
    dv: 0,
    wear: 0,
    maintenanceCr: 0,
  }
  const service = servicePlan(
    u.buildTech,
    u.wear,
    from.maintenancePaid ?? 1,
    buyer.tech.navigation,
  )
  const wear = wearForLeg(route, service.wearRate)
  if (
    u.wear + wear >= 1 ||
    (stress &&
      !canServe(
        to,
        buyer,
        { ...h, usage: { ...u, wear: u.wear + wear } },
        stress,
      ))
  )
    return false
  const cost = costForLeg(vessel, route, 'cargo', {
    port: from,
    hullMass: h.hullMass,
    reused: true,
    upkeep: service.factor,
  })
  if (!canLoad(from, empty(), cost, 0.12)) return false
  const expense = value(w, from, cost)
  const priceCr =
    buyer === seller ? 0 : h.assetCr * (1 - u.wear) * 1.08 + expense
  if (buyer !== seller) {
    if (!buyer.budget || !seller.budget || buyer.budget.reserves < priceCr)
      return false
    buyer.budget.reserves -= priceCr
    seller.budget.reserves += priceCr
    // Cash moves now. Include both sides in the next fiscal closing once.
    buyer.settlementBill = (buyer.settlementBill ?? 0) + priceCr
    seller.yardReceipts = (seller.yardReceipts ?? 0) + priceCr
  }
  load(from, empty(), cost)
  return {
    cost,
    priceCr,
    dvLeft: dvLimit(vessel) - route.dv,
    assetCr: priceCr || h.assetCr + expense,
    usage: {
      ...u,
      days: u.days + route.arrive - route.depart,
      dv: u.dv + route.dv,
      wear: u.wear + wear,
      maintenanceCr:
        u.maintenanceCr + cost.metal * marketPrices(w, from.bodyId).metal,
    },
  }
}

export function receiveHull(w: World, s: Ship) {
  const d = s.delivery,
    target = w.bases[s.targetId!]
  if (!d || !s.route || s.route.arrive > w.day || w.ships[s.id] !== s) return
  if (
    target?.blockade &&
    target.ownerId === d.buyer &&
    target.status !== 'abandoned'
  )
    return
  if (
    target &&
    target.ownerId === d.buyer &&
    target.bodyId === s.route.to &&
    ready(target)
  )
    berth(w, target, d.hull)
  else
    record(
      w,
      'crisis',
      s.name + 'の配備先が失われ、船体を退役',
      [d.buyer, s.id],
      s.route.to,
    )
  delete w.ships[s.id]
}

function canEarn(
  w: World,
  target: Base,
  hull: ParkedHull,
  stress: number,
  minDV: number,
  gain?: number,
) {
  if (engineLimit(hull.engine ?? 1) < minDV) return false
  // Nobody lays down a hull that this trade would not pay for. Half of the
  // margin is left for fuel, crew and the months without cargo.
  if (gain !== undefined && stress > 0) {
    const { wearRate } = servicePlan(hull.usage!.buildTech, 0, 1, 1)
    if ((0.5 * gain) / (stress * wearRate) < hull.assetCr) return false
  }
  return canServe(target, w.factions[target.ownerId], hull, stress)
}

function startBuild(
  w: World,
  b: Base,
  target: Base,
  size: Size,
  stress: number,
  minDV: number,
  gain?: number,
) {
  if (!allowed(w, b, target) || !quoteYard(w, b)) return false
  if (wasm?.world)
    return orderHull(wasm.world, w, b, target, size, stress, minDV, gain)
  if ((b.shipOrders?.length ?? 0) >= yardCapacity(b, w.day)) {
    turnAway(b)
    return false
  }
  const designPlan = design(w, b, size)
  if (!designPlan) return false
  const { cost, hull, parts } = designPlan
  if (!canEarn(w, target, hull, stress, minDV, gain)) return false
  if (!canBuild(b, hull.hullMass) || !canLoad(b, empty(), cost, 0.15))
    return false
  if (b.ownerId !== target.ownerId) {
    const budget = w.factions[target.ownerId].budget
    if (
      !w.factions[b.ownerId].budget ||
      !budget ||
      budget.reserves < hull.assetCr * 1.08
    )
      return false
  }
  if (
    b !== target &&
    !transfer(w, b.bodyId, target.bodyId, w.factions[target.ownerId])
  )
    return false
  const days = yardDays(b, hull.hullMass)
  takeParts(b, hull.hullMass)
  load(b, empty(), cost)
  if (b.orbitalLink) b.orbitalLink.hullMetal += designPlan.recovered
  hull.hullId = 'H-' + w.serial++
  ;(b.shipOrders ??= []).push({
    hull,
    buyer: target.ownerId,
    targetId: target.id,
    started: w.day,
    days,
    progress: 0,
    cost,
    parts,
    priceCr: hull.assetCr,
  })
  return true
}

function busyReason(port: Base) {
  return port.shipOrders?.some((o) => o.service) ? '整備待ち' : '建造待ち'
}

function returnsSoon(s: Ship, day: number) {
  return s.returnRoute && s.returnRoute.arrive <= day + 30
}

// Built during the market's manifest scan, valid only until dispatch ends.
// Keep the ships themselves so each hail can check the actual cargo size.
export type IncomingHulls = Map<string, World['ships']>

export function trackHull(incoming: IncomingHulls, s: Ship, day: number) {
  const port = s.delivery
    ? s.targetId
    : returnsSoon(s, day)
      ? s.freighter?.home
      : undefined
  if (!port) return
  let ships = incoming.get(port)
  if (!ships) {
    ships = Object.create(null) as World['ships']
    incoming.set(port, ships)
  }
  ships[s.id] = s
}

export function requestFreighter(
  w: World,
  port: Base,
  size: Size,
  route?: Route,
  gain?: number,
  incoming?: IncomingHulls,
  // Future voyages already take account of the port's available fleet.
  ahead = false,
): boolean {
  if (
    !ready(port) ||
    !Number.isFinite(size.mass + size.volume) ||
    size.mass < 0 ||
    size.volume < 0 ||
    !(size.mass + size.volume > 0)
  )
    return false
  retireSpent(w, port)
  const f = w.factions[port.ownerId]
  if (route && route.from !== port.bodyId) return false
  const back =
    route && transfer({ day: route.arrive + 1 }, route.to, route.from, f)
  if (route && !back) return false
  const sites = baseIndex(w).all
  const decision = wasm?.world
    ? surveyHulls(
        wasm.world,
        w,
        port,
        size,
        sites,
        route,
        back ?? undefined,
        incoming,
        ahead,
      )
    : surveyTS(w, port, size, sites, route, back ?? undefined, incoming, ahead)
  if (typeof decision === 'boolean') return decision
  const { stress, minimumDV, count, limit, obsolete } = decision
  // Keep serviceable short-haul vessels until a replacement has actually
  // been funded. A failed request must never consume a hull or its value.
  function committed() {
    hold(port, w.day, '建造・回航待ち')
    if (count === limit && obsolete && port.parked) {
      port.parked.splice(port.parked.indexOf(obsolete), 1)
      if (!port.parked.length) port.parked = undefined
      recycleHull(w, port, obsolete, '老朽船の更新')
    }
    return true
  }
  if (startBuild(w, port, port, size, stress, minimumDV, gain))
    return committed()
  const { closed, bids } = wasm?.world
    ? suppliers(wasm.world, w, port, size, minimumDV, sites, allowed)
    : suppliersTS(w, port, size, minimumDV, sites)
  for (const { b, h } of bids) {
    if (h && b.parked) {
      const delivery = ferry(w, b, port, h, stress)
      if (delivery) {
        if (incoming) trackHull(incoming, delivery, w.day)
        b.parked.splice(b.parked.indexOf(h), 1)
        return committed()
      }
    }
    if (startBuild(w, b, port, size, stress, minimumDV, gain))
      return committed()
  }
  // Only an unserved order can justify a higher parts bid. Store at most
  // one viable design per closed dock, not a backlog of speculative sales.
  if (
    port.kind === 'colony' &&
    port.businesses?.造船所?.state === '閉鎖' &&
    port.yardActivity?.quoted === w.day &&
    port.yardActivity.prospect?.day !== w.day
  ) {
    if (wasm?.world)
      orderHull(wasm.world, w, port, port, size, stress, minimumDV, gain, true)
    else {
      const hull = design(w, port, size)?.hull
      if (hull && canEarn(w, port, hull, stress, minimumDV, gain)) {
        port.yardActivity.prospect = {
          day: w.day,
          asset: hull.assetCr,
          months: Math.ceil(baseDays(hull.hullMass) / 30),
        }
      }
    }
  }
  // A mine without its own slip can also signal demand back to its home yard.
  if (
    closed &&
    port.businesses?.造船所?.state !== '閉鎖' &&
    transfer(w, closed.bodyId, port.bodyId, f)
  )
    quoteYard(w, closed)
  return hold(
    port,
    w.day,
    port.shipOrders?.some((o) => o.service)
      ? '整備待ち'
      : !port.parked?.length
        ? '船不足'
        : !yardCapacity(port)
          ? '造船・改修先なし'
          : '部材または建造枠不足',
  )
}

function surveyTS(
  w: World,
  port: Base,
  size: Size,
  sites: readonly Base[],
  route: Route | undefined,
  back: Route | undefined,
  incoming: IncomingHulls | undefined,
  ahead: boolean,
) {
  const f = w.factions[port.ownerId]
  const minimumDV =
    route && back ? Math.max(route.cruise ? 0 : route.dv, back.dv) : 0
  const stress = route && back ? wearForLeg(route, 1) + wearForLeg(back, 1) : 0
  // Every cargo left on the quay today counts once. Hulls on order or on their
  // way home are set against them before another one is ordered.
  if (port.hails?.day !== w.day) port.hails = { day: w.day, count: 0 }
  // The planner has already set the whole fleet against its needs.
  const hails = ahead ? Infinity : ++port.hails.count
  let count = 0,
    due = 0
  let obsolete: ParkedHull | undefined
  const parked = port.parked
  if (parked) for (let k = 0; k < parked.length; k++) {
    const h = parked[k]
    count++
    const wear = h.usage?.wear ?? 0
    if (
      !ahead &&
      loadRatio(size, h) <= 1 + 1e-10 &&
      engineLimit(h.engine ?? f.tech.propulsion) >= minimumDV &&
      (route ? canServe(port, f, h, stress) : wear < 0.7)
    )
      return false
    if (wear >= 0.7 && (!obsolete || wear > (obsolete.usage?.wear ?? 0)))
      obsolete = h
  }
  if (!ahead) {
    const fleet = incoming ? incoming.get(port.id) : w.ships
    const groups = incoming ? undefined : shipGroups(w)
    const ids = incoming
      ? fleet
        ? Object.keys(fleet)
        : []
      : groups
        ? (groups.hulls.get(port.id) ?? [])
        : shipIds(w)
    for (let k = 0; k < ids.length && due < hails; k++) {
      const s = fleet?.[ids[k]]
      if (!s) continue
      if (s.delivery && s.targetId === port.id) due++
      else if (s.freighter?.home === port.id && s.ownerId === port.ownerId) {
        if (returnsSoon(s, w.day) && loadRatio(size, s.freighter) <= 1 + 1e-10)
          due++
      }
    }
  }
  if (due >= hails) return hold(port, w.day, '配備船の到着待ち')
  if (route && beginOverhaul(w, port, size, minimumDV, stress)) return true
  const limit = moorings(port)
  if (count > limit || (count === limit && !obsolete)) return false
  if (!ahead) for (let k = 0; k < sites.length; k++) {
    const site = sites[k]
    const queue = site.shipOrders
    if (!queue) continue
    for (let j = 0; j < queue.length; j++) {
      const o = queue[j]
      if (o.targetId === port.id && o.buyer === port.ownerId && ++due >= hails)
        return hold(port, w.day, busyReason(site))
    }
  }
  return { stress, minimumDV, count, limit, obsolete }
}

// The base index is replaced on settlements and ownership changes.
// Only distance and nationality determine rank. Never cache which ports
// are open, permitted to sell, or have a free hull or a vacant slip.
const supplierRanks = new WeakMap<readonly Base[], Map<string, Base[]>>()
function supplierOrder(sites: readonly Base[], port: Base) {
  let markets = supplierRanks.get(sites)
  if (!markets) supplierRanks.set(sites, (markets = new Map()))
  const key = regionKey(port.ownerId, port.bodyId)
  let ranked = markets.get(key)
  if (!ranked) {
    ranked = sites.map((b) => ({
      b,
      rank: separation(port.bodyId, b.bodyId) + Number(port.ownerId !== b.ownerId) * 2,
    })).sort((a, b) => a.rank - b.rank).map(({ b }) => b)
    markets.set(key, ranked)
  }
  return ranked
}

function suppliersTS(
  w: World,
  port: Base,
  size: Size,
  minimumDV: number,
  sites: readonly Base[],
) {
  // A closed domestic yard receives the first unserved order in
  // registration order, independently of the three ranked suppliers.
  const closed = baseIndex(w).byOwner.get(port.ownerId)?.find(
    b => b !== port && ready(b) && b.businesses?.造船所?.state === '閉鎖',
  )
  const bids: { b: Base; h?: ParkedHull }[] = []
  const ranked = supplierOrder(sites, port)
  for (let j = 0; j < ranked.length; j++) {
    const b = ranked[j]
    if (b === port || !ready(b)) continue
    if (!(
      (b.parked?.length ?? 0) > 1 ||
      (yardPotential(b) > 0 &&
        b.facilities[5].level > (b.shipOrders?.length ?? 0))
    )) continue
    if (!allowed(w, b, port)) continue
    let h: ParkedHull | undefined
    if (b.parked && b.parked.length > 1)
      for (const old of b.parked)
        if (
          (!h || (old.usage?.wear ?? 0) < (h.usage?.wear ?? 0)) &&
          available(b, old) &&
          engineLimit(old.engine ?? 1) >= minimumDV &&
          loadRatio(size, old) <= 1 + 1e-10
        )
          h = old
    bids.push({ b, h })
    if (bids.length === 3) break
  }
  return { closed, bids }
}

export function advanceYards(w: World, yards = Object.values(w.bases)) {
  for (const b of yards) {
    const queue = b.shipOrders
    if (!queue?.length) continue
    const slots = yardCapacity(b),
      open = yardCapacity(b, w.day)
    // Consume the schedule backwards, so removal never renumbers a job
    // still awaiting its turn. Delivery can call another Wasm rule.
    let first = queue.length
    let plan: Float64Array | undefined
    for (let i = queue.length - 1; i >= 0; i--) {
      const o = queue[i]
      if (wasm?.world && i < first) {
        first = Math.max(0, i + 1 - 341)
        const rows: number[] = []
        for (let j = first; j <= i; j++) {
          const job = queue[j],
            u = job.hull.usage
          rows.push(
            w.day,
            +(job.hull.ownerId === b.ownerId && b.status !== 'abandoned'),
            job.started,
            j,
            slots,
            open,
            job.stoppedSince ?? -1,
            job.progress,
            job.days,
            u?.wear ?? 0,
            u?.days ?? 0,
            u?.dv ?? 0,
          )
        }
        plan = wasm.world.run(26, rows, (i + 1 - first) * 4).slice()
      }
      const pos = 4 * (i - first)
      let action = 0
      if (plan) {
        action = plan[pos]
        if (plan[pos + 1] < 0) delete o.stoppedSince
        else o.stoppedSince = plan[pos + 1]
        o.progress = plan[pos + 2]
      } else if (o.hull.ownerId !== b.ownerId || b.status === 'abandoned') {
        action = 1
      } else if (o.started < w.day) {
        if (i >= slots) {
          o.stoppedSince ??= w.day
          if (w.day - o.stoppedSince + 1 >= 90) action = 2
        } else {
          delete o.stoppedSince
          if (i < open && ++o.progress >= o.days) action = 3
        }
      }
      if (!action) continue
      if (action !== 3) {
        queue.splice(i, 1)
        if (action === 2) {
          if (o.service) berth(w, b, o.hull)
          else recycleHull(w, b, o.hull, '造船所の長期停止', o.cost.metal)
          yardWork(b, o.priceCr, false)
        }
        continue
      }
      queue.splice(i, 1)
      if (o.service) {
        if (o.targetEngine) o.hull.engine = o.targetEngine
        const usage = o.hull.usage!
        usage.wear = plan
          ? plan[pos + 3]
          : restoredWear(usage.wear, usage.days, usage.dv)
        usage.maintenanceCr += o.priceCr
        yardWork(b, o.priceCr)
        berth(w, b, o.hull)
        continue
      }
      o.hull.built = w.day
      yardWork(b, o.hull.assetCr)
      const dest = w.bases[o.targetId]
      if (!dest || dest.ownerId !== o.buyer || !ferry(w, b, dest, o.hull))
        berth(w, b, o.hull)
    }
    if (!queue.length) b.shipOrders = undefined
  }
}

// Irreversible pressure-cycle and radiation fatigue survive a refit.
function restoredWear(wear: number, days: number, dv: number) {
  return Math.min(wear, Math.max(wear * 0.55, days / 36000 + dv / 1170))
}
export function beginOverhaul(
  w: World,
  b: Base,
  size: Size,
  minDV: number,
  stress: number,
) {
  if (
    !b.parked?.length ||
    !ready(b) ||
    !b.plant ||
    (b.shipOrders?.length ?? 0) >= yardCapacity(b, w.day) ||
    b.shipOrders?.some((o) => o.service)
  )
    return false
  if (wasm?.world)
    return (
      surveyHulls(
        wasm.world,
        w,
        b,
        size,
        [],
        undefined,
        undefined,
        undefined,
        false,
        { minimumDV: minDV, stress },
      ) === true
    )
  const f = w.factions[b.ownerId]
  for (const h of b.parked) {
    const u = h.usage
    if (
      !u ||
      u.wear > 0.92 ||
      !available(b, h) ||
      loadRatio(size, h) > 1 + 1e-10
    )
      continue
    const level = Math.max(methodTech(b, '造船所', f).propulsion, h.engine ?? 1)
    const upgrade = level > (h.engine ?? 1)
    if (engineLimit(level) < minDV || (!upgrade && u.wear < 0.5)) continue
    const wear = restoredWear(u.wear, u.days, u.dv)
    if (
      (!upgrade && wear >= u.wear) ||
      !canServe(b, f, { usage: { ...u, wear } }, stress)
    )
      continue
    const mass = h.hullMass * ((upgrade ? 0.23 : 0) + 0.2 * u.wear)
    const cost = { ...empty(), metal: mass, energy: mass * 1.2 }
    if (!canBuild(b, mass) || !canLoad(b, empty(), cost, 0.1)) continue
    const parts = hullParts(mass)
    let priceCr = value(w, b, cost)
    for (let j = 0; j < shipParts.length; j++) {
      const i = shipParts[j]
      priceCr += parts[j] * (b.plant.unitCost?.[i] ?? products[i].price)
    }
    const days = yardDays(b, mass)
    takeParts(b, mass)
    load(b, empty(), cost)
    b.parked.splice(b.parked.indexOf(h), 1)
    ;(b.shipOrders ??= []).push({
      service: upgrade ? '機関換装' : '大規模整備',
      targetEngine: level,
      hull: h,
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
  return false
}
