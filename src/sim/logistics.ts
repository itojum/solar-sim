import { hostileOn } from './warOrders'
import { recoverStanding } from './standingFleet'
import { enterTheatre } from './warDiplomacy'
import { aidRow } from './aidStudy'
import { nutrientItem } from './nutrients'
import { region, returnTerms } from './returnStudy'
import { monthlyRepairBill } from './facilities'
import { baseIndex } from './baseIndex'
import { boardMigrants, endMigration } from './movementHistory'
import {
  departConnection,
  handoff,
  sendByRoad,
  receiveByRoad,
} from './transshipment'
import { continueDelivery } from './secondPort'
import { regionOf } from '../data/regions'
import { addShip, shipGroups, shipIds } from './shipIds'
import { foodCover, pantryRoom } from './spoilage'
import { material, rations } from './materialId'
import { initializePlant } from './accounts'
import { localFaction, localTech } from './localTech'
import { census } from './demography'
import { asteroids } from '../data/asteroids'
import { nearbyYards, newRing, prospect } from './frontier'
import { boardSkills, landSkills } from './labs'
import { colonyYard, readyDay } from './missionYard'
import { requestFreighter, receiveHull } from './shipyard'
import { finishLeg } from './freightHistory'
import { divert, recoverCargo } from "./diversion"
import { cancelVoyage, dockHull, reportDeserted, waitsForHome } from './recall'
import { engineLimit } from './depot'
import { loadRatio, cargoSize, fitCargo, maxQuantity } from './freighter'
import {
  available,
  roundTrip,
  cargoRoute,
  assignFreighter,
  atDepot,
  retryDepot,
  turnAround,
} from './haul'
import { products, retention } from './products'
import { receiveCost } from './costing'
import {
  settleContract,
  settleParcels,
  loadBackhaul,
  type BackhaulBatch,
} from './commerce'
import { tariff } from './tariff'
import {
  freightExpenses,
  marketPrices,
  inspectTrade,
  settleTrade,
} from './market'
import {
  pioneerCrew,
  canStage,
  surplusRate,
  rankFrontier,
  frontierNeed,
  separation,
  shortage,
  deliveryValue,
} from './strategy'
import { canExport, revive } from './stability'
import { costForLeg, canLoad, load } from './shipCosts'
import { canTrade, spendNational } from './national'
import { conditions, settlement } from './environment'
import { plan, shuttleRoute, systemOf, type Route } from '../orbit'
import names from '../data/civilizations.json'
import type {
  World,
  Faction,
  TechSource,
  Base,
  Ship,
  Goods,
  Resource,
} from './types'
import {
  resources,
  resourceNames,
  YEAR,
  bodyNames,
  dvLimit,
  empty,
  record,
  pick,
  bodies,
  roll,
  relationKey,
} from './core'
import { found, refresh, residentsChanged } from './economy'
import { fundExpedition, landingFailed, mineOutlook } from './colonization'
import { salvageArrival } from './salvage'

export function transfer(
  w: Pick<World, 'day'>,
  from: string,
  to: string,
  f: TechSource,
) {
  return from === to
    ? shuttleRoute(from, w.day)
    : plan(from, to, w.day, dvLimit(f))
}
const hulls = { warship: '遠征艦隊', cargo: '輸送船', colony: '移民船' }
export function launch(
  w: World,
  kind: Ship['kind'],
  f: Faction,
  origin: Base,
  route: Route,
  targetId?: string,
  paid?: Goods,
) {
  // Scheduled missions carry an already settled quote. Direct callers must
  // fund an empty vehicle before creating an ID or consuming randomness.
  const cost =
    paid ??
    costForLeg(f, route, kind, {
      port: origin,
      orbit: origin.kind === 'station',
    })
  if (!paid && !spendNational(w, f.id, cost, origin))
    throw new Error('出航資材が不足しています')
  const id = 's' + w.serial++
  const unmanned = kind === 'colony' && settlement(route.to, f) === 'mine'
  const name =
    (unmanned ? '無人建設船' : hulls[kind]) +
    '「' +
    pick(w, regionOf(f)?.settlements ?? names.settlements) +
    '」'
  const ship: Ship = {
    id,
    name,
    kind,
    unmanned,
    ownerId: f.id,
    bodyId: origin.bodyId,
    cargo: empty(),
    cost,
    route,
    foundingTech: kind === 'colony' ? { ...localTech(origin, f) } : undefined,
    engine:
      kind === 'cargo' ? f.tech.propulsion : localTech(origin, f).propulsion,
    dvLeft: dvLimit(kind === 'cargo' ? f : localFaction(origin, f)) - route.dv,
    passengers: 0,
    strength: 0,
    targetId,
    originId: origin.id,
  }
  return addShip(w, ship)
}
// A developed colony can stage expeditions on the same terms as the capital.
// Rank nearby systems and well-provisioned ports before solving a transfer.
function portsFor(
  w: World,
  f: Faction,
  homes: Base[],
  to: string,
  military: boolean,
) {
  const target = systemOf(to)
  const ports = homes.filter(
    (b) =>
      b.ownerId === f.id &&
      canExport(w, b) &&
      (military ? readyDay(w, b, f, 'warship') : colonyYard(w, b, f)) !==
        undefined &&
      canStage(b) &&
      (military ||
        !b.local ||
        settlement(to, localFaction(b, f)) === settlement(to, f)) &&
      (!military || b.population >= 6000) &&
      b.stock.fuel >= b.reserves.fuel * 0.025,
  )
  const score = (b: Base) =>
    -0.18 * separation(b.bodyId, to) +
    Number(systemOf(b.bodyId) === target) * 5 +
    Number(b.kind === 'colony') * 0.55 +
    b.stock.fuel / b.reserves.fuel +
    b.stock.energy / b.reserves.energy -
    b.damage
  return ports.sort((a, b) => score(b) - score(a))
}
export function deployment(w: World, f: Faction, homes: Base[], to: string) {
  for (const origin of portsFor(w, f, homes, to, true)) {
    const route = transfer(
      { day: readyDay(w, origin, f, 'warship')! },
      origin.bodyId,
      to,
      localFaction(origin, f),
    )
    if (route) return { origin, route }
  }
}

