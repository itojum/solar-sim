import { exportShip } from './shipColumns'
import { acceptOrder } from './agreements'
import { baseIndex } from './baseIndex'
import { settleParcels } from './commerce'
import { settleSlot } from './freightSlots'
import { empty, record, resources } from './core'
import { onboard } from './depot'
import { completedUsage, productSize, wearForLeg } from './freighter'
import { finishLeg } from './freightHistory'
import { marginalCost, turnAround } from './haul'
import { canImport, hold, release } from './importFunds'
import { handlingRoom, reserveHandling } from './lines'
import { transfer } from './logistics'
import { marketPrices } from './market'
import { unloadOwners, landOwners } from './ownerStock'
import { bidPrice, open, shortage, stock, type Port } from './portQuotes'
import { clearPayment, releasePurchase, closePurchase } from './prepayments'
import { retention } from './products'
import { canLoad, costForLeg, load } from './shipCosts'
import { tariff } from './tariff'
import type { Ship, World, Goods } from './types'

// Only at a failed arrival. Keep an already booked second port or bunker
// call intact. The original seller retains title until a new sale clears.
export function divert(w: World, s: Ship) {
  const h = s.freighter,
    c = s.contract,
    r = s.route,
    back = s.returnRoute
  if (
    !h ||
    h.leg !== 'outbound' ||
    !c ||
    !r ||
    !back ||
    h.refuel ||
    s.connects ||
    c.relay ||
    c.resale ||
    s.parcels?.some((p) => p.stop) ||
    s.diverted
  )
    return false
  const old = w.bases[s.targetId!],
    from = w.bases[s.originId!]
  if (
    old?.status !== 'abandoned' ||
    !from ||
    !open(from) ||
    from.ownerId !== s.ownerId ||
    h.home !== from.id
  )
    return false
  const owner = w.factions[s.ownerId],
    tech = onboard(owner, h.engine)
  const size = productSize(c.item, c.quantity)
  const price = marketPrices(w, old.bodyId)
  const expense = (cost: Goods) =>
    resources.reduce((n, k) => n + cost[k] * price[k], 0)
  const since = c.loadedDay ?? r.depart
  const reserve =
    old.estate?.owner === s.ownerId ? old.estate.stores : undefined
  const extra = marginalCost(w, { ...exportShip(s), route: back }, old, size)
  const gain =
    c.quantity *
      retention(c.item, back.arrive - since) *
      from.plant.price[c.item] -
    expense(extra)
  let best =
    reserve &&
    resources.every((k) => reserve[k] >= extra[k]) &&
    handlingRoom(w, from) > 0
      ? Math.max(0, gain)
      : 0
  let next:
    { port: Port; unit: number; amount: number; cost: Goods } | undefined
  const hop = transfer({ day: w.day }, r.to, r.to, tech)
  if (
    hop &&
    hop.arrive <= back.depart &&
    (h.usage?.wear ?? 0) +
      [r, hop, back].reduce(
        (v, x) => v + wearForLeg(x, h.service?.wearRate ?? 1),
        0,
      ) <
      1
  ) {
    const cost = costForLeg(tech, hop, 'cargo', {
      reused: true,
      hullMass: h.hullMass,
      payloadMass: size.mass,
      reserve: h.reserve,
    })
    const freight = expense(cost)
    for (const port of baseIndex(w).byBody.get(r.to) ?? []) {
      if (
        !open(port) ||
        port.ring ||
        port === from ||
        handlingRoom(w, port) <= 0 ||
        !canImport(w, port) ||
        !canLoad(port, empty(), cost, 0.55)
      )
        continue
      const duty = 1 + tariff(w, c.seller ?? s.ownerId, port.ownerId, c.item)
      const unit = bidPrice(port, c.item) / duty
      const received = Math.min(
        shortage(port, c.item),
        c.quantity * retention(c.item, hop.arrive - since),
      )
      const amount = received * unit * duty
      const value = received * unit - freight
      if (!(value > best && amount > 0 && amount <= (port.merchants ?? 0)))
        continue
      best = value
      next = { port, unit, amount, cost }
    }
  }
  if (!(best > 0) || (!next && !reserve)) return false
  if (c.ticket) settleSlot(w, c, 0)
  settleParcels(w, s, true)
  release(old, c)
  if (c.purchase) releasePurchase(from, old, c)
  else clearPayment(from, old, c)
  acceptOrder(w, s, 0, c.manifest)
  finishLeg(w, s, true)
  s.diverted = true
  c.loadedDay = since
  s.cargo = empty()
  if (next && hop) {
    const { port, amount, unit, cost } = next
    load(port, empty(), cost)
    reserveHandling(w, port)
    h.usage = completedUsage(h, r)
    h.mass = size.mass
    h.volume = size.volume
    s.route = hop
    s.targetId = port.id
    s.purpose = '放棄港から転売'
    c.unitPrice = unit
    c.buyer = port.ownerId
    c.dockBid = undefined
    c.payment = undefined
    hold(port, c, amount)
    record(
      w,
      'development',
      old.name + 'の放棄で' + port.name + 'へ転売便を手配',
      [s.id, port.id],
      r.to,
    )
  } else {
    for (const k of resources) reserve![k] -= extra[k]
    const home = turnAround(w, s)!
    home.repatriated = c
    home.freighter!.mass = size.mass
    home.freighter!.volume = size.volume
    home.purpose = '未納貨物の持ち帰り'
    reserveHandling(w, from)
    record(
      w,
      'development',
      old.name + 'の放棄で未納貨物を' + from.name + 'へ持ち帰る',
      [s.id, from.id],
      r.to,
    )
  }
  return true
}

export function recoverCargo(w: World, s: Ship, arrived: boolean) {
  const c = s.repatriated
  if (!c) return
  delete s.repatriated
  const home = w.bases[s.targetId!]
  const ok = arrived && home && home.ownerId === s.ownerId && open(home)
  const fraction = ok ? retention(c.item, w.day - c.loadedDay!) : 0
  const units = c.quantity * fraction
  if (ok) {
    const held = stock(home, c.item) + units
    home.plant.stock[c.item] = held
    if (c.item < 5) home.stock[resources[c.item]] = held
    record(
      w,
      'development',
      home.name + 'が未納貨物' + units.toFixed(2) + '単位を回収',
      [s.id, home.id],
      home.bodyId,
    )
  }
  if (home) {
    if (c.manifest) {
      const part = (ratio: number) =>
        c.manifest!.map((x) => ({
          ...x,
          units: x.units * ratio,
          cost: x.cost * ratio,
        }))
      if (fraction > 0) unloadOwners(home, c.item, part(fraction))
      if (fraction < 1) landOwners(home, c.item, part(1 - fraction), 0)
    }
    closePurchase(w, home, c)
  }
}
