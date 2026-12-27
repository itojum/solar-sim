import { retryStudies } from './retryStudy'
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
import { START_DAY, YEAR, dvLimit, record, relationKey } from './core'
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
    // Disembarkation moves these berths into the home port's away list.
    if (sailing && ship.originId && ship.berths)
      sailing[ship.originId] = (sailing[ship.originId] ?? 0) + ship.berths
    // Guests occupy a bed at the host and retain a place at home.
    if (ship.originId && ship.travel !== 'migration')
      beds[ship.originId] = (beds[ship.originId] ?? 0) + ship.passengers
    if (ship.targetId && ship.route && ship.travel !== 'return') {
      beds[ship.targetId] = (beds[ship.targetId] ?? 0) + ship.passengers
      if (inbound && ship.travel === 'migration')
        inbound[ship.targetId] = (inbound[ship.targetId] ?? 0) + ship.passengers
    }
  }
  return beds
}
export function vacancies(w: World, target: Base, beds = reservedBeds(w)) {
  return Math.max(
    0,
    Math.floor(
      usableCapacity(target, w.factions[target.ownerId]) -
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
  if (!shuttle) ship.readyDay = ready
  ship.purpose = tourist ? tourPurpose : '既存拠点への移住'
  if (returnCost) ship.returnCost = returnCost
  ship.name = ship.name.replace('輸送船', tourist ? '観光船' : '移住船')
  ship.travel = trip
  ship.passengers = n
  if (back) ship.returnRoute = back
  boardSkills(origin, ship)
  origin.population -= n
  if (!tourist) boardMigrants(w, ship)
  if (!tourist && origin.demography) origin.demography.outgoing += n
  residentsChanged(origin, owner)
  return ship
}

// Guests stay associated with their passenger manifest. visitors is an occupancy
// counter, never a second population. Transfers do not create or delete people.
function disembark(w: World, s: Ship, b: Base, leg = 0) {
  if (b.status === 'abandoned') revive(w, b)
  landSavings(b, s)
  // The liner itself belongs to its home port and flies back empty.
  const home = w.bases[s.originId!]
  if (s.berths && home?.liners)
    home.liners.away.push({ day: w.day + leg, seats: s.berths })
  endMigration(w, s, b)
  b.population += s.passengers
  if (
    b.demography &&
    (s.travel === 'migration' ||
      (s.travel === 'return' && s.purpose !== tourPurpose))
  )
    b.demography.incoming += s.passengers
  landSkills(w, b, s)
  residentsChanged(b, w.factions[b.ownerId])
  delete w.ships[s.id]
}

function returnHome(w: World, s: Ship, host: Base, home: Base) {
  if (home.blockade || (s.stayUntil !== undefined && host.blockade)) return
  const owner = onboard(w.factions[s.ownerId], s.engine)
  let route = s.returnRoute
  if (!route || route.depart < w.day) {
    route = transfer(w, host.bodyId, home.bodyId, owner) ?? undefined
    if (!route) return
    s.returnRoute = route
  }
  if (route.depart > w.day) {
    if (s.stayUntil !== undefined) s.stayUntil = route.depart
    return
  }
  if (!fundReturn(w, s, home, route, host.kind === 'station')) return
  if (s.stayUntil !== undefined) {
    host.visitors = Math.max(0, (host.visitors ?? 0) - s.passengers)
    delete s.stayUntil
  }
  s.travel = 'return'
  s.targetId = home.id
  s.route = route
  s.dvLeft = dvLimit(owner) - route.dv
  delete s.returnRoute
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
      // If a ship missed its window, retry monthly rather than solving daily.
      const due = s.returnRoute?.depart ?? s.stayUntil
      if (due !== undefined && w.day < due) continue
      if (w.day !== due && (w.day - START_DAY) % 30 !== 0) continue
      returnHome(w, s, target, home)
      continue
    }
    if (w.day <= route.depart) {
      if (
        s.travel !== 'return' &&
        (home.blockade ||
          home.ownerId !== s.ownerId ||
          !admits(w, s.ownerId, target, s.travel))
      ) {
        disembark(w, s, home)
      }
      continue
    }
    s.bodyId = route.to
    if (s.travel === 'return') {
      if (home.blockade) continue
      disembark(w, s, home)
      record(
        w,
        'travel',
        s.name + 'の乗客' + s.passengers + '人が' + home.name + 'に帰還',
        [home.ownerId, home.id],
        home.bodyId,
      )
      continue
    }
    delete s.route
    if (
      !admits(w, s.ownerId, target, s.travel) ||
      target.population + (target.visitors ?? 0) + s.passengers >
        usableCapacity(target, w.factions[target.ownerId])
    ) {
      record(
        w,
        'travel',
        target.name + 'が入港を停止。' + s.name + 'は帰還へ',
        [s.ownerId, target.id],
        target.bodyId,
      )
      s.travel = 'return'
      delete s.returnRoute
      returnHome(w, s, target, home)
      continue
    }
    const actors = [s.ownerId, target.ownerId, target.id, home.id]
    if (s.travel === 'migration') {
      const { passengers } = s
      disembark(w, s, target, route.arrive - route.depart)
      // Regular sailings are news only where they change the town.
      if (s.berths && passengers < 0.02 * target.population) continue
      record(
        w,
        'migration',
        home.name +
          'から' +
          target.name +
          'に' +
          s.passengers +
          (s.evacuation ? '人が避難' : '人が移住'),
        actors,
        target.bodyId,
      )
    } else {
      s.stayUntil = s.returnRoute?.depart ?? w.day + 14
      target.visitors = (target.visitors ?? 0) + s.passengers
      record(
        w,
        'travel',
        home.name +
          'から観光客' +
          s.passengers +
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
  const refuges = Object.values(w.bases).filter(
    (b) =>
      b !== origin &&
      admits(w, owner.id, b, 'migration') &&
      usableCapacity(b, w.factions[b.ownerId]) > b.population,
  )
  const rank = (b: Base) =>
    (b.ownerId === owner.id ? 4 : 0) +
    (isLocal(origin.bodyId, b.bodyId) ? 2 : 0) +
    Number(b.kind === 'city')
  const target = refuges.sort((a, b) => rank(b) - rank(a))[0]
  if (!target) return
  const route = transfer(w, origin.bodyId, target.bodyId, owner)
  if (!route) return
  const n = Math.min(
    Math.floor(origin.population),
    origin.escapeSeats ?? Math.floor(origin.population),
    20000 * owner.tech.life,
    vacancies(w, target),
  )
  if (!n) return
  const cost = costForLeg(owner, route, 'cargo', {
    reused: true,
    passengers: n,
    port: origin,
    orbit: origin.kind === 'station',
  })
  if (!spendNational(w, owner.id, cost, origin)) return
  const s = launch(w, 'cargo', owner, origin, route, target.id, cost)
  s.purpose = '避難輸送'
  s.passengers = n
  s.travel = 'migration'
  s.evacuation = true
  boardMigrants(w, s)
  s.name = s.name.replace('輸送船', '避難船')
  boardSavings(origin, s)
  retryStudies.get(w)?.evacuate(origin, n)
  origin.escapeSeats = (origin.escapeSeats ?? Math.floor(origin.population)) - n
  boardSkills(origin, s)
  origin.population -= n
  if (origin.demography) origin.demography.outgoing += n
  record(
    w,
    'migration',
    origin.name + 'から' + target.name + 'へ' + n + '人が避難船に乗船',
    [owner.id, origin.id, target.id, s.id],
    origin.bodyId,
  )
  if (origin.population < 1) abandon(w, origin, '全住民の退避')
  else refresh(origin, owner)
  return s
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
    if (s?.travel && !s.berths && s.ownerId === f.id) return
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
