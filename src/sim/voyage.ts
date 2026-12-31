import { failureMask, waitingMask, shipRow, clearShipNumber, removeShip, setShipNumber, shipNumber } from './shipColumns'
import { engine as wasm } from '../wasm/engine'
import { agreePeace } from './postwar'
import { endMigration } from './movementHistory'
import { voyageCalendar, voyageIds } from './shipIds'
import { landSavings } from './baggage'
import { localTech } from './localTech'
import { cruiseLimit } from '../orbit/drive'
import { reportLoss, underwriting } from './institutions'
import { engineLimit, releaseFuel } from './depot'
import { finishLeg } from './freightHistory'
import { settleContract, settleParcels } from './commerce'
import { recoverCargo } from './diversion'
import { settleTrade } from './market'
import {
  bodyNames,
  clamp,
  dvLimit,
  record,
  relationKey,
  roll,
  YEAR,
} from './core'
import type { Ship, World } from './types'

// A colony's funded landing forecast already includes transit risk.
// Ordinary flights are assessed independently on each outbound/return leg.
export function voyageRisk(w: World, s: Ship) {
  return assess(w, s, false)
}
function assess(w: World, s: Ship, depart: boolean) {
  const r = s.route
  if (!r || s.kind === 'colony') return 0
  if (wasm?.world) {
    const result = wasm.world.run(25, voyageInputs(w, s, depart), 3)
    if (depart) {
      w.rngState = result[1]
      if (result[2] >= 0) setShipNumber(s, 'failureDay', result[2])
      else clearShipNumber(s, 'failureDay')
    }
    return result[0]
  }
  const { port, tech, engine, limit } = voyageConditions(w, s)
  const load = clamp(r.dv / limit, 1)
  const exposure = Math.min(
    0.09,
    0.02 * Math.log1p((r.arrive - r.depart) / YEAR),
  )
  const hazard = (s.kind === 'warship' ? 0.024 : 0) + 0.04 * (port?.damage ?? 0)
  const protection =
    1 -
    0.02 * (port?.institutions?.ai ?? 0) -
    (tech.weapons >= 2 && s.kind === 'cargo' ? 0.04 : 0) -
    0.1 * (engine - 1) -
    0.04 * (tech.navigation - 1) -
    (s.travel ? 0.05 * (tech.life - 1) : 0)
  return clamp(
    (0.003 +
      0.012 * load ** 2 +
      exposure +
      hazard +
      0.055 *
        (s.freighter?.usage?.wear ?? 0) ** 3 *
        (2 - (s.freighter?.service?.paid ?? 1))) *
      protection,
    0.18,
    0.001,
  )
}
function loseShip(w: World, s: Ship) {
  if (s.repatriated) recoverCargo(w, s, false)
  endMigration(w, s)
  reportLoss(w, s)
  const r = s.route!
  const home = s.originId ? w.bases[s.originId] : undefined
  if (home && !home.unmanned)
    home.unrest = clamp(home.unrest + (shipNumber(s, 'passengers') ? 5 : 1))
  const consequence = shipNumber(s, 'passengers')
    ? '乗船者' + shipNumber(s, 'passengers').toLocaleString('ja-JP') + '人が行方不明'
    : s.kind === 'cargo'
      ? s.freighter?.leg === 'empty'
        ? '空荷の船体を喪失'
        : '積荷を喪失'
      : '艦隊を喪失'
  record(
    w,
    'crisis',
    w.factions[s.ownerId].name +
      'の' +
      s.name +
      'が' +
      bodyNames[r.from] +
      '発・' +
      bodyNames[r.to] +
      '行きの航路で遭難。' +
      consequence,
    [s.ownerId, s.id],
    r.to,
  )
  const index = w.wars.findIndex((war) => war.shipId === s.id)
  if (index !== -1) {
    const { attacker, defender, targetId } = w.wars[index]
    const a = w.factions[attacker],
      b = w.factions[defender]
    a.truce = b.truce = w.day + YEAR * 4
    w.relations[relationKey(attacker, defender)] = -12
    const terms = agreePeace(w, w.wars[index], false)
    w.wars.splice(index, 1)
    record(
      w,
      'peace',
      a.name + 'と' + b.name + 'が遠征艦隊の喪失により講和' + terms,
      [attacker, defender, targetId],
      r.to,
    )
  }
  if (home) landSavings(home, s)
  settleParcels(w, s, false)
  if (s.contract) settleContract(w, s, false)
  settleTrade(w, s)
  if (s.freighter) finishLeg(w, s, false)
  releaseFuel(w, s)
  removeShip(w.ships, s.id)
}
export function checkVoyages(w: World) {
  // 出発前・出発当日・到着日以降と寄港中の船だけを後続の処理に渡す。
  // 遭難で船が消えることがあるので、処理の直前にIDで引き直す。
  const ports: string[] = []
  const passengers: string[] = []
  const ids = voyageIds(w)
  const calendar = voyageCalendar(w)
  const { ships, day } = w
  for (let i = 0; i < ids.length; i++) {
    if (calendar && calendar.wake[i] > day) continue
    const id = ids[i]
    const s = ships[id]
    if (!s) {
      // Ship IDs are never reassigned after removal.
      if (calendar) calendar.wake[i] = Infinity
      continue
    }
    const r = s.route
    const row = shipRow(s)
    const a = row?.fleet.data.columns
    const waiting = a ? !!(a.present[row!.id] & waitingMask) : s.waitingFuel != null
    if (!r || day <= r.depart || day >= r.arrive || waiting) {
      if (waiting || (!s.travel && r)) ports.push(id)
      if (s.travel) passengers.push(id)
    }
    if (!r || day < r.depart || day > r.arrive) continue
    // Observe even one-day lunar legs without another fleet or faction scan.
    if (
      s.kind === 'cargo' &&
      !s.travel &&
      !s.delivery &&
      r.from !== r.to
    ) {
      const owner = w.factions[s.ownerId]
      if (owner) owner.lastFreightDay = day
    }
    // The first day *after* departure also covers short one-day shuttles.
    if (s.kind === 'colony' || day === r.depart) continue
    if (!s.checkedLeg || day === r.depart + 1) {
      const leg = r.from + '/' + r.to + '/' + r.depart
      if (s.checkedLeg !== leg) {
        s.checkedLeg = leg
        const risk = assess(w, s, true)
        setShipNumber(s, 'risk', risk)
        underwriting(w, s)
        if (!wasm?.world) {
          clearShipNumber(s, 'failureDay')
          if (roll(w) < risk)
            setShipNumber(s, 'failureDay', day + Math.floor(roll(w) * (r.arrive - day + 1)))
        }
      }
    }
    // Underwriting above can set a failure on this very day.
    const failure = a
      ? a.present[row!.id] & failureMask ? a.failureDay[row!.id] : undefined
      : s.failureDay
    if (failure !== undefined && day >= failure) loseShip(w, s)
    else if (calendar && !waiting && day < r.arrive) {
      // Only sleep after underwriting. Wake on the first day requiring
      // work, including failures on the day of arrival. Keep the freight
      // signal up to date even on days when no ship needs a port check.
      const until = Math.min(r.arrive, failure ?? Infinity)
      if (until <= day + 1) continue
      calendar.wake[i] = until
      if (s.kind === 'cargo' && !s.travel && !s.delivery && r.from !== r.to) {
        const last = calendar.freight.get(s.ownerId) ?? 0
        if (until > last) calendar.freight.set(s.ownerId, until)
      }
    }
  }
  return { ports, passengers }
}

