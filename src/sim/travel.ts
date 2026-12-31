import { berthMask, shipRow, clearShipNumber, removeShip, setShipNumber, shipNumber } from './shipColumns'
import { baseIndex, regionKey } from './baseIndex'
import { boardMigrants, endMigration } from './movementHistory'
import { shipGroups, shipIds } from './shipIds'
import { pantry } from './spoilage'
import { boardSavings, landSavings } from './baggage'
import { serviceAccess } from './services'
import { localTech } from './localTech'
import { appeal } from './migration'
import { recruitment } from './immigration'
import { onboard } from './depot'
import { boardSkills, landSkills } from './labs'
import { commission, readyDay } from './missionYard'
import { usableCapacity } from './habitat'
import { canTour, canAcceptResidents, abandon, revive } from './stability'
import { costForLeg, combine, fundReturn } from './shipCosts'
import { spendNational } from './national'
import type { Base, Faction, Ship, World } from './types'
import {
  START_DAY,
  YEAR,
  dvLimit,
  record,
  relationKey,
  resources,
} from './core'
import { launch, transfer } from './logistics'
import { refresh, residentsChanged } from './economy'
import { isLocal } from '../orbit'

type Trip = 'tour' | 'migration'
const tourPurpose = '往復観光'

function openPort(target: Base) {
  return (
    !target.unmanned &&
    !target.blockade &&
    target.population > 0 &&
    target.status !== 'evacuating' &&
    target.status !== 'abandoned'
  )
}

// A change of owner, a declaration of war, or a blockade can revoke admission in transit.
// Repatriation only requires an open home port, irrespective of the new government.
export function admits(w: World, ownerId: string, target: Base, trip: Trip) {
  if (
    (trip === 'tour' ? !canTour(w, target) : !canAcceptResidents(w, target)) ||
    !openPort(target) ||
    target.unrest >= (trip === 'tour' ? 55 : 75)
  )
    return false
  const host = target.ownerId
  if (host === ownerId) return true
  if (
    (w.relations[relationKey(ownerId, host)] ?? 0) < (trip === 'tour' ? 20 : 10)
  )
    return false
  return !w.wars.some(
    (war) =>
      (war.attacker === host && war.defender === ownerId) ||
      (war.defender === host && war.attacker === ownerId),
  )
}

// Beds spoken for by travellers, per town. One pass over the fleet serves
// every town compared on the same day.
export function reservedBeds(
  w: World,
  inbound?: Record<string, number>,
  sailing?: Record<string, number>,
) {
  const beds: Record<string, number> = {}
  for (const id of shipGroups(w)?.travelers ?? shipIds(w)) {
    const ship = w.ships[id]
    if (!ship?.travel) continue
    const row = shipRow(ship)
    const people = row ? row.fleet.data.columns.passengers[row.id] : ship.passengers
    const berths = sailing && (row
      ? (row.fleet.data.columns.present[row.id] & berthMask) && row.fleet.data.columns.berths[row.id]
      : ship.berths)
    // Disembarkation moves these berths into the home port's away list.
    if (sailing && ship.originId && berths)
      sailing[ship.originId] = (sailing[ship.originId] ?? 0) + berths
    // Guests occupy a bed at the host and retain a place at home.
    if (ship.originId && ship.travel !== 'migration')
      beds[ship.originId] = (beds[ship.originId] ?? 0) + people
    if (ship.targetId && ship.route && ship.travel !== 'return') {
      beds[ship.targetId] = (beds[ship.targetId] ?? 0) + people
      if (inbound && ship.travel === 'migration')
        inbound[ship.targetId] = (inbound[ship.targetId] ?? 0) + people
    }
  }
  return beds
}
export function vacancies(
  w: World,
  target: Base,
  beds = reservedBeds(w),
  housing = usableCapacity(target, w.factions[target.ownerId]),
) {
  return Math.max(
    0,
    Math.floor(
      housing -
        target.population -
        (target.visitors ?? 0) -
        (beds[target.id] ?? 0),
    ),
  )
}

