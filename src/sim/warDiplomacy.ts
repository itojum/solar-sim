import {
  applicableClauses,
  covers,
  eligibleParties,
  electorate,
  type UnionClause,
} from './unions'
import {
  resolveTreatyChain,
  type Commitment,
  type Trigger,
} from './treatyChain'
import {
  allowExpedition,
  influence,
  theater,
  agreeArmistice,
} from './armistice'
import { canDeploy } from './armControl'
import { recordWarIncident } from './warIncidents'
import { infamyAt } from './diplomaticIncidents'
import { deploymentFor, participating, opposed } from './warOrders'
import { record, relationKey, START_DAY } from './core'
import type { World, War, Base, Ship } from './types'

const trust = (w: World, a: string, b: string) =>
  w.relations[relationKey(a, b)] ?? 0
const living = (w: World, id: string) =>
  w.factions[id] && !w.factions[id].mergedInto

// No new obligation is conferred just by levelling up. On the anniversary
// countries with a close relationship can separately ratify optional clauses.
export function reviewPledges(w: World) {
  const ledger = w.unionLedger
  if (!ledger || w.day <= START_DAY || (w.day - START_DAY) % 360) return
  for (const u of ledger.unions) {
    if (u.level < 2 || !u.sharedRegion || !u.admission.length) continue
    const members = electorate(u, w.day).filter((id) => living(w, id))
    if (members.length < 2) continue
    const byGdp = (id: string) => w.factions[id].accounts?.gdp ?? 0
    members.sort((a, b) => byGdp(a) - byGdp(b))
    const home = members[0]
    const friends = members
      .slice(1)
      .filter(
        (id) =>
          trust(w, id, home) >= 55 &&
          !w.wars.some(
            (war) => participating(war, id) || participating(war, home),
          ),
      )
    if (!friends.length) continue
    const pair = [home, friends.at(-1)!]
    const scope: UnionClause['scope'] =
      u.sharedRegion === '地球'
        ? { kind: 'body', body: 'earth', orbit: true }
        : { kind: 'area', area: u.sharedRegion, orbit: true }
    const offer = (
      name: UnionClause['name'],
      ratified: string[],
      extra: Partial<UnionClause> = {},
    ) => {
      if (
        u.clauses.some(
          (c) =>
            c.name === name &&
            !!c.defence?.intervention === !!extra.defence?.intervention &&
            (c.until === undefined || c.until > w.day),
        )
      )
        return
      u.clauses.push({
        name,
        scope,
        ratified,
        required: false,
        since: w.day,
        ...extra,
      })
      record(
        w,
        'diplomacy',
        u.name +
          'で' +
          ratified.map((id) => w.factions[id].name).join('・') +
          'が' +
          name +
          'を批准',
        ratified,
      )
    }
    offer('独立・中立保証', pair, { targets: [home] })
    if (trust(w, pair[0], pair[1]) >= 65)
      offer('期限付き軍事通行権', pair, { until: w.day + 4 * 360 })
    if (u.level >= 3 && friends.length >= 2)
      offer('参戦理由を指定した同盟国援助', friends, {
        defence: { causes: ['独立保証', '中立保証', '限定防衛'] },
      })
    if (
      u.level >= 3 &&
      trust(w, pair[0], pair[1]) >= 80 &&
      pair.every((id) => w.factions[id].values.military >= 65)
    )
      offer('参戦理由を指定した同盟国援助', pair, {
        targets: [...pair],
        defence: { intervention: true, offensive: true },
      })
    if (u.level >= 4 && friends.length >= 2)
      offer('相手を限定しない共同防衛審議', [home, ...friends])
  }
}