// Reserve a real dock and launch a paid colony mission. The parent body
// determines the orbit, but surface land use and inventories stay separate.
export function buildRing(w: World, f: Faction, homes: Base[]) {
  if (f.tech.life < 4 || f.tech.shipbuilding < 4 || f.tech.energy < 3)
    return false
  for (const p of homes) {
    if (p.ring || p.population < 6000 || p.unmanned || !canExport(w, p))
      continue
    const tech = localTech(p, f)
    if (tech.life < 4 || tech.shipbuilding < 4 || tech.energy < 3) continue
    const body = systemOf(p.bodyId)
    const demand = nearbyYards(homes, body)
    if (demand < 0.5 || homes.some((b) => b.bodyId === body && b.ring)) continue
    const ready = colonyYard(w, p, f)?.ready
    if (!ready) continue
    const route = transfer({ day: ready }, p.bodyId, body, localFaction(p, f))
    if (!route) continue
    const crew = Math.floor(Math.min(2000, 500 * demand, p.population * 0.02))
    const ring = newRing(Math.ceil(crew * 1.22), p.id, tech.life)
    const expedition = fundExpedition(
      w,
      f,
      p,
      route,
      crew,
      ring.structure + ring.shielding,
    )
    if (!expedition) continue
    const ship = launch(w, 'colony', f, p, route, undefined, expedition.cost)
    ship.unmanned = false
    ship.ring = ring
    ship.readyDay = expedition.ready
    ship.purpose = '回転居住区の建設'
    ship.passengers = crew
    boardMigrants(w, ship)
    ship.cargo = expedition.cargo
    ship.kit = expedition.kit
    if (expedition.nutrientCargo) ship.nutrientCargo = expedition.nutrientCargo
    ship.colonyChance = expedition.colonyChance
    boardSkills(p, ship)
    p.population -= crew
    census(p).outgoing += crew
    residentsChanged(p, f)
    record(
      w,
      'launch',
      f.name + 'が' + bodyNames[body] + 'の軌道上に回転居住区を計画',
      [f.id, p.id, ship.id],
      body,
    )
    return true
  }
  return false
}

// Rebuild the shared surface count on changes to the membership index,
// including a restored save. Abandoned sites still hold their slot.
type Catalogue = {
  sites: string[]
  eligible: Set<string>
  nearby: Map<string, string[]>
  deposits: Map<number, string[]>
}
type FrontierIndex = {
  occupied: Record<string, number>
  catalogues: Map<string, Catalogue>
}
const frontiers = new WeakMap<Base[], FrontierIndex>()
function frontierIndex(w: World) {
  const { all } = baseIndex(w)
  let index = frontiers.get(all)
  if (!index) {
    const occupied: Record<string, number> = Object.create(null)
    for (const base of all) {
      if (!base.ring) occupied[base.bodyId] = (occupied[base.bodyId] ?? 0) + 1
    }
    index = { occupied, catalogues: new Map() }
    frontiers.set(all, index)
  }
  return index
}

// Never cache active missions. The shared colony ID list includes today's
// launches, and a failed mission must release its slot on the next inquiry.
export function frontierClaims(w: World, f: Faction) {
  const index = frontierIndex(w)
  const occupied: Record<string, number> = Object.create(index.occupied)
  for (const id of shipGroups(w)?.colonies ?? shipIds(w)) {
    const ship = w.ships[id]
    if (ship?.kind !== 'colony') continue
    if (ship.ownerId === f.id) return
    const to = ship.route?.to
    if (to && !ship.targetId && !ship.ring)
      occupied[to] = (occupied[to] ?? 0) + 1
  }
  return occupied
}

function catalogue(w: World, f: Faction) {
  const { catalogues, occupied } = frontierIndex(w)
  // All technology inputs to settlement(). Keep ownership, surveys and
  // claims out of this table: two countries may share the same technology.
  const t = f.tech
  const key = [t.mining, t.life, t.terraform, t.energy, t.automation].join('/')
  let data = catalogues.get(key)
  if (!data) {
    const sites: string[] = []
    for (const id in bodies) {
      if (bodies[id].slots > (occupied[id] ?? 0) && settlement(id, f) !== 'blocked')
        sites.push(id)
    }
    data = { sites, eligible: new Set(sites), nearby: new Map(), deposits: new Map() }
    catalogues.set(key, data)
  }
  return data
}

