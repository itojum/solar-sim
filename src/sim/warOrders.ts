import type { Base, War, World } from './types'

type Side = 'attacker' | 'defender'
type Participant = {
  country: string
  side: Side
  joined: number
  reason: string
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
}
export type Campaign = {
  id: string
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
    !!war.campaign?.participants.some((p) => p.country === country)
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

// The simulation still opens a single front. Validate additional orders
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
    w.wars.some((x) => x !== war && participating(x, country))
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
        c.fronts[order.front]?.attacker !== order.country
      )
        throw Error('艦隊の二重予約または命令の不一致')
      ships.add(order.ship)
    }
  }
}