function pledges(w: World, war: War, trigger: Trigger) {
  const result: Commitment[] = []
  const target = w.bases[war.targetId]
  const pops = new Map<string, number>()
  for (const b of Object.values(w.bases))
    if (b.status !== 'abandoned')
      pops.set(b.ownerId, (pops.get(b.ownerId) ?? 0) + b.population)
  for (const union of w.unionLedger?.unions ?? []) {
    for (const [clauseIndex, c] of union.clauses.entries()) {
      const reason: Commitment['reason'] | undefined =
        c.name === '独立・中立保証'
          ? (c.defence?.guarantee ??
            (trigger.kind === '中立侵害' ? '中立保証' : '独立保証'))
          : c.name === '対象国と戦域を限る共同参戦'
            ? '限定防衛'
            : c.name === '参戦理由を指定した同盟国援助'
              ? c.defence?.intervention
                ? '第三国介入'
                : '同盟援助'
              : c.name === '相手を限定しない共同防衛審議'
                ? '広域防衛'
                : undefined
      if (!reason || !covers(c.scope, trigger.site)) continue
      const ids = eligibleParties(union, c, trigger.day).filter((id) =>
        living(w, id),
      )
      if (ids.length < 2) continue
      const protectedIds =
        reason === '同盟援助' || reason === '第三国介入'
          ? ids.filter((id) => !c.targets || c.targets.includes(id))
          : [trigger.victim]
      for (const home of protectedIds) {
        if (!ids.includes(home)) continue
        const offensive = home === war.attacker
        if (offensive && !c.defence?.offensive) continue
        const rival = offensive ? war.defender : trigger.actor
        const voters = ids.filter((id) => id !== home && id !== rival)
        const hearing =
          reason === '広域防衛' || reason === '第三国介入'
            ? {
                requested: true,
                influence: influence(
                  voters,
                  new Map(
                    voters.map((id) => [id, w.factions[id].accounts?.gdp ?? 0]),
                  ),
                  pops,
                  new Map(),
                ),
                yes: voters.filter(
                  (id) => trust(w, id, home) >= trust(w, id, rival),
                ),
              }
            : undefined
        for (const respondent of voters) {
          if (participating(war, respondent)) continue
          if (offensive && !allowExpedition(w, respondent, target)) continue
          result.push({
            id: union.id + '/' + clauseIndex + '/' + c.name + '/' + home,
            reason,
            protected: home,
            respondent,
            union,
            clauseIndex,
            hearing,
            causes: c.defence?.causes,
            offensiveApproved: offensive,
          })
        }
      }
    }
  }
  return result
}

// Called only on an actual attack or passage. Never replay prior triggers
// when a new treaty is ratified or a save is loaded.
export function mobilise(
  w: World,
  war: War,
  actor = war.attacker,
  port?: Base,
) {
  const c = war.campaign
  if (!c || !w.unionLedger) return
  const target = port ?? w.bases[war.targetId]
  const trigger: Trigger = {
    id: port ? c.id + '/entry/' + actor + '/' + port.id : c.id + '/attack',
    day: w.day,
    site: theater(w, target),
    theatre: target.bodyId,
    actor,
    victim: target.ownerId,
    kind: port ? '中立侵害' : '先制攻撃',
  }
  const state = c.chain ?? {
    warId: c.id,
    attacker: war.attacker,
    defender: war.defender,
    held: [],
    processed: [],
    entries: [],
  }
  if (
    state.processed.includes(trigger.id) ||
    (port && participating(war, port.ownerId))
  )
    return
  const result = resolveTreatyChain(state, trigger, pledges(w, war, trigger))
  if (port) {
    recordWarIncident(
      w,
      {
        ...war,
        attacker: actor,
        defender: port.ownerId,
        targetId: port.id,
        started: w.day,
      },
      trigger.id,
    )
    c.fronts.push({
      attacker: actor,
      defender: port.ownerId,
      body: port.bodyId,
      target: port.id,
      orbit: port.kind === 'station',
    })
  }
  c.chain = result
  for (const e of result.entries.slice(state.entries.length)) {
    c.participants.push({
      country: e.country,
      side: e.side === '防衛側' ? 'defender' : 'attacker',
      reason: e.reason,
      joined: w.day,
    })
    record(
      w,
      'diplomacy',
      w.factions[e.country].name +
        'が' +
        e.reason +
        'により' +
        e.side +
        'に参戦（' +
        (e.clause || target.name) +
        '）',
      [e.country, trigger.victim, trigger.actor],
      trigger.theatre,
    )
  }
}