export function frontierCandidates(
  w: World,
  f: Faction,
  homes: Base[],
  ready: Base[],
  occupied: Record<string, number>,
  need: number[],
) {
  const { sites, eligible, nearby, deposits } = catalogue(w, f)
  if (!sites.length || !ready.length) return []
  const settled = new Set<string>()
  for (const home of homes) if (!home.ring) settled.add(home.bodyId)
  const turn = f.frontier?.turn ?? (Number(f.id.slice(1)) || 0)
  const origin = ready[turn % ready.length].bodyId
  let local = nearby.get(origin)
  if (!local) {
    local = sites.slice().sort((a, b) => separation(origin, a) - separation(origin, b))
    nearby.set(origin, local)
  }
  const resource = need.indexOf(Math.max(...need))
  let rich = deposits.get(resource)
  if (!rich) {
    rich = sites.slice().sort((a, b) => bodies[b].yield[resource] - bodies[a].yield[resource])
    deposits.set(resource, rich)
  }
  const options: string[] = []
  const checked = new Set<string>()
  function include(bodyId: string) {
    if (checked.has(bodyId)) return false
    checked.add(bodyId)
    if (settled.has(bodyId) ||
        (occupied[bodyId] ?? 0) >= bodies[bodyId].slots ||
        (asteroids[bodyId] && (f.prospects?.[bodyId] ?? 0) < 0.4))
      return false
    options.push(bodyId)
    return true
  }
  // Recheck retained IDs against the current technology and vacancy index.
  for (const id of f.frontier?.promising ?? []) {
    if (options.length === 2) break
    if (eligible.has(id)) include(id)
  }
  function take(ids: string[], limit: number, offset = 0) {
    for (let i = 0; i < ids.length && checked.size < sites.length; i++) {
      if (include(ids[(offset + i) % ids.length]) && --limit === 0) break
    }
  }
  take(local, 4)
  take(rich, 4)
  take(sites, 2, turn * 2)
  return options
}