export function bookTrip(
  w: World,
  origin: Base,
  target: Base,
  trip: Trip,
): Ship | undefined {
  if (
    origin.id === target.id ||
    !openPort(origin) ||
    (trip === 'tour' ? !canTour(w, origin) : !canAcceptResidents(w, origin)) ||
    !admits(w, origin.ownerId, target, trip)
  )
    return
  if (
    origin.stock.fuel < origin.reserves.fuel * 0.025 ||
    target.stock.food + pantry(target) <= 0 ||
    target.stock.water <= 0
  )
    return
  const owner = w.factions[origin.ownerId]
  const tourist = trip === 'tour'
  const recruitmentRate = tourist ? 0 : recruitment(w, target)
  const tech = localTech(origin, owner)
  const seats = tourist
    ? Math.min(
        60 * tech.life,
        (4 + target.population * 0.025) *
          (0.4 + 0.6 * serviceAccess(target, '旅客・観光')),
      )
    : Math.min(
        1800 * (tech.shipbuilding ?? 1) * Math.sqrt(tech.life),
        12 +
          target.population *
            Math.min(
              0.12,
              0.025 +
                0.045 * recruitmentRate +
                Math.max(0, origin.unrest - target.unrest) * 0.002,
            ),
      )
  const n = Math.floor(
    Math.min(
      seats,
      origin.population * (tourist ? 0.002 : 0.008),
      vacancies(w, target),
    ),
  )
  if (n < 1) return
  // Earth starts with an existing orbital shuttle service. Interplanetary
  // passenger voyages need a new hull and a scheduled launch window.
  const shuttle = origin.bodyId === 'earth' && target.bodyId === 'earth'
  const ready = shuttle ? w.day : readyDay(w, origin, owner, 'passenger')
  if (!ready) return
  const out = transfer({ day: ready }, origin.bodyId, target.bodyId, owner)
  if (!out) return
  // Secure a feasible return and prepay the whole itinerary before anyone boards.
  const back = tourist
    ? transfer(
        { ...w, day: out.arrive + 14 },
        target.bodyId,
        origin.bodyId,
        owner,
      )
    : undefined
  if (tourist && (!back || back.arrive - w.day > 4 * YEAR)) return
  const outbound = costForLeg(owner, out, 'cargo', {
    reused: shuttle,
    passengers: n,
    port: origin,
    orbit: origin.kind === 'station',
  })
  const returnCost = back
    ? costForLeg(owner, back, 'cargo', {
        passengers: n,
        returning: true,
        stayDays: back.depart - out.arrive,
        orbit: target.kind === 'station',
      })
    : undefined
  const cost = returnCost ? combine(outbound, returnCost) : outbound
  const pay = () => spendNational(w, owner.id, cost, origin)
  if (!(shuttle ? pay() : commission(origin, outbound.metal, ready, pay)))
    return
  const ship = launch(w, 'cargo', owner, origin, out, target.id, cost)
  if (!shuttle) setShipNumber(ship, 'readyDay', ready)
  ship.purpose = tourist ? tourPurpose : '既存拠点への移住'
  if (returnCost) ship.returnCost = returnCost
  ship.name = ship.name.replace('輸送船', tourist ? '観光船' : '移住船')
  ship.travel = trip
  setShipNumber(ship, 'passengers', n)
  if (back) ship.returnRoute = back
  boardSkills(origin, ship, n)
  origin.population -= n
  if (!tourist) boardMigrants(w, ship)
  if (!tourist && origin.demography) origin.demography.outgoing += n
  residentsChanged(origin, owner)
  return ship
}

// Guests stay associated with their passenger manifest. visitors is an occupancy
// counter, never a second population. Transfers do not create or delete people.
function disembark(w: World, s: Ship, b: Base, people: number, leg = 0) {
  if (b.status === 'abandoned') revive(w, b)
  landSavings(b, s)
  // The liner itself belongs to its home port and flies back empty.
  const berths = shipNumber(s, 'berths')
  const home = w.bases[s.originId!]
  if (berths && home?.liners)
    home.liners.away.push({ day: w.day + leg, seats: berths })
  endMigration(w, s, b)
  b.population += people
  if (
    b.demography &&
    (s.travel === 'migration' ||
      (s.travel === 'return' && s.purpose !== tourPurpose))
  )
    b.demography.incoming += people
  landSkills(w, b, s, false, people)
  residentsChanged(b, w.factions[b.ownerId])
  removeShip(w.ships, s.id)
  return berths
}

