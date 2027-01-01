import { settleSlot } from './freightSlots'
import { unloadOwners } from './ownerStock'
import { release } from './importFunds'
import {
  releasePurchase,
  closePurchase,
  cancelDeposit,
  clearPayment,
} from './prepayments'
import { acceptOrder } from './agreements'
import { bodyNames, record, resources } from './core'
import { releaseFuel } from './depot'
import { berth, hullAtRest, operating, parkHull } from './haul'
import type { Base, Ship, World } from './types'

const deserted = (b?: Base) => !b || b.status === 'abandoned'

// Put unused supplies back. What the store cannot hold is given up.
function restock(b: Base, s: Ship) {
  for (let i = 0; i < resources.length; i++) {
    const r = resources[i]
    const next = b.stock[r] + s.cargo[r] + (s.cost?.[r] ?? 0)
    b.stock[r] =
      r === 'food' ? next : Math.max(b.stock[r], Math.min(next, b.reserves[r]))
    if (b.plant) b.plant.stock[i] = b.stock[r]
  }
  restockOrders(b, s)
}

export function restockOrders(b: Base, s: Ship) {
  if (!b.plant) return
  for (const c of [s.contract, ...(s.parcels ?? []).map((p) => p.contract)]) {
    if (!c) continue
    b.plant.stock[c.item] += c.quantity
    if (c.item < resources.length)
      b.stock[resources[c.item]] = b.plant.stock[c.item]
  }
}

// A departure can be cancelled without ever entering arrival settlement.
export function cancelOrders(w: World, s: Ship, origin: Base) {
  if (s.quote?.ticket) settleSlot(w, s.quote, 0)
  if (s.quote && s.targetId && w.bases[s.targetId])
    release(w.bases[s.targetId], s.quote)
  for (const order of [s, ...(s.parcels ?? [])]) {
    const tag = order.agreement
    const a = tag && w.agreements?.[tag.key]
    if (a && a.start === tag.start) cancelDeposit(w, a)
    const c = order.contract
    if (c?.ticket) settleSlot(w, c, 0)
    if (c && (c.prepaid || c.escrow !== undefined)) {
      const to =
        w.bases[
          ('stop' in order ? order.stop?.targetId : undefined) ?? s.targetId!
        ] ?? w.bases[w.factions[c.buyer].capitalId]
      release(to, c)
      if (c.purchase) releasePurchase(origin, to, c)
      else clearPayment(origin, to, c)
    }
    if (c) closePurchase(w, origin, c)
    acceptOrder(w, order, 0, c?.manifest)
    if (c?.manifest) {
      unloadOwners(origin, c.item, c.manifest)
      c.manifest = undefined
    }
  }
}

// A freighter still in port does not leave for a base that has been
// abandoned since it was booked. Nothing was sold, so nothing is invoiced.
export function cancelVoyage(w: World, s: Ship) {
  const h = s.freighter
  if (
    s.contract?.loadedDay != null ||
    h?.leg !== 'outbound' ||
    !s.route ||
    s.route.depart < w.day
  ) return false
  const target = s.targetId ? w.bases[s.targetId] : undefined,
    origin = s.originId ? w.bases[s.originId] : undefined
  if (
    !deserted(target) ||
    !origin ||
    deserted(origin) ||
    origin.ownerId !== s.ownerId
  )
    return false
  cancelOrders(w, s, origin)
  restock(origin, s)
  releaseFuel(w, s)
  berth(w, origin, hullAtRest(s, origin, h.usage))
  delete w.ships[s.id]
  record(
    w,
    'development',
    w.factions[s.ownerId].name +
      'の' +
      s.name +
      'が、' +
      (target?.name ?? bodyNames[s.route.to]) +
      'の放棄を受けて出航を中止。積荷は' +
      origin.name +
      'に戻した',
    [s.ownerId, s.id, origin.id],
    origin.bodyId,
  )
  return true
}

// The base was abandoned while the freighter was on its way.
export function reportDeserted(w: World, s: Ship) {
  const target = w.bases[s.targetId!]
  if (s.freighter?.leg !== 'outbound' || !deserted(target)) return
  record(
    w,
    'development',
    w.factions[s.ownerId].name +
      'の' +
      s.name +
      'が' +
      (target?.name ?? bodyNames[s.route!.to]) +
      'に到着したが、拠点は放棄されていた。' +
      (s.parcels?.some((p) => p.stop)
        ? '次の港へ向かう'
        : '積荷を失い、空荷で帰投する'),
    [s.ownerId, s.id, ...(target ? [target.id] : [])],
    s.route!.to,
  )
}

// A freighter waits outside its blockaded home port.
export function waitsForHome(w: World, s: Ship) {
  const h = s.freighter
  if (!h || h.leg === 'outbound' || s.targetId !== h.home) return false
  const home = w.bases[h.home]
  return !!home?.blockade && home.ownerId === s.ownerId && !deserted(home)
}

// Back at the home port. If that has been abandoned, evacuated or has gone to
// another country, the hull moves to a port of its owner on the same body.
export function dockHull(w: World, s: Ship) {
  parkHull(w, s)
  const h = s.freighter
  if (!h || h.leg === 'outbound' || !h.hullId) return
  let port: Base | undefined
  for (const id in w.bases) {
    const b = w.bases[id]
    if (b.ownerId !== s.ownerId || b.bodyId !== s.bodyId || !operating(b))
      continue
    if (!port || b.population > port.population) port = b
  }
  const home = w.bases[h.home]
  // An evacuated port may recover, with the ships still moored there.
  if (!port && home?.status === 'evacuating' && home.ownerId === s.ownerId)
    port = home
  if (port) {
    berth(w, port, hullAtRest(s, port))
    delete s.freighter
    return
  }
  record(
    w,
    'development',
    w.factions[s.ownerId].name +
      'の' +
      s.name +
      'が帰投したが、母港の' +
      (home?.name ?? bodyNames[s.bodyId]) +
      'を使えず退役',
    [s.ownerId, s.id],
    s.bodyId,
  )
}