export function expand(w: World, f: Faction, homes: Base[]) {
  const chance = 0.008 + 0.0005 * f.values.expansion
  // An order requiring a new shift is reviewed once after hiring. A
  // second independent expansion lottery would cancel most real inquiries.
  const reassess = f.landingReview !== undefined && w.day >= f.landingReview
  if (reassess) f.landingReview = undefined
  const retry = f.expansionReview !== undefined && w.day === f.expansionReview
  f.expansionReview = undefined
  if (roll(w) > chance && !retry && !reassess) return
  const occupied = frontierClaims(w, f)
  if (!occupied) return
  if (
    !reassess &&
    !retry &&
    f.tech.life >= 4 &&
    f.tech.shipbuilding >= 4 &&
    roll(w) < 0.28 &&
    buildRing(w, f, homes)
  )
    return
  const deserted = homes.find(
    (b) =>
      b.status === 'abandoned' &&
      !b.ring &&
      !b.blockade &&
      w.day - (b.abandonedAt ?? w.day) >= 730 &&
      settlement(b.bodyId, f) === 'colony',
  )
  const ready = homes.filter((b) => canStage(b) && canExport(w, b))
  if (!ready.length) return
  const need = frontierNeed(homes, w.regionalPolicy?.byOwner[f.id]?.priority)
  const options = frontierCandidates(w, f, homes, ready, occupied, need)
  if (!options.length && !deserted) return
  const proposals = rankFrontier(f, homes, options, occupied, need)
  const turn = f.frontier?.turn ?? (Number(f.id.slice(1)) || 0)
  f.frontier = { turn: turn + 1, promising: [] }
  if (deserted)
    proposals.unshift({
      to: deserted.bodyId,
      purpose: '既設インフラの再利用',
      score: 5,
    })
  // A high-scoring mine or nearby port can still be unaffordable. Keep
  // alternative sites and ports available until one is fully financed.
  const missions: {
    origin: Base
    route: Route
    purpose: string
    value: number
  }[] = []
  for (const proposal of proposals.slice(0, 4)) {
    if (proposal.score <= 0) break
    if (settlement(proposal.to, f) === 'mine' &&
        !mineOutlook(w, f, proposal.to, f.tech).viable) continue
    if (proposal.to !== deserted?.bodyId && f.frontier.promising.length < 2)
      f.frontier.promising.push(proposal.to)
    for (const origin of portsFor(w, f, ready, proposal.to, false)) {
      const route = transfer(
        { day: colonyYard(w, origin, f)!.ready },
        origin.bodyId,
        proposal.to,
        localFaction(origin, f),
      )
      if (!route) continue
      const delay = (route.arrive - w.day) / YEAR
      const mine = asteroids[proposal.to]
        ? prospect(w, f, origin, proposal.to, route.dv, route.arrive - w.day)
        : undefined
      if (mine && mine.margin <= 0) continue
      const value =
        proposal.score +
        (mine?.margin ?? 0) -
        0.2 * delay -
        (0.17 * route.dv) / dvLimit(f)
      if (value <= 0) continue
      missions.push({ origin, route, value, purpose: proposal.purpose })
      break
    }
    if (missions.length >= 2) break
  }
  if (!missions.length) {
    if (!retry && ready.some((b) => b.yardActivity?.recruiting === w.day))
      f.expansionReview = w.day + 30
    return
  }
  missions.sort((a, b) => b.value - a.value)
  let berths: number | undefined
  for (const mission of missions) {
    const { purpose } = mission
    const dest = mission.route.to
    const resettle = dest === deserted?.bodyId ? deserted : undefined
    const isMine = settlement(dest, f) === 'mine'
    if (!isMine) berths ??= Math.floor((5000 + roll(w) * 42000) * f.tech.life)
    for (const origin of portsFor(w, f, ready, dest, false)) {
      const route =
        origin === mission.origin
          ? mission.route
          : transfer(
              { day: colonyYard(w, origin, f)!.ready },
              origin.bodyId,
              dest,
              localFaction(origin, f),
            )
      if (!route) continue
      if (
        asteroids[dest] &&
        prospect(w, f, origin, dest, route.dv, route.arrive - w.day).margin <= 0
      )
        continue
      let passengers = isMine
        ? 0
        : Math.min(
            Math.max(pioneerCrew, Math.floor(origin.population * 0.02)),
            Math.floor(resettle?.capacity ?? Infinity),
            Math.floor(300000 * conditions[dest].capacityRatio),
            berths!,
          )
      const terms = w.returnStudy?.active && resettle && !isMine
        ? returnTerms(w, f, resettle, origin, passengers, resettle.damage >= 0.62 ? 7 * monthlyRepairBill(resettle, f) : 0)
        : undefined
      if (terms) passengers = terms.passengers
      if (!isMine && passengers < pioneerCrew) continue
      const before = f.settlementBill ?? 0
      // The planned complement is an ambition. When the yard lacks parts or
      // the nation lacks supplies for it, tender a smaller ship before
      // giving the voyage up.
      let expedition = fundExpedition(
        w,
        f,
        origin,
        route,
        passengers,
        0,
        resettle,
        terms?.minDays,
      )
      for (
        let cut = 0;
        cut < 3 && !expedition && passengers / 2 >= pioneerCrew;
        cut++
      ) {
        passengers = Math.floor(passengers / 2)
        expedition = fundExpedition(
          w,
          f,
          origin,
          route,
          passengers,
          0,
          resettle,
          terms?.minDays,
        )
      }
      if (!expedition) continue
      if (w.returnStudy && !isMine) {
        const stats = region(w.returnStudy, f.id, dest)
        stats.attempts++
        stats.investment += (f.settlementBill ?? 0) - before
        if (resettle) stats.returns++
      }
      const ship = launch(
        w,
        'colony',
        f,
        origin,
        route,
        resettle?.id,
        expedition.cost,
      )
      ship.readyDay = expedition.ready
      ship.purpose = purpose
      ship.passengers = passengers
      boardMigrants(w, ship)
      ship.cargo = expedition.cargo
      ship.kit = expedition.kit
      if (expedition.nutrientCargo) ship.nutrientCargo = expedition.nutrientCargo
      if (expedition.repairCargo) ship.repairCargo = expedition.repairCargo
      if (expedition.core) ship.core = expedition.core
      ship.colonyChance = expedition.colonyChance
      boardSkills(origin, ship)
      origin.population -= ship.passengers
      if (ship.passengers) census(origin).outgoing += ship.passengers
      residentsChanged(origin, f)
      record(
        w,
        'launch',
        f.name +
          'が' +
          origin.name +
          'から' +
          bodyNames[dest] +
          (ship.unmanned
            ? 'への無人建設船の派遣を決定'
            : resettle
              ? 'への再入植計画を開始'
              : 'への移民計画を開始') +
          '（' +
          purpose +
          '、成功見込み ' +
          Math.round(ship.colonyChance * 100) +
          '%）',
        [f.id, ship.id],
        dest,
      )
      return
    }
  }
  const first = missions[0]
  record(
    w,
    'development',
    f.name + 'が資材不足で' + bodyNames[first.route.to] + 'の開拓を延期',
    [f.id, first.origin.id],
    first.route.to,
  )
}

// Match commercial wages and underwriting for a single mixed manifest.
// The cargo value is insured, but the cargo itself is not a freight cost.
function reliefFreight(
  w: World,
  origin: Base,
  route: Route,
  cargo: Goods,
  cost: Goods,
) {
  const prices = marketPrices(w, origin.bodyId)
  let quantity = 0,
    cargoValue = 0
  for (const r of resources) {
    quantity += cargo[r]
    cargoValue += cargo[r] * prices[r]
  }
  const { fuel, depreciation, operations, wages, insurance } = freightExpenses(
    w,
    origin,
    route,
    quantity,
    cargoValue,
    prices,
    cost,
  )
  return fuel + depreciation + operations + wages + insurance
}

