import { transferCommitments } from './successionContracts'
import { dispatchStanding } from './standingFleet'
import { canDeploy, canBase } from './armControl'
import { areaOf } from './interestRegions'
import {
  mobilise,
  planStaging,
  releaseAllies,
  reviewPledges,
  separatePeace,
} from './warDiplomacy'
import { allowExpedition, finishReview } from './armistice'
import { openCampaign, participating } from './warOrders'
import { recordWarIncident } from './warIncidents'
import { agreePeace } from './postwar'
import { impediment, reviewsRequired, supportMonths } from './independence'
import { baseIndex, invalidateBases } from './baseIndex'
import { onboard } from './depot'
import { inheritKnowledge } from './technology'
import { changeSovereignty } from './sovereignty'
import { commission, readyDay } from './missionYard'
import { costForLeg, fundReturn } from './shipCosts'
import { missionPrice } from './yardBusiness'
import { payFleet, spendNational } from './national'
import { dvLimit } from './core'
import type { Base, Faction, World, Ship, War } from './types'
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
  if (w.unionLedger) {
    const area = areaOf(b)
    ;(w.unionLedger.homelands ??= {})[child.id] = area ? [area] : []
  }
  inheritKnowledge(child, b, f)
  w.relations[relationKey(child.id, f.id)] = -90
  b.ownerId = child.id
  transferCommitments(w, f.id, child.id, b.id)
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
  return !f.mergedInto && f.truce < w.day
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
  const grievance =
    (competing ? 12 : 0) +
    (shortage ? 9 : 0) +
    f.values.military * 0.055 -
    f.values.trade * 0.047
  const before = w.relations[key]
  const restraint = before >= -15 ? (w.treaties?.[key]?.restraint ?? 0) : 0
  const after = (w.relations[key] = clamp(
    before + roll(w) * 16 - 8 - grievance + Math.max(0, grievance) * restraint,
    100,
    -100,
  ))
  if (after > -57 || w.day < START_DAY + YEAR * 12) return
  target = competing ?? pick(w, choices)
  const cause =
    other.parentId === f.id || f.parentId === other.id
      ? '独立を巡る対立'
      : shortage
        ? '資源の争奪'
        : '航路の支配権'
  declareWar(w, f, homes, target, cause)
}

function commissionExpedition(
  w: World,
  f: Faction,
  homes: Base[],
  target: Base,
  cause: string,
) {
  const mission = deployment(w, f, homes, target.bodyId)
  if (!mission) return
  const { origin, route } = mission
  const strength = power(w, f) * (0.45 + 0.3 * roll(w))
  if (
    !canDeploy(w, f.id, target, strength) ||
    !canBase(w, f.id, origin) ||
    !canDeploy(w, f.id, origin, 0)
  )
    return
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
      w.scenario === 'countries'
        ? payFleet(w, f, origin, cost, missionPrice(origin, cost.metal))
        : spendNational(w, f.id, cost, origin),
    )
  )
    return
  const ship = launch(w, 'warship', f, origin, route, target.id, cost)
  ship.readyDay = ready
  ship.strength = strength
  ship.purpose = cause
  return ship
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
    target.status === 'abandoned' ||
    target.status === 'evacuating' ||
    f.overlordId ||
    defender.overlordId === f.id ||
    f === defender ||
    !canFight(w, f) ||
    !canFight(w, defender)
  )
    return
  // Distinct hulls are fully paid and dock space reserved at dispatch.
  // A second order against an occupied target cannot displace its blockade.
  if (w.wars.some((x) => x.targetId === target.id)) return
  let conflict: string | undefined
  for (const existing of w.wars) {
    if (!participating(existing, f.id) || !participating(existing, defender.id))
      continue
    const c = existing.campaign
    if (!c || w.bases[existing.targetId].bodyId === target.bodyId) return
    if (
      c.participants.find((p) => p.country === f.id)?.side ===
      c.participants.find((p) => p.country === defender.id)?.side
    )
      return
    conflict = c.conflict ?? c.id
  }
  if (!homes.length || !allowExpedition(w, f.id, target)) return
  const ship =
    dispatchStanding(w, f, target, cause) ??
    commissionExpedition(w, f, homes, target, cause)
  if (!ship) return
  const origin = w.bases[ship.originId!]
  const war: War = {
    attacker: f.id,
    defender: defender.id,
    targetId: target.id,
    prewarDamage: target.damage,
    started: w.day,
    supply: 100,
    shipId: ship.id,
    siege: 0,
    cause,
  }
  war.campaign = openCampaign(w, war)
  if (conflict) war.campaign.conflict = conflict
  finishReview(w, f.id, defender.id)
  w.wars.push(war)
  recordWarIncident(w, war)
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
  mobilise(w, war)
  planStaging(w, ship)
  dispatchAllies(w, war)
}

