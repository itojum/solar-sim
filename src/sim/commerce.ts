import { localTech } from './localTech'
import { hold, fillDepot } from './depot'
import {
  agreement,
  agreedPrice,
  placeOrder,
  acceptOrder,
  dueAgreements,
  ordersByPort,
  type Agreement,
} from './agreements'
import {
  price,
  open,
  stock,
  surplus,
  shortage,
  askPrice,
  bidPrice,
  localFreight,
  type Port,
  depletion,
} from './portQuotes'
import { renewResource } from './trade'
import {
  survey,
  lineDemand,
  credit,
  reviewLines,
  recordShipment,
  defer,
  lineKey,
  berths,
  handlingRoom,
  reserveHandling,
} from './lines'
import { requestFreighter } from './shipyard'
import { cargoRoute, assignFreighter, roundTrip, marginalCost } from './haul'
import { loadRatio, maxQuantity, productSize } from './freighter'
import { tariff } from './tariff'
import { bookSale } from './accounts'
import { empty, resources, YEAR } from './core'
import { launch } from './logistics'
import { products, retention } from './products'
import { canLoad, load } from './shipCosts'
import { canExport } from './stability'
import { separation } from './strategy'
import type { Goods, Ship, World } from './types'
import { voyageRisk } from './voyage'

export type Contract = {
  // Goods and voyage supplies at the port's prices on the day of departure.
  goodsCr?: number
  materialsCr?: number
  sharedCr?: number
  item: number
  quantity: number
  unitPrice: number
  buyer: string
  cost: number
  quality?: number
  procurement?: number
  seller?: string
  unitCost?: number
  embeddedFreight?: number
  upstreamFreightCr?: number
}

type Offer = {
  from: Port
  to: Port
  item: number
  quantity: number
  score: number
}

function add(b: Port, i: number, delta: number) {
  const next = stock(b, i) + delta
  b.plant.stock[i] = next
  if (i < 5) b.stock[resources[i]] = next
}

// Do not pay the price of a higher grade for lower performance.
// Unadjusted bids remain an upper bound for early exits in the auction.
function matchGrade(from: Port, to: Port, i: number, bid: number) {
  const target = to.plant.quality?.[i] ?? 1
  return target > 1
    ? bid * Math.min(1, (from.plant.quality?.[i] ?? 1) / target)
    : bid
}

function localSale(
  w: World,
  from: Port,
  to: Port,
  i: number,
  amount: number,
  bid: number,
  terms?: Agreement,
) {
  const ask = askPrice(from, i)
  const transport = localFreight(from, to, i, ask)
  const floor = ask + transport
  const unitPrice = agreedPrice(terms, floor, bid)
  if (!unitPrice) return false
  add(from, i, -amount)
  add(to, i, amount)
  bookSale(
    w,
    from,
    to,
    i,
    amount,
    unitPrice,
    ((from.plant.unitCost?.[i] ?? from.plant.price[i]) + transport) * amount,
    from.ownerId,
    transport * amount,
    (from.plant.embeddedFreight?.[i] ?? 0) * amount,
  )
  // Purchases on top of a running contract are one-off spot sales. They neither
  // fulfil its deliveries nor excuse a missed one.
  if (terms || !agreement(w, from, to, i))
    placeOrder(w, from, to, i, amount, unitPrice)
  return true
}