const filled = (b: Base, r: Resource) =>
  r === 'food' ? foodCover(b) : b.stock[r] / b.reserves[r]

// The founding flight is a cheap estimate until an actual supplier is
// quoted. Wait for a useful lot and keep one monthly review in reserve.
export function advanceFoodNeed(b: Base) {
  if (b.kind !== 'colony' || b.unmanned || !(b.distance > 0)) return 0
  const room = pantryRoom(b)
  if (room < 0.1 * b.reserves.food) return 0
  const gap = shortage(b, 'food', b.distance + 30)
  return gap > 0.8 ? gap : 0
}

// The inner supplier scan reads the same five fields millions of times.
// Use fixed field reads for each resource, keeping the original subtraction.
function exportableStock(o: Base, r: Resource) {
  const stock = o.stock, reserve = o.reserves
  const keep = o.kind === 'city' ? 0.52 : 0.7
  switch (r) {
    case 'water': return stock.water - reserve.water * keep
    case 'metal': return stock.metal - reserve.metal * keep
    case 'energy': return stock.energy - reserve.energy * keep
    case 'food': return stock.food - reserve.food * keep
    case 'fuel': return stock.fuel - reserve.fuel * keep
  }
}

export function resupply(w: World, b: Base) {
  if (b.blockade || b.status === 'abandoned') return
  // Destination stores do not change while ranking suppliers.
  const requested = []
  for (let i = 0; i < resources.length; i++) {
    const r = resources[i]
    if (b.unmanned && r === 'food') continue
    const level = filled(b, r)
    if (level < 0.68 && (level < 0.25 || surplusRate(b, r, false) < 0)) {
      const room = r === 'food' ? pantryRoom(b) : b.reserves[r] - b.stock[r]
      requested.push({ r, i, room, deficit: shortage(b, r) })
    }
  }
  // Never make an existing fuel or relief manifest smaller.
  const advance = !requested.length && advanceFoodNeed(b)
  if (advance)
    requested.push({ r: 'food' as const, i: resources.indexOf('food'), room: pantryRoom(b), deficit: advance })
  if (!requested.length) return
  const groups = shipGroups(w)
  const bound = groups ? (groups.bound.get(b.id) ?? []) : shipIds(w)
  let inbound = 0
  for (const id of bound) {
    const ship = w.ships[id]
    if (
      ship?.kind === 'cargo' &&
      !ship.travel &&
      !ship.trade &&
      ship.targetId === b.id
    ) {
      if (advance || ++inbound >= 3) return
      for (const need of requested) need.room -= ship.cargo[need.r]
    }
  }
  // A second or third relief hull is only for an uncovered emergency.
  // Count cargo already loaded, even when departure is still pending.
  if (inbound) {
    for (let i = requested.length - 1; i >= 0; i--) {
      const { r, room } = requested[i]
      if (
        room <= 0.85 * b.reserves[r] ||
        (r !== 'water' && r !== 'food' && r !== 'energy' && r !== 'fuel')
      )
        requested.splice(i, 1)
    }
    if (!requested.length) return
  }
  const pact = w.aidStudy?.pacts[b.ownerId]
  if (!advance && pact && requested.some(({ r, deficit }) => (r === 'water' || r === 'food') && deficit > 0.85))
    pact.called = true
  const choices: {
    source: Base
    load: Goods
    score: number
    urgent: boolean
  }[] = []
  // Only keep manifests for the two finalists. Neighbouring cities
  // often face the same bilateral duty for the same requested resource.
  let cargo = empty()
  let exporter: string | undefined
  const rates: number[] = []
  let trust = 0
  // Energy cannot cross between bodies. Preserve the global insertion
  // order within the body, including the tie break for the second ship.
  const index = baseIndex(w)
  const sources = requested.length === 1 && requested[0].r === 'energy'
    ? index.byBody.get(b.bodyId) ?? []
    : index.all
  for (let k = 0; k < sources.length; k++) {
    const o = sources[k]
    if (o === b || ((inbound || advance) && (o.parked?.length ?? 0) < 2)) continue
    // Cheap exclusions from canExport before examining individual resources.
    if (o.blockade || o.kind === 'station' || o.damage >= 0.3 || o.unrest >= 65 ||
        (o.kind === 'colony' && o.status !== 'stable')) continue
    let score = 0,
      urgent = false
    for (let j = 0; j < requested.length; j++) {
      const { r, i, room, deficit } = requested[j]
      cargo[r] = 0
      if (r === 'energy' && o.bodyId !== b.bodyId) continue
      if (w.wars.length && (!w.incidents || advance || deficit <= 0.85 ||
        !b.population || (r !== 'water' && r !== 'food')) &&
        (hostileOn(w,o.ownerId,b.ownerId,o.bodyId) ||
          hostileOn(w,o.ownerId,b.ownerId,b.bodyId))) continue
      const surplus = exportableStock(o, r)
      if (surplus <= 0 || surplusRate(o, r) <= 0) continue
      if (o.ownerId !== exporter) {
        exporter = o.ownerId
        rates.length = 0
        trust = exporter === b.ownerId
          ? 1.4
          : 0.55 +
            (w.relations[relationKey(exporter, b.ownerId)] +
              w.factions[exporter].values.trade * 0.5) / 175
      }
      // tariff includes the bilateral embargo check, as well as item bans.
      const humanitarian = !advance && deficit > 0.85 && (r === 'water' || r === 'food')
      const rate = humanitarian && w.incidents && b.population > 0
        ? 0 : (rates[i] ??= tariff(w, o.ownerId, b.ownerId, i))
      if (!Number.isFinite(rate)) continue
      cargo[r] = Math.min(surplus, room)
      score += (deficit * cargo[r]) / (b.reserves[r] * (1 + rate))
      if (!advance && deficit > 0.85) urgent = true
    }
    if (score <= 0) continue
    score *= trust / (1 + 0.15 * separation(o.bodyId, b.bodyId))
    if (pact?.called && !pact.sent && urgent && o.ownerId === pact.other &&
        (cargo.food || cargo.water)) score *= 1.5
    // Only two routes are quoted. Strict comparisons preserve insertion
    // order for equal scores, including a tie for the second slot.
    if (choices.length === 2 && !(score > choices[1].score)) continue
    // Checking all life-support stores cannot improve a score. Only
    // candidates that could enter the two reserved positions need it.
    if (!canExport(w, o)) continue
    const choice = { source: o, load: cargo, score, urgent }
    cargo = choices[1]?.load ?? empty()
    if (choices.length && score > choices[0].score) {
      choices[1] = choices[0]
      choices[0] = choice
    } else choices[choices.length ? 1 : 0] = choice
  }
  for (const choice of choices) {
    const { source: o, urgent } = choice
    let cargo = fitCargo(w.factions[o.ownerId], choice.load)
    if (o.parked?.length) {
      const size = cargoSize(cargo)
      let ratio = Infinity
      for (const h of o.parked) {
        if (!available(o, h)) continue
        const fill = loadRatio(size, h)
        if (fill < ratio) {
          ratio = fill
          cargo = fitCargo(
            w.factions[o.ownerId],
            fitCargo(w.factions[o.ownerId], choice.load),
            h,
          )
        }
      }
    }
    const supplier = w.factions[o.ownerId]
    const route = cargoRoute(w, o, b, urgent)
    if (!route) continue
    let plan = roundTrip(w, o, b, route, cargoSize(cargo))
    if (!plan) {
      if (!inbound && !advance) requestFreighter(w, o, cargoSize(cargo), route)
      continue
    }
    // Keep a local industrial reserve, even during emergency relief.
    const reserve = urgent ? 0.03 : 0.1
    for (
      let i = 0;
      i < 5 && plan && !canLoad(o, cargo, plan.cost, reserve);
      i++
    ) {
      for (const r of resources) cargo[r] *= 0.5
      plan = roundTrip(
        w,
        o,
        b,
        route,
        cargoSize(cargo),
        plan.returnRoute.from === route.to ? plan.returnRoute : undefined,
      )
    }
    if (!plan) continue
    const { cost } = plan
    if (!canLoad(o, cargo, cost, reserve)) continue
    if (inbound || advance) {
      const hull = plan.freighter
      const reserve = maxQuantity(supplier, 4, hull)
      if (
        hull.refuel ||
        o.stock.fuel - cost.fuel - cargo.fuel <
          0.9 * o.reserves.fuel + reserve ||
        !o.parked?.some(
          (h) =>
            h.hullId !== hull.hullId &&
            available(o, h) &&
            maxQuantity(supplier, 4, h) >= reserve &&
            engineLimit(h.engine ?? supplier.tech.propulsion) >= route.dv,
        )
      )
        continue
    }
    // Emergency relief accepts a material loss to protect inhabitants.
    if (!urgent && deliveryValue(b, cargo, cost, route, supplier, w.day) <= 0)
      continue
    const freightCr =
      reliefFreight(w, o, route, cargo, cost) + plan.crewCr + plan.depotCr
    load(o, cargo, cost)
    const ship = launch(w, 'cargo', supplier, o, route, b.id, cost)
    ship.cargo = cargo
    assignFreighter(ship, plan, w)
    ship.freightCr = freightCr
    // Relief has no sales invoice. Carry the cost of the dispatched lots
    // through the trip even if the source changes owner or prices later.
    ship.reliefBasis = resources.map((r, i) => ({
      value:
        cargo[r] * (o.plant?.unitCost?.[i] ?? marketPrices(w, o.bodyId)[r]),
      freight: cargo[r] * (o.plant?.embeddedFreight?.[i] ?? 0),
    }))
    if (w.aidStudy && pact?.called && !pact.sent && o.ownerId === pact.other &&
        (cargo.food || cargo.water)) {
      pact.sent = true
      ship.aidRecipient = b.ownerId
      const account = aidRow(w.aidStudy, o.ownerId)
      account.freightAndCargo += freightCr
      for (const lot of ship.reliefBasis) account.freightAndCargo += lot.value
    }
    ship.purpose =
      (urgent ? '緊急補給' : '不足分の補給') +
      '・' +
      resources
        .filter((r) => cargo[r] > 0)
        .map((r) => resourceNames[r])
        .join('、')
    break
  }
}