function returnHome(w: World, s: Ship, host: Base, home: Base) {
  if (home.blockade || (shipNumber(s, 'stayUntil') !== undefined && host.blockade)) return
  const owner = onboard(w.factions[s.ownerId], shipNumber(s, 'engine'))
  let route = s.returnRoute
  if (!route || route.depart < w.day) {
    route = transfer(w, host.bodyId, home.bodyId, owner) ?? undefined
    if (!route) return
    s.returnRoute = route
  }
  if (route.depart > w.day) {
    if (shipNumber(s, 'stayUntil') !== undefined) setShipNumber(s, 'stayUntil', route.depart)
    return
  }
  if (!fundReturn(w, s, home, route, host.kind === 'station')) return
  if (shipNumber(s, 'stayUntil') !== undefined) {
    host.visitors = Math.max(0, (host.visitors ?? 0) - shipNumber(s, 'passengers'))
    clearShipNumber(s, 'stayUntil')
  }
  s.travel = 'return'
  s.targetId = home.id
  s.route = route
  setShipNumber(s, 'dvLeft', dvLimit(owner) - route.dv)
  delete s.returnRoute
}

// Reuse one snapshot of reservations for all candidates. Original order
// breaks ties so an unchanged save will choose the same refuge on replay.
function refuges(w: World, owner: string, from: string, group?: number) {
  const beds = reservedBeds(w)
  const ports: { b: Base; room: number; rank: number }[] = []
  for (const b of baseIndex(w).all) {
    if (!admits(w, owner, b, 'migration')) continue
    const room = vacancies(w, b, beds)
    if (room < (group ?? 1)) continue
    const rank =
      (group !== undefined && b.bodyId === from ? 8 : 0) +
      (b.ownerId === owner ? 4 : 0) +
      (isLocal(from, b.bodyId) ? 2 : 0) +
      Number(b.kind === 'city')
    ports.push({ b, room, rank })
  }
  return ports.sort((a, b) => b.rank - a.rank)
}

// Evacuees may no longer have a home to return to. Try a landing on
// this body first. A further transfer needs stores on the current body.
function divert(w: World, s: Ship) {
  s.travel = 'migration'
  delete s.returnRoute
  const owner = onboard(w.factions[s.ownerId], shipNumber(s, 'engine'))
  const ports = refuges(w, s.ownerId, s.bodyId, shipNumber(s, 'passengers'))
  const supply = baseIndex(w)
    .byRegion.get(regionKey(s.ownerId, s.bodyId))
    ?.find(openPort)
  const checked = new Set<string>()
  for (const { b } of ports) {
    // Accepting ports fund local shuttles. Further voyages draw on the
    // owner's stores where the passengers are, once per destination body.
    const local = b.bodyId === s.bodyId
    const depot = local ? b : supply
    if (!depot) return
    if (!local) {
      if (checked.has(b.bodyId)) continue
      checked.add(b.bodyId)
    }
    const route = transfer(w, s.bodyId, b.bodyId, owner)
    if (!route) continue
    const cost = costForLeg(owner, route, 'cargo', {
      reused: true,
      passengers: shipNumber(s, 'passengers'),
      orbit: true,
      stayDays: route.depart - w.day,
    })
    if (!spendNational(w, depot.ownerId, cost, depot, true)) continue
    s.cost = s.cost ? combine(s.cost, cost) : cost
    s.targetId = b.id
    s.route = route
    setShipNumber(s, 'dvLeft', dvLimit(owner) - route.dv)
    record(
      w,
      'travel',
      s.name + 'の避難先を' + b.name + 'に変更',
      [s.ownerId, b.id, s.id],
      b.bodyId,
    )
    return
  }
}

function canLand(w: World, s: Ship, target: Base, trip: Trip, passengers: number) {
  return (
    admits(w, s.ownerId, target, trip) &&
    target.population + (target.visitors ?? 0) + passengers <=
      usableCapacity(target, w.factions[target.ownerId])
  )
}