// This is permission to stage *at a named port*, never a claim to the space
// around a planet. Refusal and actual violation are separate operations.
export function passageAllowed(w: World, actor: string, port: Base) {
  return (
    port.ownerId === actor ||
    !!w.unionLedger?.unions.some((u) =>
      applicableClauses(u, w.day, actor, port.ownerId, theater(w, port)).some(
        (c) =>
          (c.name === '個別の通行許可' ||
            c.name === '期限付き軍事通行権' ||
            c.name === '基地共同使用') &&
          (!c.targets || c.targets.includes(port.id)),
      ),
    )
  )
}

export function planPassage(w: World, ship: Ship, port: Base, force: boolean) {
  const war = deploymentFor(w, ship.id)
  const order = war?.campaign?.orders.find((o) => o.ship === ship.id)
  if (
    !order ||
    !war ||
    !canDeploy(w, ship.ownerId, port, 0) ||
    !ship.route ||
    ship.route.to !== port.bodyId ||
    port.kind !== 'station' ||
    port.status === 'abandoned' ||
    war.campaign?.participants.some((p) => p.country === port.ownerId)
  )
    return
  const decision = passageAllowed(w, ship.ownerId, port)
    ? '許可'
    : force
      ? '強行'
      : '迂回'
  order.transit = { port: port.id, owner: port.ownerId, decision }
  return decision
}

export function planStaging(w: World, ship: Ship) {
  const route = ship.route
  if (!route || !w.unionLedger || route.arrive - route.depart < 180) return
  const ports = Object.values(w.bases).filter(
    (b) =>
      b.kind === 'station' &&
      b.bodyId === route.to &&
      b.status !== 'abandoned' &&
      !b.blockade,
  )
  const war = deploymentFor(w, ship.id)!
  const neutral = ports.filter((b) => !participating(war, b.ownerId))
  const port =
    neutral.find((b) => passageAllowed(w, ship.ownerId, b)) ?? neutral[0]
  if (!port) return
  const guaranteed = w.unionLedger.unions.some((u) =>
    u.clauses.some(
      (c) =>
        c.name === '独立・中立保証' &&
        c.targets?.includes(port.ownerId) &&
        c.defence?.guarantee !== '独立保証' &&
        covers(c.scope, theater(w, port)) &&
        eligibleParties(u, c, w.day).includes(port.ownerId),
    ),
  )
  const risk =
    (guaranteed ? 10 : 0) +
    (w.incidents ? infamyAt(w.incidents, ship.ownerId, w.day) : 0)
  const gain =
    w.factions[ship.ownerId].values.military +
    Math.min(20, (route.arrive - route.depart) / 30)
  planPassage(
    w,
    ship,
    port,
    !passageAllowed(w, ship.ownerId, port) &&
      gain > 85 + risk &&
      allowExpedition(w, ship.ownerId, port),
  )
}

export function enterTheatre(w: World, ship: Ship) {
  const war = deploymentFor(w, ship.id)
  const order = war?.campaign?.orders.find((o) => o.ship === ship.id)
  if (!order || !war) return
  order.arrived = w.day
  const transit = order.transit
  if (transit && transit.entered === undefined && transit.decision !== '迂回') {
    const port = w.bases[transit.port]
    if (
      port &&
      port.bodyId === ship.bodyId &&
      transit.owner === port.ownerId &&
      port.status !== 'abandoned' &&
      !port.blockade &&
      !war.campaign?.participants.some((p) => p.country === port.ownerId) &&
      canDeploy(w, ship.ownerId, port, 0)
    ) {
      const permitted = passageAllowed(w, ship.ownerId, port)
      if (
        permitted ||
        (transit.decision === '強行' && allowExpedition(w, ship.ownerId, port))
      ) {
        transit.entered = w.day
        if (!permitted) mobilise(w, war, ship.ownerId, port)
      } else transit.decision = '迂回'
    } else transit.decision = '迂回'
  }
  // Detached operations without a staging berth use one extra period of
  // stores for approach. This never credits supplies from a neutral port.
  if (transit?.decision === '迂回') {
    if (order.ship === war.shipId) war.supply = Math.max(0, war.supply - 4)
    else order.supply = Math.max(0, (order.supply ?? 100) - 4)
  }
  return order
}

