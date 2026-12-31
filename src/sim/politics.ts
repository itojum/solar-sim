import { removeShip, setShipNumber, shipNumber } from './shipColumns'
import { closeGenerations } from './generationsWasm'
import { engine } from '../wasm/engine'
import { agreePeace } from './postwar'
import { impediment, reviewsRequired, supportMonths } from './independence'
import { baseIndex, invalidateBases } from './baseIndex'
import { onboard } from './depot'
import { inheritKnowledge } from './technology'
import { changeSovereignty } from './sovereignty'
import { commission, readyDay } from './missionYard'
import { costForLeg, fundReturn } from './shipCosts'
import { spendNational } from './national'
import { dvLimit } from './core'
import type { Base, Faction, World, Ship } from './types'
import {
  newFaction,
  roll,
  pick,
  record,
  clamp,
  relationKey,
  START_DAY,
  YEAR,
  addPerson,
  retire,
  roles,
} from './core'
import { power, refresh } from './economy'
import { launch, transfer, deployment } from './logistics'

function rebelName(w: World, b: Base) {
  // Keep the settlement's spelling, including after a transfer of ownership.
  const stem =
    b.name.replace(/(軌道居住区|無人採掘基地|基地)(第[0-9]+区)?$/, '$2') ||
    b.name
  const used = new Set(Object.values(w.factions).map((f) => f.name))
  const name = stem + '自治領'
  if (!used.has(name)) return name
  for (let n = 2; ; n++) {
    const next = stem + '第' + n + '自治領'
    if (!used.has(next)) return next
  }
}
function rebelColor(w: World) {
  // Golden-angle hue spacing expressed in sRGB hex for use in both renderers.
  const h = Object.keys(w.factions).length * 0.381966
  return (
    '#' +
    [0, 2, 1]
      .map((i) =>
        Math.round(176 + 76 * Math.cos(Math.PI * 2 * (h + i / 3)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
export function secede(w: World, b: Base, f: Faction) {
  if (impediment(w, b, f)) {
    b.independence = undefined
    return
  }
  const last = b.independence
  if (last?.owner === f.id && w.day - last.day < 30) return
  const months = supportMonths(w, b) + 1
  const local = w.autonomyStudy?.sites[b.id]
  if (months === 1 && local) local.campaigns++
  if (months < reviewsRequired) {
    b.independence = { owner: f.id, day: w.day, months }
    return
  }
  b.independence = undefined
  if (local) local.secessions++
  const child = newFaction(w, rebelName(w, b), b.id, rebelColor(w), f)
  inheritKnowledge(child, b, f)
  w.relations[relationKey(child.id, f.id)] = -90
  b.ownerId = child.id
  invalidateBases(w)
  b.identity = 0
  b.unrest = 14
  refresh(b, child)
  addPerson(w, child, '指導者')
  record(
    w,
    'independence',
    b.name + 'が' + f.name + 'から独立し、' + child.name + 'が成立',
    [child.id, f.id, b.id],
    b.bodyId,
  )
}

function canFight(w: World, f: Faction) {
  return (
    !f.mergedInto &&
    f.truce < w.day &&
    !w.wars.some((x) => x.attacker === f.id || x.defender === f.id)
  )
}
export function diplomacy(w: World, f: Faction, homes: Base[]) {
  if (
    !homes.some((b) => b.status !== 'abandoned' && b.status !== 'evacuating') ||
    !canFight(w, f)
  )
    return
  const shortage = homes.some((b) => b.unrest > 42)
  if (roll(w) > 0.21 / Math.max(4, Object.keys(w.factions).length)) return
  const others = Object.values(w.factions).filter(
    (x) =>
      x !== f &&
      x.overlordId !== f.id &&
      f.overlordId !== x.id &&
      canFight(w, x),
  )
  if (!others.length) return
  const other = pick(w, others)
  const key = relationKey(f.id, other.id)
  const targets = (baseIndex(w).byOwner.get(other.id) ?? []).filter(
    (x) => x.status !== 'abandoned' && x.status !== 'evacuating',
  )
  if (!targets.length) return
  const frontier = targets.filter((x) => x.kind === 'colony')
  const competing = frontier.find((x) =>
    homes.some((b) => b.bodyId === x.bodyId),
  )
  const choices = frontier.length ? frontier : targets
  let target: Base
  if (engine?.world) {
    const out = engine.world.run(
      23,
      [
        w.rngState,
        w.day - START_DAY,
        +!!competing,
        +shortage,
        f.values.military,
        f.values.trade,
        w.relations[key],
        w.treaties?.[key]?.restraint ?? 0,
        choices.length,
      ],
      3,
    )
    w.rngState = out[0]
    w.relations[key] = out[1]
    if (out[2] < 0) return
    target = competing ?? choices[out[2]]
  } else {
    const grievance =
      (competing ? 12 : 0) +
      (shortage ? 9 : 0) +
      f.values.military * 0.055 -
      f.values.trade * 0.047
    const before = w.relations[key]
    const restraint = before >= -15 ? (w.treaties?.[key]?.restraint ?? 0) : 0
    const after = (w.relations[key] = clamp(
      before +
        roll(w) * 16 -
        8 -
        grievance +
        Math.max(0, grievance) * restraint,
      100,
      -100,
    ))
    if (after > -57 || w.day < START_DAY + YEAR * 12) return
    target = competing ?? pick(w, choices)
  }
  const cause =
    other.parentId === f.id || f.parentId === other.id
      ? '独立を巡る対立'
      : shortage
        ? '資源の争奪'
        : '航路の支配権'
  declareWar(w, f, homes, target, cause)
}

export function declareWar(
  w: World,
  f: Faction,
  homes: Base[],
  target: Base,
  cause: string,
) {
  const defender = w.factions[target.ownerId]
  if (
    f.overlordId ||
    defender.overlordId === f.id ||
    f === defender ||
    !canFight(w, f) ||
    !canFight(w, defender)
  )
    return
  const mission = deployment(w, f, homes, target.bodyId)
  if (!mission) return
  const { origin, route } = mission
  const strength = power(w, f) * (0.45 + 0.3 * roll(w))
  const cost = costForLeg(f, route, 'warship', {
    strength,
    stayDays: 360,
    port: origin,
    orbit: origin.kind === 'station',
  })
  const ready = readyDay(w, origin, f, 'warship')
  if (
    !ready ||
    !commission(origin, cost.metal, ready, () =>
      spendNational(w, f.id, cost, origin),
    )
  )
    return
  const ship = launch(w, 'warship', f, origin, route, target.id, cost)
  setShipNumber(ship, 'readyDay', ready)
  setShipNumber(ship, 'strength', strength)
  ship.purpose = cause
  w.wars.push({
    attacker: f.id,
    defender: defender.id,
    targetId: target.id,
    prewarDamage: target.damage,
    started: w.day,
    supply: 100,
    shipId: ship.id,
    siege: 0,
    cause,
  })
  record(
    w,
    'war',
    f.name +
      'が' +
      defender.name +
      'に宣戦布告（' +
      cause +
      '）。' +
      origin.name +
      'から遠征艦隊を派遣',
    [f.id, defender.id, target.id, ship.id],
    target.bodyId,
  )
}
function homePort(w: World, ship: Ship) {
  const origin = ship.originId ? w.bases[ship.originId] : undefined
  return origin?.ownerId === ship.ownerId &&
    origin.status !== 'abandoned' &&
    origin.status !== 'evacuating'
    ? origin
    : w.bases[w.factions[ship.ownerId].capitalId]
}

// Only surviving hulls return. A fleet must secure a launch window and
// refit supplies before leaving the siege orbit.
function returnHome(w: World, ship: Ship) {
  const f = onboard(w.factions[ship.ownerId], shipNumber(ship, 'engine')),
    home = homePort(w, ship)
  ship.returning = true
  ship.targetId = home.id
  const route = transfer(w, ship.bodyId, home.bodyId, f)
  if (!route || !fundReturn(w, ship, home, route)) return
  ship.route = route
  setShipNumber(ship, 'dvLeft', dvLimit(f) - route.dv)
}
// Consecutive, independent sieges share a single random stream. Rebuild
// the remaining rows after peace, or before reusing a target or a hull.
const warWidth = 18
function planConflicts(w: World, start: number) {
  const ships = new Set<string>(), targets = new Set<string>()
  const defence = new Map<string, number>()
  const rows = [w.day, YEAR, w.rngState, 0]
  for (let i = start; i >= 0; i--) {
    const war = w.wars[i], ship = w.ships[war.shipId]
    if (ships.has(war.shipId)) break
    ships.add(war.shipId)
    if (ship.route) {
      const pos = rows.length
      for (let k = 0; k < warWidth; k++) rows.push(0)
      rows[pos] = 1
      rows[pos + 1] = ship.route.depart
      rows[pos + 8] = war.supply
      continue
    }
    const target = w.bases[war.targetId]
    if (targets.has(target.id)) break
    targets.add(target.id)
    const d = w.factions[war.defender], origin = homePort(w, ship)
    if (!defence.has(d.id)) defence.set(d.id, power(w, d))
    rows.push(
      0, 0, 0, defence.get(d.id)!, +!!target.institutions?.ready,
      w.factions[war.attacker].tech.weapons, origin.stock.fuel,
      origin.reserves.fuel, war.supply, shipNumber(ship, 'strength'), target.population,
      +(!target.unmanned && target.status !== 'abandoned' && target.population > 0),
      +(target.kind === 'city'), target.unrest, target.damage, war.siege,
      +(target.kind === 'colony'), +(target.id === d.capitalId),
    )
  }
  const plan = engine!.world!.ledger(111, rows.length, data => data.set(rows))
  w.rngState = plan[2]
  return plan.subarray(4, 4 + warWidth * plan[3])
}

export function conflicts(w: World) {
  for (const ship of Object.values(w.ships))
    if (ship.returning && !ship.route) returnHome(w, ship)
  let plan: Float64Array | undefined
  let cursor = 0
  for (let i = w.wars.length - 1; i >= 0; i--) {
    const war = w.wars[i],
      ship = w.ships[war.shipId]
    const target = w.bases[war.targetId]
    if (engine?.world && (!plan || cursor === plan.length)) {
      plan = planConflicts(w, i)
      cursor = 0
    }
    const row = plan?.subarray(cursor, cursor + warWidth)
    cursor += warWidth
    if (ship.route) {
      if (row) war.supply = row[1]
      else if (ship.route.depart <= w.day) war.supply = Math.max(8, war.supply - 0.8)
      continue
    }
    const a = w.factions[war.attacker],
      d = w.factions[war.defender]
    const inhabited =
      !target.unmanned && target.status !== 'abandoned' && target.population > 0
    let capture: boolean
    if (row) {
      war.supply = row[1]
      setShipNumber(ship, 'strength', row[2])
      target.unrest = row[3]
      target.damage = row[4]
      war.siege = row[5]
      if (row[0] !== 2) continue
      capture = !!row[6]
    } else {
      const origin = homePort(w, ship)
      const defence =
        power(w, d) *
        (0.3 + 0.3 * roll(w)) *
        (target.institutions?.ready ? 1.15 : 1)
      war.supply = Math.max(
        0,
        war.supply -
          (a.tech.weapons >= 4 ? 0.8 : 1) *
            (origin.stock.fuel > origin.reserves.fuel * 0.25 ? 4 : 10),
      )
      setShipNumber(ship, 'strength', Math.max(
        0,
        shipNumber(ship, 'strength') - defence * (0.017 + roll(w) * 0.034),
      ))
      if (inhabited) target.unrest = clamp(target.unrest + 1.5)
      // A single spaceport blockade cannot disable every inland district at once.
      const exposed =
        target.kind === 'city'
          ? Math.max(0.12, 1 / Math.sqrt(1 + target.population / 1e7))
          : 1
      target.damage = clamp(
        target.damage + 0.04 * exposed * (target.institutions?.ready ? 0.8 : 1),
        1,
      )
      war.siege += clamp((7 * shipNumber(ship, 'strength')) / Math.max(defence, 1), 24)
      if (war.siege < 100 && war.supply > 0 && shipNumber(ship, 'strength') > 1) continue
      capture =
        war.siege >= 100 &&
        target.kind === 'colony' &&
        target.id !== d.capitalId
    }
    // Copy the outcome before return logistics can reuse the ledger.
    const won = row ? !!row[7] : war.siege >= 100
    const vassal = row ? !!row[8] : won && target.id === d.capitalId
    const survives = row ? !!row[9] : shipNumber(ship, 'strength') > 1
    const truce = row ? row[10] : w.day + YEAR * 4
    plan = undefined
    if (capture) {
      target.ownerId = a.id
      invalidateBases(w)
      target.identity = row ? row[11] : inhabited ? 24 : 0
      if (!row) target.unrest = inhabited ? 42 : 0
      record(
        w,
        'capture',
        a.name + 'が' + target.name + 'を占領',
        [a.id, d.id, target.id],
        target.bodyId,
      )
    }
    const result =
      won ? '停戦協定が成立' : '遠征艦隊の消耗により撤退'
    record(
      w,
      'peace',
      a.name +
        'と' +
        d.name +
        'が講和。' +
        result +
        agreePeace(w, war, won),
      [a.id, d.id, target.id],
      target.bodyId,
    )
    target.blockade = undefined
    refresh(target, w.factions[target.ownerId])
    a.truce = d.truce = truce
    w.relations[relationKey(a.id, d.id)] = -12
    if (survives) returnHome(w, ship)
    else removeShip(w.ships, ship.id)
    w.wars.splice(i, 1)
    if (vassal)
      changeSovereignty(w, 'vassalize', d.id, a.id, 'war')
  }
}

export function generations(w: World) {
  if (engine?.world) return closeGenerations(engine.world, w)
  for (let i = w.activePeople.length - 1; i >= 0; i--) {
    const p = w.people[w.activePeople[i]]
    if (w.day - p.born >= p.lifespan) {
      retire(w, p.id)
      const f = w.factions[p.factionId]
      record(
        w,
        'person',
        f.name + 'の' + p.role + '、' + p.name + 'が死去',
        [f.id, p.id],
        w.bases[f.capitalId].bodyId,
      )
    }
  }
  for (const id in w.factions) {
    const f = w.factions[id]
    if (f.mergedInto) continue
    if (
      roll(w) < 0.006 &&
      baseIndex(w)
        .byOwner.get(id)
        ?.some((b) => b.population >= 1)
    ) {
      const p = addPerson(w, f, pick(w, roles))
      record(
        w,
        'person',
        f.name + 'で' + p.role + 'の' + p.name + 'が台頭',
        [f.id, p.id],
        w.bases[f.capitalId].bodyId,
      )
    }
  }
}