// Bound trajectory searches by port capacity. A port may supply more than one item without ordering it twice.
export function commerce(w: World): void {
  for (const id in w.bases) fillDepot(w, w.bases[id])
  const ground = dueAgreements(w)
  clearMarket(w, ground)
  ordersByPort(w)
}
function clearMarket(w: World, ground: Agreement[]) {
  const ports: Port[] = []
  const sellers: Port[] = []
  const incoming = new Map<string, Float64Array>()
  const locked = new Map<string, number>()
  const due = reviewLines(w)
  for (const l of due) if (l.item < 5 && !renewResource(w, l)) defer(w, l)
  for (const id in w.ships) {
    const s = w.ships[id]

    if (s.quote)
      locked.set(s.ownerId, (locked.get(s.ownerId) ?? 0) + s.quote.cost)
    if (!s.contract || !s.targetId) continue
    const c = s.contract
    let manifest = incoming.get(s.targetId)
    if (!manifest) {
      manifest = new Float64Array(products.length)
      incoming.set(s.targetId, manifest)
    }
    manifest[c.item] += c.quantity
    locked.set(s.ownerId, (locked.get(s.ownerId) ?? 0) + c.cost)
  }
  for (const id in w.bases) {
    const b = w.bases[id]
    if (!open(b)) continue
    ports.push(b)
    if (canExport(w, b)) sellers.push(b)
  }
  // Contracted local deliveries clear before open-market bids. Recheck
  // inventory and destination room after every delivery.
  // What is left of this month's order after the contract deliveries. Topping
  // up current use does not shrink as stock arrives, so without this the spot
  // market would order the delivered lot a second time. A store that is still
  // depleted may buy more than that.
  const unmet = new Map<string, number>()
  for (const terms of ground) {
    const from = w.bases[terms.from],
      to = w.bases[terms.to],
      i = terms.item
    if (!open(from) || !open(to) || !canExport(w, from) || !lineDemand(to, i))
      continue
    const slot = to.id + ':' + i
    const wanted = Math.min(
      unmet.get(slot) ?? Infinity,
      shortage(to, i, incoming.get(to.id)?.[i] ?? 0),
    )
    const qty = Math.min(terms.quantity, wanted, surplus(from, i))
    if (
      qty > 0 &&
      localSale(
        w,
        from,
        to,
        i,
        qty,
        matchGrade(from, to, i, bidPrice(to, i)) /
          (1 + tariff(w, terms.seller, terms.buyer, i)),
        terms,
      )
    )
      unmet.set(slot, wanted - qty)
  }
  const attempted = new Set<string>()
  // Ports without a hull at the quay ask the yards for a few cargoes a month.
  // Every further quote would only search trajectories no ship can fly.
  const asked = new Map<string, number>()
  const stranded = (b: Port) =>
    !b.parked?.length &&
    (asked.get(b.id) ?? 0) >= Math.max(1, Math.floor(berths(b) / 4))
  const send = (offer: Offer) => {
    const { from, to, item } = offer
    if (stranded(from)) return false
    const key = lineKey(from, to, item)
    if (
      attempted.has(key) ||
      handlingRoom(w, from) <= 0 ||
      handlingRoom(w, to) <= 0
    )
      return false
    attempted.add(key)
    const pending = incoming.get(to.id)?.[item] ?? 0
    const budget = credit(w, from) - (locked.get(from.ownerId) ?? 0)
    if (!(budget > 0)) return false
    const result = shipOrder(w, offer, pending, budget)
    if (!result) {
      if (!from.parked?.length)
        asked.set(from.id, (asked.get(from.id) ?? 0) + 1)
      return false
    }
    locked.set(from.ownerId, (locked.get(from.ownerId) ?? 0) + result.cost)
    let manifest = incoming.get(to.id)
    if (!manifest) {
      manifest = new Float64Array(products.length)
      incoming.set(to.id, manifest)
    }
    manifest[item] += result.quantity
    reserveHandling(w, from)
    reserveHandling(w, to)
    return true
  }
  // Schedule established routes before offering spare capacity on the spot market.
  for (const l of due) {
    if (l.item < 5) continue
    const from = w.bases[l.from],
      to = w.bases[l.to],
      item = l.item
    if (
      open(from) &&
      open(to) &&
      lineDemand(to, item) > 0 &&
      canExport(w, from) &&
      surplus(from, item) > 0 &&
      bidPrice(to, item) >
        askPrice(from, item) *
          (1 + tariff(w, from.ownerId, to.ownerId, item)) &&
      send({
        from,
        to,
        item,
        score: 0,
        quantity: maxQuantity(w.factions[from.ownerId], item),
      })
    )
      continue
    defer(w, l)
  }
  if (!sellers.length || ports.length < 2) return
  const options: Offer[] = []
  // Reuse one quote per seller and the same regional books across all 40
  // products. Sort on the quoted number, avoiding map reads per comparison.
  const quotes = sellers.map((from) => ({ from, ask: 0 }))
  const asks: typeof quotes = []
  const local = new Map<string, typeof quotes>()
  for (const seller of sellers)
    if (!local.has(seller.bodyId)) local.set(seller.bodyId, [])
  for (let i = 0; i < products.length; i++) {
    asks.length = 0
    for (const list of local.values()) list.length = 0
    for (const quote of quotes)
      if (surplus(quote.from, i) > 0) {
        quote.ask = askPrice(quote.from, i)
        asks.push(quote)
      }
    if (!asks.length) continue
    asks.sort((a, b) => a.ask - b.ask)
    for (const quote of asks) local.get(quote.from.bodyId)!.push(quote)
    for (const to of ports) {
      const pending = incoming.get(to.id)?.[i] ?? 0
      let need = shortage(to, i, pending)
      const rest = unmet.get(to.id + ':' + i)
      if (rest != null)
        need = Math.min(need, Math.max(rest, depletion(to, i) - pending))
      if (!(need > 0)) continue
      const bid = bidPrice(to, i)
      if (asks[0].ask >= bid) continue
      // Short-haul ground deliveries settle immediately. Avoid a second
      // order at the shortage premium once the reserve has been restored.
      const nearby = local.get(to.bodyId)
      if (nearby && !to.ring)
        for (const { from, ask } of nearby) {
          if (ask >= bid) break
          if (from === to || from.ring) continue
          const qty = Math.min(need, surplus(from, i))
          if (!(qty > 0)) continue
          const netBid =
            matchGrade(from, to, i, bidPrice(to, i)) /
            (1 + tariff(w, from.ownerId, to.ownerId, i))
          if (localSale(w, from, to, i, qty, netBid)) {
            need = Math.min(need - qty, shortage(to, i, pending))
            if (!(need > 0)) break
          }
        }
      // Dedicated basic-resource routes are quoted separately by trade.ts.
      if (i < 5 || handlingRoom(w, to) <= 0 || !(need > 0)) continue
      let best: Offer | undefined
      let checked = 0
      const offerBid = bidPrice(to, i)
      for (const { from, ask } of asks) {
        if (ask >= offerBid || checked >= 3) break
        if (
          from === to ||
          (from.bodyId === to.bodyId && !from.ring && !to.ring) ||
          !survey(w, from, to) ||
          handlingRoom(w, from) <= 0 ||
          w.lines?.[lineKey(from, to, i)]
        )
          continue
        const netBid =
          matchGrade(from, to, i, offerBid) /
          (1 + tariff(w, from.ownerId, to.ownerId, i))
        if (!(netBid > ask)) continue
        // A giant warehouse cannot ship its entire inventory in one launch.
        const quantity = Math.min(
          need,
          surplus(from, i),
          maxQuantity(w.factions[from.ownerId], i),
        )
        if (!(quantity > 0)) continue
        checked++
        // On interplanetary bids prioritize reliable specialist supply when
        // the receiving port cannot cover orders with installed capacity.
        const localGap = Math.max(
          0,
          (to.plant.forecast?.[i] ?? 0) - (to.plant.available?.[i] ?? 0),
        )
        const underused = Math.max(
          0,
          (from.plant.available?.[i] ?? 0) - (from.plant.plan?.[i] ?? 0),
        )
        const complement = Math.min(quantity, localGap, underused) / quantity
        // A cargo that has to wait for a hull is worth less than one that sails.
        const ready = from.parked?.length ? 1 : 0.5
        const value =
          (ready * quantity * (netBid - ask) * (1 + 0.4 * complement)) /
          (1 +
            separation(from.bodyId, to.bodyId) * (0.2 + products[i].mass / bid))
        if (value > (best?.score ?? 0))
          best = { from, to, item: i, quantity, score: value }
      }
      if (best) options.push(best)
    }
  }
  options.sort((a, b) => b.score - a.score)
  // Limit expensive trajectory searches by dock throughput, not empire size.
  const searches = new Map<string, number>()
  for (const offer of options) {
    const id = offer.to.id
    const tries = searches.get(id) ?? 0
    if (
      tries >= 2 * handlingRoom(w, offer.to) ||
      handlingRoom(w, offer.from) <= 0 ||
      stranded(offer.from)
    )
      continue
    searches.set(id, tries + 1)
    send(offer)
  }
}