function recall(w: World, shipId: string) {
  const ship = w.ships[shipId]
  if (!ship) return
  if (ship.route) ship.recalled = true
  else ship.returning = true
}

// The leaders already sign their own peace. Include the other combatants
// who fought in this theatre, skipping pledges that never went into action.
function settleCombatants(w: World, war: War, leaving?: string) {
  if (!war.campaign || !w.unionLedger) return
  const parties = war.campaign.participants.filter(
    (p) =>
      p.settled === undefined &&
      (p.country === war.attacker ||
        p.country === war.defender ||
        p.country === leaving ||
        p.engaged !== undefined),
  )
  for (const a of parties) {
    if (a.side !== 'attacker') continue
    for (const b of parties) {
      if (
        b.side !== 'defender' ||
        (a.country === war.attacker && b.country === war.defender)
      )
        continue
      if (leaving && a.country !== leaving && b.country !== leaving) continue
      if (
        w.wars.some(
          (x) =>
            x !== war &&
            opposed(x, a.country, b.country) &&
            w.bases[x.targetId].bodyId === w.bases[war.targetId].bodyId,
        )
      )
        continue
      agreeArmistice(w, {
        ...war,
        attacker: a.country,
        defender: b.country,
        shipId: war.shipId + '-' + a.country + '-' + b.country,
      })
    }
  }
}

export function releaseAllies(w: World, war: War) {
  settleCombatants(w, war)
  for (const order of war.campaign?.orders ?? [])
    if (order.ship !== war.shipId) {
      const front = war.campaign!.fronts[order.front]
      const target = w.bases[front.target]
      if (!order.support && target.blockade === order.country)
        target.blockade = undefined
      recall(w, order.ship)
    }
}

export function separatePeace(w: World, war: War, country: string) {
  const c = war.campaign
  if (!c || country === war.attacker || country === war.defender) return false
  const p = c.participants.find((x) => x.country === country)
  if (!p || p.settled !== undefined) return false
  settleCombatants(w, war, country)
  p.settled = w.day
  const rival = p.side === 'attacker' ? war.defender : war.attacker
  for (const order of c.orders)
    if (order.country === country) recall(w, order.ship)
  c.orders = c.orders.filter((o) => o.country !== country)
  if (!w.unionLedger)
    agreeArmistice(w, {
      ...war,
      attacker: country,
      defender: rival,
      shipId: war.shipId + '-' + country,
    })
  record(
    w,
    'diplomacy',
    w.factions[country].name + 'が' + w.factions[rival].name + 'と個別講和',
    [country, rival],
    w.bases[war.targetId].bodyId,
  )
  return true
}

// A merger cannot turn an active war into a self-attack. Check every
// campaign first so a failure never leaves only some of them transferred.
export function transferWars(w: World, from: string, to: string): boolean {
  if (from === to) return true
  for (const war of w.wars) {
    if (!participating(war, from)) continue
    const c = war.campaign
    if (!c) return false
    const src = c.participants.find((p) => p.country === from)
    const dst = c.participants.find((p) => p.country === to)
    if (!src || (dst && (dst.side !== src.side || dst.settled !== undefined)))
      return false
  }
  const replace = (id: string) => (id === from ? to : id)
  for (const war of w.wars) {
    if (!participating(war, from)) continue
    const c = war.campaign!
    war.attacker = replace(war.attacker)
    war.defender = replace(war.defender)
    const dst = c.participants.find((p) => p.country === to)
    if (dst) {
      dst.engaged ??= c.participants.find((p) => p.country === from)?.engaged
      c.participants = c.participants.filter((p) => p.country !== from)
    } else for (const p of c.participants) p.country = replace(p.country)
    for (const f of c.fronts) {
      f.attacker = replace(f.attacker)
      f.defender = replace(f.defender)
    }
    for (const o of c.orders) {
      o.country = replace(o.country)
      w.ships[o.ship].ownerId = o.country
    }
    if (c.chain) {
      c.chain.attacker = war.attacker
      c.chain.defender = war.defender
      for (const e of c.chain.entries) e.country = replace(e.country)
      c.chain.held = c.chain.held.map(replace)
    }
  }
  return true
}