function dispatchAllies(w: World, war: War) {
  const c = war.campaign
  if (!c || !c.chain) return
  const site = w.bases[war.targetId]
  for (const p of c.participants) {
    if (
      p.country === war.attacker ||
      p.country === war.defender ||
      p.settled !== undefined ||
      c.orders.some((o) => o.country === p.country)
    )
      continue
    const f = w.factions[p.country]
    if (!f || f.mergedInto) continue
    if (w.day - p.joined >= 360 && (f.budget?.balance ?? 0) < 0) {
      separatePeace(w, war, p.country)
      continue
    }
    if (p.side === 'attacker' && !allowExpedition(w, p.country, site)) continue
    // A signatory with no standing force can commission a relief mission.
    // Reassess funds before construction; never create a free allied hull.
    const ship =
      dispatchStanding(w, f, site, p.reason) ??
      (w.day === p.joined && (f.budget?.balance ?? 0) > 0
        ? commissionExpedition(
            w,
            f,
            baseIndex(w).byOwner.get(f.id) ?? [],
            site,
            p.reason,
          )
        : undefined)
    if (!ship) continue
    c.orders.push({
      country: p.country,
      ship: ship.id,
      front: 0,
      supplyFrom: ship.originId,
      support: true,
      supply: 100,
    })
    if (p.side === 'attacker')
      recordWarIncident(w, {
        ...war,
        attacker: p.country,
        started: w.day,
        shipId: ship.id,
      })
    planStaging(w, ship)
  }
}

// Coalition orders retain their own strength, stores and ETA. A dispatched
// ship cannot confer protection in a second battle or before arrival.
function supportAt(w: World, war: War) {
  const c = war.campaign
  let attack = 0,
    defence = 0
  if (c)
    for (let i = c.orders.length - 1; i > 0; i--) {
      const order = c.orders[i],
        ship = w.ships[order.ship]
      if (!ship || !order.support) continue
      if (ship.route && ship.route.depart > w.day) continue
      order.supply = Math.max(0, (order.supply ?? 100) - (ship.route ? 0.8 : 5))
      if (!order.supply || ship.strength <= 1) {
        separatePeace(w, war, ship.ownerId)
        continue
      }
      if (ship.route || ship.bodyId !== w.bases[war.targetId].bodyId) continue
      const member = c.participants.find((p) => p.country === ship.ownerId)
      if (member && !w.ships[war.shipId].route) member.engaged ??= w.day
      if (member?.side === 'attacker') attack += ship.strength
      else defence += ship.strength
    }
  return { attack, defence }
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
  const f = onboard(w.factions[ship.ownerId], ship.engine),
    home = homePort(w, ship)
  ship.returning = true
  ship.targetId = home.id
  const route = transfer(w, ship.bodyId, home.bodyId, f)
  if (!route || !fundReturn(w, ship, home, route)) return
  ship.route = route
  ship.dvLeft = dvLimit(f) - route.dv
}

export function conflicts(w: World) {
  reviewPledges(w)
  for (const ship of Object.values(w.ships))
    if (ship.returning && !ship.route) returnHome(w, ship)
  for (let i = w.wars.length - 1; i >= 0; i--) {
    const war = w.wars[i],
      ship = w.ships[war.shipId]
    const target = w.bases[war.targetId]
    dispatchAllies(w, war)
    const support = supportAt(w, war)
    if (ship.route) {
      if (ship.route.depart <= w.day) war.supply = Math.max(8, war.supply - 0.8)
      continue
    }
    const a = w.factions[war.attacker],
      d = w.factions[war.defender]
    const inhabited =
      !target.unmanned && target.status !== 'abandoned' && target.population > 0
    const origin = homePort(w, ship)
    const defence =
      support.defence +
      power(w, d) *
        (0.3 + 0.3 * roll(w)) *
        (target.institutions?.ready ? 1.15 : 1)
    war.supply = Math.max(
      0,
      war.supply -
        (a.tech.weapons >= 4 ? 0.8 : 1) *
          (origin.stock.fuel > origin.reserves.fuel * 0.25 ? 4 : 10),
    )
    ship.strength = Math.max(
      0,
      ship.strength - defence * (0.017 + roll(w) * 0.034),
    )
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
    war.siege += clamp(
      (7 * (ship.strength + support.attack)) / Math.max(defence, 1),
      24,
    )
    if (war.siege < 100 && war.supply > 0 && ship.strength > 1) continue
    const capture =
      war.siege >= 100 && target.kind === 'colony' && target.id !== d.capitalId
    const won = war.siege >= 100
    const vassal = won && target.id === d.capitalId
    const survives = ship.strength > 1
    if (capture) {
      target.ownerId = a.id
      invalidateBases(w)
      target.identity = inhabited ? 24 : 0
      target.unrest = inhabited ? 42 : 0
      record(
        w,
        'capture',
        a.name + 'が' + target.name + 'を占領',
        [a.id, d.id, target.id],
        target.bodyId,
      )
    }
    const result = won ? '停戦協定が成立' : '遠征艦隊の消耗により撤退'
    record(
      w,
      'peace',
      a.name + 'と' + d.name + 'が講和。' + result + agreePeace(w, war, won),
      [a.id, d.id, target.id],
      target.bodyId,
    )
    target.blockade = undefined
    refresh(target, w.factions[target.ownerId])
    releaseAllies(w, war)
    if (
      !w.wars.some(
        (x) => x !== war && participating(x, a.id) && participating(x, d.id),
      )
    )
      w.relations[relationKey(a.id, d.id)] = -12
    if (survives) returnHome(w, ship)
    else delete w.ships[ship.id]
    w.wars.splice(i, 1)
    if (vassal) changeSovereignty(w, 'vassalize', d.id, a.id, 'war')
  }
}

export function generations(w: World) {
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