function shipOrder(w: World, order: Offer, pending: number, budget: number) {
  const { from, to, item } = order
  const f = w.factions[from.ownerId]
  const r = cargoRoute(w, from, to)
  if (!r) return false
  const days = r.arrive - w.day
  const net = to.plant.used[item] - to.plant.made[item]
  // Net withdrawals continue during the outbound trip. Never count the
  // same shipment twice or ship surplus that the destination will produce.
  const target = to.plant.target[item]
  const forecast = shortage(to, item, pending) + (net * days) / 30
  const room = target - stock(to, item) + (net * days) / 30 - pending
  const terms = agreement(w, from, to, item)
  const want = Math.min(
    terms?.quantity ?? Infinity,
    Math.max(order.quantity, (net * days) / 30),
    Math.max(0, forecast),
    room,
    maxQuantity(f, item),
    surplus(from, item),
    budget / Math.max(0.001, askPrice(from, item)),
  )
  if (!(want > 0)) return false
  let quantity = want
  let plan = roundTrip(w, from, to, r, productSize(item, quantity))
  if (!plan) {
    const available = Math.max(
      0,
      ...(from.parked ?? []).map((h) => maxQuantity(f, item, h)),
    )
    if (available > 0 && available < want) {
      quantity = available
      plan = roundTrip(w, from, to, r, productSize(item, quantity))
    }
    if (!plan) {
      const bid =
        matchGrade(from, to, item, bidPrice(to, item)) /
        (1 + tariff(w, from.ownerId, to.ownerId, item))
      const gain =
        want *
        (bid * retention(item, r.arrive - r.depart) - askPrice(from, item))
      requestFreighter(w, from, productSize(item, want), r, gain)
      return false
    }
  }
  const { cost } = plan
  const none = empty()
  if (!canLoad(from, none, cost, 0.2))
    return hold(
      from,
      w.day,
      from.stock.fuel - cost.fuel < from.reserves.fuel * 0.2
        ? '燃料不足'
        : '運航資材不足',
    )
  let expenses = plan.crewCr + plan.depotCr
  let materials = plan.depotCr
  for (let i = 0; i < 5; i++) {
    const res = resources[i]
    if (
      cost[res] > 0 &&
      from.stock[res] - cost[res] < 0.22 * from.reserves[res]
    )
      return false
    expenses += cost[res] * (from.plant.unitCost?.[i] ?? from.plant.price[i])
    materials += cost[res] * from.plant.price[i]
  }
  const preview: Ship = {
    kind: 'cargo',
    ownerId: f.id,
    originId: from.id,
    route: r,
    engine: plan.freighter.engine,
    id: '',
    bodyId: from.bodyId,
    name: '',
    cargo: none,
    passengers: 0,
    strength: 0,
    dvLeft: 0,
  }
  const risk = voyageRisk(w, preview)
  expenses +=
    ((r.arrive - r.depart) * (0.03 + 0.0002 * quantity)) /
      (localTech(from, f).automation ?? 1) +
    (from.plant.price[item] * quantity * 0.06 * days) / YEAR
  const contract = makeContract(
    w,
    from,
    to,
    item,
    quantity,
    expenses,
    r.arrive - r.depart,
    risk,
    terms,
  )
  if (!contract || contract.cost > budget)
    return hold(from, w.day, !contract ? '運賃込みで採算割れ' : '信用枠不足')
  contract.materialsCr = materials
  load(from, none, cost)
  for (let i = 0; i < 5; i++) from.plant.stock[i] = from.stock[resources[i]]
  add(from, item, -quantity)
  const ship = launch(w, 'cargo', f, from, r, to.id, cost)
  ship.trade = true
  assignFreighter(ship, plan, w)
  ship.contract = contract
  const expected =
    quantity *
      contract.unitPrice *
      retention(item, r.arrive - r.depart) *
      (1 - risk) -
    contract.cost
  recordShipment(w, from, to, item, quantity, expected)
  placeOrder(w, from, to, item, quantity, contract.unitPrice, ship)
  ship.purpose =
    products[item].name +
    ((w.lines?.[lineKey(from, to, item)]?.trips ?? 0) > 1
      ? 'の定期輸送'
      : 'の輸出')
  return contract
}