function settle(w: World, s: Ship, route: Route) {
  if (landingFailed(w, s, route)) return endMigration(w, s)
  const f = w.factions[s.ownerId]
  const existing = s.targetId ? w.bases[s.targetId] : undefined
  if (existing) {
    const reopening = existing.status === 'abandoned'
    if (reopening) {
      if (w.returnStudy && !s.unmanned && !s.ring)
        region(w.returnStudy, f.id, route.to).reopened++
      revive(w, existing)
    }
    endMigration(w, s, existing)
    existing.population += s.passengers
    if (s.passengers) census(existing).incoming += s.passengers
    landSkills(w, existing, s)
    if (s.kit) existing.kit = (existing.kit ?? 0) + s.kit
    if (reopening) refresh(existing, w.factions[existing.ownerId])
    else residentsChanged(existing, w.factions[existing.ownerId])
    if (s.nutrientCargo) {
      initializePlant(w, existing)
      existing.plant!.stock[nutrientItem] += s.nutrientCargo
    }
    if (s.repairCargo) {
      initializePlant(w, existing)
      existing.plant!.stock[material] += s.repairCargo
    }
    unload(w, s, route)
    record(
      w,
      'colony',
      f.name + 'が' + bodyNames[route.to] + 'の' + existing.name + 'に再入植',
      [f.id, existing.id],
      route.to,
    )
    return
  }
  const used = new Set(Object.values(w.bases).map((b) => b.name))
  const suffix = s.ring ? '軌道居住区' : s.unmanned ? '無人採掘基地' : '基地'
  const pool = regionOf(f)?.settlements ?? names.settlements
  const roots = pool.filter((n) => !used.has(n + suffix))
  const baseName =
    (roots.length
      ? pick(w, roots)
      : bodyNames[route.to] + '・' + pick(w, pool)) + suffix
  let name = baseName
  for (let i = 2; used.has(name); i++) name = baseName + '第' + i + '区'
  const b = found(
    w,
    f,
    'colony',
    route.to,
    name,
    s.passengers,
    route.arrive - route.depart,
    s.ring,
    s.foundingTech,
  )
  endMigration(w, s, b)
  landSkills(w, b, s, true)
  if (s.kit) b.kit = s.kit
  if (s.nutrientCargo) b.plant!.stock[nutrientItem] += s.nutrientCargo
  if (s.core) b.grid!.nuclear += s.core
  if (s.passengers) census(b).incoming += s.passengers
  if (s.colonyChance !== undefined) {
    const flows = (w.flows[route.from + '|' + route.to] ??= empty())
    for (const r of resources) {
      b.stock[r] = Math.min(s.cargo[r], b.reserves[r])
      flows[r] += b.stock[r]
      // Settlers sail with preserved food. What fits the store counts as
      // fresh food, the rest stays in the pantry.
      if (r === 'food' && b.plant && !b.unmanned) {
        b.plant.stock[rations] = s.cargo.food - b.stock.food
        flows.food += b.plant.stock[rations]
      }
    }
  }
  record(
    w,
    'colony',
    f.name + 'が' + bodyNames[route.to] + 'に' + b.name + 'を建設',
    [f.id, b.id],
    route.to,
  )
}