export function advanceTravel(w: World, ids = Object.keys(w.ships)) {
  for (const id of ids) {
    const s = w.ships[id]
    if (!s) continue
    if (!s.travel) continue
    const route = s.route
    if (route && route.depart < w.day && w.day < route.arrive) continue
    const target = w.bases[s.targetId!],
      home = w.bases[s.originId!]
    if (!route) {
      if (s.evacuation) {
        // This also releases old saves waiting for an unfundable return.
        if ((w.day - START_DAY) % 30 === 0) divert(w, s)
        continue
      }
      // If a ship missed its window, retry monthly rather than solving daily.
      const due = s.returnRoute?.depart ?? shipNumber(s, 'stayUntil')
      if (due !== undefined && w.day < due) continue
      if (w.day !== due && (w.day - START_DAY) % 30 !== 0) continue
      returnHome(w, s, target, home)
      continue
    }
    if (w.day <= route.depart) {
      if (
        !s.evacuation &&
        s.travel !== 'return' &&
        (home.blockade ||
          home.ownerId !== s.ownerId ||
          !admits(w, s.ownerId, target, s.travel))
      ) {
        disembark(w, s, home, shipNumber(s, 'passengers'))
      }
      continue
    }
    s.bodyId = route.to
    // Snapshot occupancy before disembarkation releases this sailing's row.
    const row = shipRow(s)
    const passengers = row ? row.fleet.data.columns.passengers[row.id] : s.passengers
    if (
      s.travel === 'return' &&
      s.evacuation &&
      !canLand(w, s, home, 'migration', passengers)
    ) {
      delete s.route
      divert(w, s)
      continue
    }
    if (s.travel === 'return') {
      if (home.blockade) continue
      disembark(w, s, home, passengers)
      record(
        w,
        'travel',
        s.name + 'の乗客' + passengers + '人が' + home.name + 'に帰還',
        [home.ownerId, home.id],
        home.bodyId,
      )
      continue
    }
    delete s.route
    if (!canLand(w, s, target, s.travel, passengers)) {
      record(
        w,
        'travel',
        target.name +
          'が入港を停止。' +
          s.name +
          (s.evacuation ? 'は避難先を再探索' : 'は帰還へ'),
        [s.ownerId, target.id],
        target.bodyId,
      )
      if (s.evacuation) {
        divert(w, s)
        continue
      }
      s.travel = 'return'
      delete s.returnRoute
      returnHome(w, s, target, home)
      continue
    }
    const actors = [s.ownerId, target.ownerId, target.id, home.id]
    if (s.travel === 'migration') {
      const berths = disembark(w, s, target, passengers, route.arrive - route.depart)
      // Regular sailings are news only where they change the town.
      if (berths && passengers < 0.02 * target.population) continue
      record(
        w,
        'migration',
        home.name +
          'から' +
          target.name +
          'に' +
          passengers +
          (s.evacuation ? '人が避難' : '人が移住'),
        actors,
        target.bodyId,
      )
    } else {
      setShipNumber(s, 'stayUntil', s.returnRoute?.depart ?? w.day + 14)
      target.visitors = (target.visitors ?? 0) + passengers
      record(
        w,
        'travel',
        home.name +
          'から観光客' +
          passengers +
          '人が' +
          target.name +
          'を訪問',
        actors,
        target.bodyId,
      )
    }
  }
}

// Send a real ship to an open refuge. Only a solvent national depot can
// cover emergency provisions when local food and energy are exhausted.
export function evacuate(w: World, origin: Base) {
  if (
    origin.status !== 'evacuating' ||
    origin.blockade ||
    origin.population < 1
  )
    return
  const owner = w.factions[origin.ownerId]
  const prepared = Math.max(
    0,
    Math.floor(origin.escapeSeats ?? origin.population),
  )
  const booking = fundEvacuation(w, owner, origin, prepared)
  if (!booking) return
  const { target, n, route, cost } = booking
  const s = launch(w, 'cargo', owner, origin, route, target.id, cost)
  s.purpose = '避難輸送'
  setShipNumber(s, 'passengers', n)
  s.travel = 'migration'
  s.evacuation = true
  boardMigrants(w, s)
  s.name = s.name.replace('輸送船', '避難船')
  boardSavings(origin, s)
  origin.escapeSeats = Math.max(0, prepared - n)
  boardSkills(origin, s, n)
  origin.population -= n
  if (origin.demography) origin.demography.outgoing += n
  record(
    w,
    'migration',
    origin.name + 'から' + target.name + 'へ' + n + '人が避難船に乗船',
    [owner.id, origin.id, target.id, s.id],
    origin.bodyId,
  )
  if (origin.population < 1) abandon(w, origin, '全住民の退避', n)
  else {
    origin.evacuationBoardings = (origin.evacuationBoardings ?? 0) + n
    refresh(origin, owner)
  }
  return s
}