// The seller compares its best current alternative to the all-in delivered
// bid. Historical unit costs, including prior legs, stay fixed until delivery.
function makeContract(
  w: World,
  from: Port,
  to: Port,
  item: number,
  quantity: number,
  expenses: number,
  days: number,
  risk: number,
  terms?: Agreement,
): Contract | undefined {
  const ask = askPrice(from, item)
  const bid =
    matchGrade(from, to, item, bidPrice(to, item)) /
    (1 + tariff(w, from.ownerId, to.ownerId, item))
  const arrival = quantity * retention(item, days) * (1 - risk)
  if (!(arrival > 0)) return
  const floor = (ask * quantity + expenses) / arrival
  const unitPrice = agreedPrice(terms, floor, bid)
  if (!unitPrice) return
  const unitCost = from.plant.unitCost?.[item] ?? from.plant.price[item]
  const embeddedFreight =
    from.plant.embeddedFreight?.[item] ?? from.plant.stockFreight?.[item] ?? 0
  const procurement = unitCost * quantity
  return {
    item,
    quantity,
    unitPrice,
    buyer: to.ownerId,
    seller: from.ownerId,
    cost: procurement + expenses,
    quality: from.plant.quality?.[item] ?? 1,
    procurement,
    goodsCr: from.plant.price[item] * quantity,
    unitCost,
    embeddedFreight,
    upstreamFreightCr: embeddedFreight * quantity,
  }
}