export function voyageInputs(w: World, s: Ship, depart = false) {
  const r = s.route!
  const { port, tech, engine, limit } = voyageConditions(w, s)
  return [
    r.dv,
    limit,
    r.depart,
    r.arrive,
    +(s.kind === 'warship'),
    +(s.kind === 'cargo'),
    port?.damage ?? 0,
    port?.institutions?.ai ?? 0,
    tech.weapons,
    engine,
    tech.navigation,
    s.travel ? tech.life : 1,
    s.freighter?.usage?.wear ?? 0,
    s.freighter?.service?.paid ?? 1,
    w.day,
    depart ? w.rngState : -1,
  ]
}

function voyageConditions(w: World, s: Ship) {
  const r = s.route!
  const f = w.factions[s.ownerId]
  const portId =
    s.returning || s.travel === 'return'
      ? undefined
      : s.contract?.relay
        ? s.freighter?.home
        : s.originId
  const port = portId ? w.bases[portId] : undefined
  const tech = port ? localTech(port, f) : f.tech
  const installed = shipNumber(s, 'engine')
  const engine = installed ?? f.tech.propulsion
  const limit = r.cruise
    ? cruiseLimit(r.cruise.level)
    : installed
      ? engineLimit(engine)
      : dvLimit(f)
  return { port, tech, engine, limit }
}