function fundEvacuation(
  w: World,
  owner: Faction,
  origin: Base,
  prepared: number,
) {
  const checked = new Set<string>()
  for (const { b: target, room } of refuges(w, owner.id, origin.bodyId)) {
    if (checked.has(target.bodyId)) continue
    checked.add(target.bodyId)
    const route = transfer(w, origin.bodyId, target.bodyId, owner)
    if (!route) continue
    let n = Math.min(
      Math.floor(origin.population),
      20000 * owner.tech.life,
      room,
    )
    // Existing lifeboats only need refitting. Pay the extra fabrication
    // share of a full passenger hull when the colony has outgrown them.
    for (let cut = 0; cut <= 3 && n > 0; cut++) {
      const manifest = {
        passengers: n,
        port: origin,
        orbit: origin.kind === 'station',
        stayDays: route.depart - w.day,
      }
      const cost = costForLeg(owner, route, 'cargo', {
        ...manifest,
        reused: true,
      })
      if (n > prepared) {
        const full = costForLeg(owner, route, 'cargo', manifest)
        const extra = (n - prepared) / n
        for (const r of resources) cost[r] += extra * (full[r] - cost[r])
      }
      if (!spendNational(w, owner.id, cost, origin)) {
        n = prepared && prepared < n ? prepared : Math.floor(n / 2)
        continue
      }
      return { target, n, route, cost }
    }
  }
}

// Faction decisions remain on the monthly AI schedule. Score a single candidate
// before the Lambert search so route planning does not grow quadratically.
export function scheduleTravel(w: World, f: Faction, homes: Base[]) {
  for (const b of homes) {
    if (b.status !== 'evacuating' || (b.criticalMonths ?? 0) % 3 !== 1) continue
    if (
      !Object.values(w.ships).some((s) => s.evacuation && s.originId === b.id)
    )
      evacuate(w, b)
  }
  const month = Math.floor((w.day - START_DAY) / 30)
  const phase = month + Number(f.id.slice(1)) * 5
  const interval = f.values.trade > 65 ? 15 : 19
  if ((phase - 1) % interval !== 0) return
  for (const id of shipGroups(w)?.travelers ?? shipIds(w)) {
    const s = w.ships[id]
    if (s?.travel && !shipNumber(s, 'berths') && s.ownerId === f.id) return
  }
  const trip: Trip = Math.floor(phase / interval) % 2 ? 'migration' : 'tour'
  const ports = homes.filter(
    (b) =>
      openPort(b) &&
      (trip === 'tour' ? canTour(w, b) : canAcceptResidents(w, b)) &&
      b.population >= 500 &&
      b.stock.fuel > b.reserves.fuel * 0.025,
  )
  if (!ports.length) return
  const turn = Math.floor(phase / interval)
  const origin = ports[turn % ports.length]
  let best: Base | undefined,
    bestScore = -Infinity
  for (const id in w.bases) {
    const b = w.bases[id]
    if (
      b === origin ||
      !admits(w, f.id, b, trip) ||
      usableCapacity(b, w.factions[b.ownerId]) -
        b.population -
        (b.visitors ?? 0) <
        2 ||
      b.stock.food + pantry(b) <= 0 ||
      b.stock.water <= 0 ||
      // Emigrants to other worlds book with a passenger line.
      (trip === 'migration' && b.bodyId !== origin.bodyId)
    )
      continue
    // Same-body surface migration is cleared monthly without a vessel.
    if (
      b.bodyId === origin.bodyId &&
      !b.ring &&
      !origin.ring &&
      b.kind !== 'station' &&
      origin.kind !== 'station'
    )
      continue
    const trust =
      f.id === b.ownerId ? 100 : w.relations[relationKey(f.id, b.ownerId)]
    const room = 1 - b.population / usableCapacity(b, w.factions[b.ownerId])
    const preference = (turn * 37 + Number(id.slice(1)) * 53 + w.seed) % 97
    const nearby = isLocal(origin.bodyId, b.bodyId)
    const score =
      0.35 * trust +
      room * (trip === 'migration' ? 45 : 10) -
      b.unrest +
      (nearby ? 15 : 0) +
      (trip === 'migration'
        ? appeal(b, room) * 0.6 + preference * 0.18 + 12 * recruitment(w, b)
        : preference * 0.65)
    if (score > bestScore) {
      bestScore = score
      best = b
    }
  }
  if (best) bookTrip(w, origin, best, trip)
}