// On arrival the returning hull and its empty burn are already paid. Tender
// only spare capacity, at the marginal freight cost of a loaded return.
export function loadBackhaul(w: World, ship: Ship) {
  const h = ship.freighter,
    r = ship.route
  if (h?.leg !== 'empty' || !r) return
  const from = w.bases[ship.originId!],
    to = w.bases[ship.targetId!]
  if (
    !open(from) ||
    !open(to) ||
    !canExport(w, from) ||
    to.ownerId !== ship.ownerId
  )
    return
  const owner = w.factions[ship.ownerId]
  const days = r.arrive - r.depart
  const risk = voyageRisk(w, ship)
  const pending = new Float64Array(products.length)
  for (const id in w.ships) {
    const other = w.ships[id]
    if (other.contract && other.targetId === to.id)
      pending[other.contract.item] += other.contract.quantity
  }
  let best: { contract: Contract; cost: Goods; net: number } | undefined
  for (let i = 0; i < products.length; i++) {
    if (i === 2 || (i === 3 && to.unmanned)) continue
    const excess = surplus(from, i)
    if (!(excess > 0)) continue
    const made = Math.max(0, to.plant.made[i] - to.plant.used[i])
    const need = shortage(to, i, pending[i]) - (made * (r.arrive - w.day)) / 30
    const quantity = Math.min(excess, need, maxQuantity(owner, i, h))
    if (!(quantity > 0) || price(from, i) >= price(to, i)) continue
    const cost = marginalCost(w, ship, from, productSize(i, quantity))
    const manifest = empty()
    if (i < 5) manifest[resources[i]] = quantity
    if (!canLoad(from, manifest, cost, 0.1)) continue
    let expenses = quantity * (0.006 * products[i].volume + 0.0002 * days)
    for (let j = 0; j < 5; j++)
      expenses +=
        cost[resources[j]] * (from.plant.unitCost?.[j] ?? from.plant.price[j])
    const contract = makeContract(
      w,
      from,
      to,
      i,
      quantity,
      expenses,
      days,
      risk,
    )
    if (!contract) continue
    const accepted = quantity * retention(i, days) * (1 - risk)
    const margin = contract.unitPrice * accepted - contract.cost
    if (!(margin > 0)) continue
    // Allocate a share of the prepaid return cost based on hold usage.
    // Cap it at half of the expected surplus and the buyer's bid headroom.
    // Half of the fee is passed on in the negotiated price.
    const bid =
      matchGrade(from, to, i, bidPrice(to, i)) /
      (1 + tariff(w, from.ownerId, to.ownerId, i))
    const fee = Math.max(
      0,
      Math.min(
        h.returnCr * loadRatio(productSize(i, quantity), h),
        margin / 2,
        (bid - contract.unitPrice) * accepted,
      ),
    )
    contract.sharedCr = fee
    contract.cost += fee
    contract.unitPrice += (fee * 0.5) / accepted
    const net = margin - fee * 0.5
    if (net > (best?.net ?? 0)) best = { contract, cost, net }
  }
  if (!best) return
  const { contract, cost } = best,
    { item, quantity } = contract
  contract.materialsCr = resources.reduce(
    (sum, r, i) => sum + cost[r] * from.plant.price[i],
    0,
  )
  load(from, empty(), cost)
  for (let i = 0; i < 5; i++) from.plant.stock[i] = from.stock[resources[i]]
  add(from, item, -quantity)
  if (item < 5) ship.cargo[resources[item]] = quantity
  ship.freighter = { ...h, leg: 'backhaul', ...productSize(item, quantity) }
  ship.contract = contract
  ship.cost = cost
  ship.freightCr = contract.cost - contract.procurement!
  ship.purpose = products[item].name + 'の復路輸送'
}

