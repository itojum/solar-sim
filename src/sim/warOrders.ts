import type { ChainState } from './treatyChain'
import type { Base, War, World } from './types'

type Side = 'attacker' | 'defender'
type Participant = {
  country: string
  side: Side
  joined: number
  reason: string
  settled?: number
  engaged?: number
}
type Front = {
  attacker: string
  defender: string
  target: string
  body: string
  orbit: boolean
}
type Assignment = {
  ship: string
  front: number
  country: string
  supplyFrom?: string
  support?: boolean
  arrived?: number
  supply?: number
  transit?: {
    port: string
    owner: string
    decision: '許可' | '迂回' | '強行'
    entered?: number
  }
}
export type Campaign = {
  id: string
  // The same conflict may have independently settled fronts on several bodies.
  conflict?: string
  chain?: ChainState
  participants: Participant[]
  fronts: Front[]
  orders: Assignment[]
}

// Orders reserve a hull and its embarked supplies together. The lead
// order's current combat values remain on War, never copied into a snapshot.
export function openCampaign(w: World, war: War): Campaign {
  const target = w.bases[war.targetId]
  const ship = w.ships[war.shipId]
  return {
    id: 'war-' + war.started + '-' + war.shipId,
    participants: [
      {
        country: war.attacker,
        side: 'attacker',
        joined: war.started,
        reason: war.cause,
      },
      {
        country: war.defender,
        side: 'defender',
        joined: war.started,
        reason: '被攻撃',
      },
    ],
    fronts: [front(war.attacker, war.defender, target)],
    orders: [
      {
        ship: war.shipId,
        country: war.attacker,
        front: 0,
        supplyFrom: ship.originId,
      },
    ],
  }
}

function front(attacker: string, defender: string, target: Base): Front {
  return {
    attacker,
    defender,
    target: target.id,
    body: target.bodyId,
    orbit: target.kind === 'station',
  }
}

export function participating(war: War, country: string) {
  return (
    war.attacker === country ||
    war.defender === country ||
    !!war.campaign?.participants.some(
      (p) => p.country === country && p.settled === undefined,
    )
  )
}

// Active wars are rare. Derive reservations from their orders, so voyage
// loss and peace release them by the same operation that closes the war.
export function deploymentFor(w: World, ship: string) {
  return w.wars.find(
    (war) =>
      war.shipId === ship || war.campaign?.orders.some((o) => o.ship === ship),
  )
}

// Validate additional orders
// independently of alliance policy, before changing any of the three lists.
export function attachDeployment(
  w: World,
  war: War,
  shipId: string,
  targetId: string,
  reason: string,
) {
  const c = war.campaign
  const ship = w.ships[shipId],
    target = w.bases[targetId]
  if (
    !c ||
    !w.wars.includes(war) ||
    !target ||
    !ship ||
    ship.kind !== 'warship' ||
    ship.returning ||
    ship.targetId !== targetId ||
    deploymentFor(w, shipId)
  )
    return false
  const country = ship.ownerId
  const opposing = c.participants.find((p) => p.country === target.ownerId)
  const member = c.participants.find((p) => p.country === country)
  if (
    !opposing ||
    opposing.side === member?.side ||
    member?.settled !== undefined ||
    opposing.settled !== undefined
  )
    return false
  const side = opposing.side === 'attacker' ? 'defender' : 'attacker'
  if (!member) c.participants.push({ country, side, joined: w.day, reason })
  const index = c.fronts.findIndex(
    (f) =>
      f.attacker === country &&
      f.defender === target.ownerId &&
      f.target === targetId,
  )
  const slot =
    index < 0
      ? c.fronts.push(front(country, target.ownerId, target)) - 1
      : index
  c.orders.push({
    ship: shipId,
    country,
    front: slot,
    supplyFrom: ship.originId,
  })
  return true
}

export function restoreCampaigns(w: World) {
  const ships = new Set<string>()
  // A lost ship stays on its home fleet's ledger until the next closing.
  // A return flight has no combat assignment but is still reserved.
  const missions = new Set<string>()
  for (const f of Object.values(w.factions))
    for (const h of f.fleet?.hulls ?? []) {
      if (!h.mission) continue
      const s = w.ships[h.mission]
      if (
        missions.has(h.mission) ||
        (s && (s.kind !== 'warship' || s.ownerId !== f.id))
      )
        throw Error('常備艦の二重予約または所属の不一致')
      missions.add(h.mission)
    }
  const ids = new Set<string>()
  for (const war of w.wars) {
    const c = (war.campaign ??= openCampaign(w, war))
    const lead = c.fronts[0]
    if (
      !c.id ||
      ids.has(c.id) ||
      c.orders[0]?.ship !== war.shipId ||
      c.orders[0]?.front !== 0 ||
      lead?.target !== war.targetId ||
      lead.attacker !== war.attacker ||
      lead.defender !== war.defender
    )
      throw Error('戦争の識別子と主戦域が一致しません')
    ids.add(c.id)
    const sides = new Map(c.participants.map((p) => [p.country, p.side]))
    if (
      sides.size !== c.participants.length ||
      sides.get(war.attacker) !== 'attacker' ||
      sides.get(war.defender) !== 'defender'
    )
      throw Error('参戦国の重複または陣営の不一致')
    if (
      c.chain &&
      (c.chain.warId !== c.id ||
        c.chain.attacker !== war.attacker ||
        c.chain.defender !== war.defender ||
        new Set(c.chain.processed).size !== c.chain.processed.length ||
        new Set(c.chain.entries.map((e) => e.id)).size !==
          c.chain.entries.length)
    )
      throw Error('参戦の事件記録が不正です')
    for (const f of c.fronts) {
      const target = w.bases[f.target]
      if (
        !target ||
        target.bodyId !== f.body ||
        (target.kind === 'station') !== f.orbit ||
        !sides.has(f.attacker) ||
        !sides.has(f.defender) ||
        sides.get(f.attacker) === sides.get(f.defender)
      )
        throw Error('戦域の対象または交戦関係が不正です')
    }
    for (const order of c.orders) {
      const s = w.ships[order.ship]
      if (
        ships.has(order.ship) ||
        s?.kind !== 'warship' ||
        s.ownerId !== order.country ||
        !c.fronts[order.front] ||
        !sides.has(order.country) ||
        (!order.support && c.fronts[order.front].attacker !== order.country) ||
        (order.support && s.targetId !== c.fronts[order.front].target)
      )
        throw Error('艦隊の二重予約または命令の不一致')
      ships.add(order.ship)
    }
  }
}

export function opposed(war: War, a: string, b: string) {
  const c = war.campaign
  if (!c)
    return (
      (a === war.attacker && b === war.defender) ||
      (b === war.attacker && a === war.defender)
    )
  const first = c.participants.find(
    (p) => p.country === a && p.settled === undefined,
  )
  const second = c.participants.find(
    (p) => p.country === b && p.settled === undefined,
  )
  return !!first && !!second && first.side !== second.side
}

// Commercial restrictions of a local campaign apply to the associated body.
// A direct port blockade remains binding even for neutral cargo.
export function hostileOn(w: World, a: string, b: string, body: string) {
  if (a === b) return false
  for (const war of w.wars) {
    if (war.campaign && !war.campaign.fronts.some((f) => f.body === body))
      continue
    if (opposed(war, a, b)) return true
  }
  return false
}