function unload(w: World, s: Ship, route: Route) {
  const b = w.bases[s.targetId!]
  const relief = w.incidents && s.kind === 'cargo' && s.reliefBasis &&
    !s.trade && !s.quote && !s.contract && !s.parcels?.length && b?.population > 0
  if (
    !b ||
    b.status === 'abandoned' ||
    b.blockade ||
    (s.quote?.buyer && s.quote.buyer !== b.ownerId) ||
    (!relief && !canTrade(w, s.ownerId, b.ownerId))
  ) {
    settleTrade(w, s)
    return
  }
  const freight =
    s.kind === 'cargo' && !s.trade && !s.quote && !s.contract
      ? s.freightCr
      : undefined
  const receipts = freight ? empty() : undefined
  let inspection: ReturnType<typeof inspectTrade> | undefined
  let delivered = 0,
    mass = 0
  const restricted = w.wars.length && (
    hostileOn(w, s.ownerId, b.ownerId, route.from) ||
    hostileOn(w, s.ownerId, b.ownerId, route.to))
  const flows = (w.flows[route.from + '|' + route.to] ??= empty())
  for (const r of resources) {
    if (!s.cargo[r]) continue
    if (restricted && !(w.incidents && s.reliefBasis && !s.quote && !s.trade && (r === 'water' || r === 'food') &&
        shortage(b, r) > 0.85)) continue
    // A new sanction blocks only the affected line of a mixed manifest.
    if (
      s.kind === 'cargo' &&
      ((r === 'energy' && route.from !== route.to) ||
        (!(relief && (r === 'water' || r === 'food') && shortage(b, r) > 0.85) &&
         !Number.isFinite(tariff(w, s.ownerId, b.ownerId, resources.indexOf(r)))))
    )
      continue
    if (r === 'food' && !s.trade && !s.quote && !s.contract) {
      // Settlers keep their entire nonperishable supply. Only relief tops up to target.
      if (b.unmanned) continue
      initializePlant(w, b)
      const units =
        s.kind === 'colony'
          ? s.cargo.food
          : Math.min(s.cargo.food, pantryRoom(b))
      if (!(units > 0)) continue
      b.plant!.stock[rations] += units
      flows.food += units
      delivered += units
      if (receipts) {
        receipts.food = units
        mass += products[rations].mass * units
      }
      continue
    }
    const q = s.quote
    const funded =
      q?.resource === r && q.escrow !== undefined
        ? q.escrow /
          (q.sellPrice *
            (1 + tariff(w, s.ownerId, b.ownerId, resources.indexOf(r))))
        : Infinity
    let received = Math.min(
      funded,
      s.cargo[r] *
        (s.kind === 'cargo'
          ? retention(resources.indexOf(r), route.arrive - route.depart)
          : 1),
      Math.max(0, b.reserves[r] - b.stock[r]),
    )
    if (q?.resource === r) {
      inspection = inspectTrade(w, s, received)
      received = inspection.sold
    }
    b.stock[r] += received
    flows[r] += received
    delivered += received
    if (receipts && received > 0) {
      receipts[r] = received
      mass += products[resources.indexOf(r)].mass * received
    }
  }
  settleTrade(w, s, inspection)
  if (!delivered) return
  if (w.aidStudy && s.aidRecipient === b.ownerId && receipts &&
      (receipts.water > 0 || receipts.food > 0))
    aidRow(w.aidStudy, b.ownerId).deliveries++
  // Spoilage and storage limits raise the freight cost of the surviving
  // cargo. No charge is recorded for items that never entered storage.
  if (freight && receipts && mass > 0) {
    for (let i = 0; i < resources.length; i++) {
      const received = receipts[resources[i]]
      if (received > 0) {
        const item = i === 3 ? rations : i
        const direct = (freight * received * products[item].mass) / mass
        const basis = s.reliefBasis?.[i]
        const value =
          basis?.value ?? received * marketPrices(w, route.from)[resources[i]]
        receiveCost(b, item, received, value + direct, direct, basis?.freight)
      }
    }
  }
  if (s.ownerId !== b.ownerId) {
    const key = relationKey(s.ownerId, b.ownerId)
    w.relations[key] = Math.min(100, w.relations[key] + 1)
  }
}
export function arrivals(w: World, ids = Object.keys(w.ships)) {
  receiveByRoad(w)
  const batch: BackhaulBatch = {}
  for (const id of ids) {
    const s = w.ships[id]
    if (!s) continue
    const r = s.route
    if (s.waitingFuel != null) {
      retryDepot(w, s)
      continue
    }
    if (s.travel || !r) continue
    if (s.connection && !departConnection(w, s)) continue
    if (r.depart >= w.day && cancelVoyage(w, s)) continue
    if (r.arrive > w.day || waitsForHome(w, s)) continue
    s.bodyId = r.to
    if (s.salvage) {
      salvageArrival(w, s)
      continue
    }
    if (s.delivery) {
      receiveHull(w, s)
      continue
    }
    // An in-flight recall still has to finish the outbound trajectory.
    if (s.recalled) {
      delete s.recalled
      delete s.route
      s.returning=true
      continue
    }
    if (s.returning) {
      recoverStanding(w,s)
      record(
        w,
        'development',
        w.factions[s.ownerId].name +
          'の' +
          s.name +
          'が' +
          bodyNames[r.to] +
          'へ帰投',
        [s.ownerId, s.id],
        r.to,
      )
      delete w.ships[id]
      continue
    }
    if (s.kind === 'warship') {
      const order = enterTheatre(w,s)
      if(order?.support){
        delete s.route
        record(w,'diplomacy',w.factions[s.ownerId].name+'の援軍が戦域に到着',[s.ownerId,s.id],r.to)
        continue
      }
      const b = w.bases[s.targetId!]
      b.blockade = s.ownerId
      record(
        w,
        'blockade',
        w.factions[s.ownerId].name + 'の艦隊が' + b.name + 'を封鎖',
        [s.ownerId, b.ownerId, b.id, s.id],
        b.bodyId,
      )
      delete s.route
      continue
    }
    if (s.repatriated) recoverCargo(w,s,true)
    if (s.contract && divert(w,s)) continue
    reportDeserted(w, s)
    const next = settleParcels(w, s, true)
    if (s.kind === 'colony') settle(w, s, r)
    else if (s.connects) handoff(w, s)
    else if (s.contract?.relay?.kind === '船→地上') sendByRoad(w, s)
    else if (s.contract) settleContract(w, s, true)
    else if (s.freighter?.leg !== 'empty') unload(w, s, r)
    if (s.freighter) {
      finishLeg(w, s, true)
      if (next) {
        continueDelivery(w, s, next)
        continue
      }
      if (atDepot(w, s)) {
        if (s.waitingFuel == null) loadBackhaul(w, s, batch)
        continue
      }
      const back = turnAround(w, s)
      if (back) {
        if (back.waitingFuel == null && !back.returnRoute)
          loadBackhaul(w, back, batch)
        continue
      }
      dockHull(w, s)
    }
    delete w.ships[id]
  }
}