export function settleContract(w: World, s: Ship, success: boolean): void {
  const c = s.contract
  if (!c) return
  delete s.contract
  const seller = c.seller ?? s.ownerId
  const from = w.bases[s.originId!],
    to = w.bases[s.targetId!]
  let received = 0
  if (
    success &&
    open(to) &&
    to.ownerId === c.buyer &&
    Number.isFinite(tariff(w, seller, c.buyer, c.item))
  ) {
    const days = s.route ? s.route.arrive - s.route.depart : 0
    received = Math.min(
      c.quantity * retention(c.item, days),
      Math.max(0, to.plant.target[c.item] - stock(to, c.item)),
    )
    add(to, c.item, received)
    if (c.item < 5 && received > 0 && s.route) {
      const flows = (w.flows[s.route.from + '|' + s.route.to] ??= empty())
      flows[resources[c.item]] += received
    }
  }
  const fixed = !!s.agreement
  acceptOrder(w, s, received)
  const limit =
    (to.plant?.price[c.item] ?? 0) / (1 + tariff(w, seller, to.ownerId, c.item))
  bookSale(
    w,
    from,
    to,
    c.item,
    received,
    fixed ? c.unitPrice : Math.min(c.unitPrice, limit),
    c.cost,
    seller,
    c.procurement === undefined ? 0 : c.cost - c.procurement,
    c.upstreamFreightCr,
    c.sharedCr ? { owner: s.ownerId, amount: c.sharedCr } : undefined,
    c.quality ?? 1,
    c.goodsCr ?? c.procurement ?? c.cost,
    // Contracts signed before materials were recorded: charge every expense.
    c.materialsCr ??
      Math.max(0, c.cost - (c.procurement ?? c.cost) - (c.sharedCr ?? 0)),
  )
}
