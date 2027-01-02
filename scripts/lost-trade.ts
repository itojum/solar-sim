import { baseIndex } from '../src/sim/baseIndex'
import { routeKey } from '../src/sim/carrier'
import { canImport } from '../src/sim/importFunds'
import { step } from '../src/sim/index'
import { canExport } from '../src/sim/stability'
import { credit, handlingRoom } from '../src/sim/lines'
import {
  askPrice,
  bidPrice,
  localFreight,
  open,
  relativeGrade,
  shippingSurplus,
  shortage,
  stock,
  storeGoal,
  surplus,
  type Port,
} from '../src/sim/portQuotes'
import { products } from '../src/sim/products'
import { shippingEstimate } from '../src/sim/resale'
import { exportable } from '../src/sim/regionalPolicy'
import { upgradeResearchSave } from '../src/sim/researchSave'
import { layOutWorld } from '../src/sim/shapes'
import { tariff } from '../src/sim/tariff'
import type { Base, World } from '../src/sim/types'
import type { Save } from '../src/worker/types'

// Every unfilled quantity is booked under one reason only: the furthest
// stage that a supplier with goods to spare reached. Values are at the buyer's own bid.
export const reasons = [
  '供給不足',
  '禁輸・輸出制限',
  '売値が買値以上',
  '運賃・関税で採算割れ',
  '買い手の資金不足',
  '売り手の資金不足',
  '荷役枠なし',
  '船なし',
  '積み合わせ待ち',
  '候補あり・未出荷',
] as const

const sameGround = (a: Port, b: Port) =>
  a.bodyId === b.bodyId && !a.ring && !b.ring

function spare(from: Port, i: number) {
  return shippingSurplus(from, i, surplus(from, i))
}

// Judged once after the monthly market, on the terms that are left then.
// Suppliers serve the furthest stage first. Their stock is spent once, so
// two buyers never count on the same goods. The rest has no supply at all.
type Chunk = { reason: number; seller?: Port; part: number }
function judge(
  w: World,
  sellers: Port[],
  left: Map<Port, number>,
  to: Port,
  i: number,
  bid: number,
  gap: number,
) {
  const offers: { from: Port; stage: number; landed: number }[] = []
  for (const from of sellers) {
    if (from === to || !((left.get(from) ?? 0) > 0)) continue
    const free = left.get(from)!
    const duty = tariff(w, from.ownerId, to.ownerId, i)
    let stage = 9,
      landed = Infinity
    if (!Number.isFinite(duty) || !(exportable(w, from, to, i, free) > 0))
      stage = 1
    else {
      const ask = askPrice(from, i)
      const grade = relativeGrade(from, to, i)
      const ground = sameGround(from, to)
      landed = ground
        ? ((ask + localFreight(from, to, i, ask)) * (1 + duty)) / grade
        : shippingEstimate(w, from, to, i, ask, 1 + duty)
      if (ask >= bid * grade) stage = 2
      else if (!(landed < bid)) stage = 3
      else if (!canImport(w, to)) stage = 4
      else if (!(credit(w, from) > 0)) stage = 5
      else if (!ground && (!handlingRoom(w, from) || !handlingRoom(w, to)))
        stage = 6
      else if (!ground && !from.parked?.length) stage = 7
      else if (!ground && w.quays?.[routeKey(from, to)] !== undefined) stage = 8
    }
    offers.push({ from, stage, landed })
  }
  offers.sort((a, b) => b.stage - a.stage || a.landed - b.landed)
  const chunks: Chunk[] = []
  let need = gap
  for (const { from, stage } of offers) {
    if (!(need > 1e-9 * gap)) break
    const n = Math.min(need, left.get(from)!)
    left.set(from, left.get(from)! - n)
    need -= n
    chunks.push({ reason: stage, seller: from, part: n / gap })
  }
  if (need > 1e-9 * gap) chunks.push({ reason: 0, part: need / gap })
  return chunks
}

function incomingGoods(w: World) {
  const rows = new Map<string, Float64Array>()
  const add = (id: string | undefined, i: number, n: number) => {
    if (!id) return
    let row = rows.get(id)
    if (!row) rows.set(id, (row = new Float64Array(products.length)))
    row[i] += n
  }
  for (const s of [...Object.values(w.ships), ...(w.lastMile ?? [])]) {
    if (s.contract) add(s.targetId, s.contract.item, s.contract.quantity)
    for (const { contract: c, stop } of s.parcels ?? [])
      add(stop?.targetId ?? s.targetId, c.item, c.quantity)
  }
  for (const load of w.ground?.transit ?? [])
    for (const p of load.items) add(load.to, p.item, p.quantity)
  return rows
}

export function audit(save: Save, days: number) {
  const w = save.world
  layOutWorld(w)
  upgradeResearchSave(w, save.version)
  const cr = w.usdPerCr ?? 1
  const trade = { space: {} as any, ground: {} as any }
  const countries: Record<string, number[]> = {}
  const items: Record<string, number[]> = {}
  const home: Record<string, { ordered: number; bought: number }> = {}
  let unfunded = 0
  const voyages = { ships: 0, wait: 0, cruise: 0, load: 0 }
  const stores = {
    months: 0,
    empty: 0,
    emptyCovered: 0,
    emptyImported: 0,
    episodes: 0,
    low: 0,
    over: 0,
    spoiledCr: 0,
  }
  const seen = new Set(Object.keys(w.ships))
  const vacant = new Set<string>()
  let periods = 0
  for (let day = 0; day < days; day++) {
    step(w)
    for (const id in w.ships) {
      if (seen.has(id)) continue
      seen.add(id)
      const s = w.ships[id]
      if (!s.trade || !s.route || !(s.contract || s.quote) || s.route.from === s.route.to) continue
      const h = s.freighter
      voyages.ships++
      voyages.wait += Math.max(0, s.route.depart - w.day)
      voyages.cruise += s.route.arrive - s.route.depart
      if (h) voyages.load += Math.max(h.mass / h.maxMass, h.volume / h.maxVolume)
    }
    if (w.accountsDay !== w.day) continue
    periods++
    const ports = baseIndex(w).all.filter((b): b is Port => open(b))
    const sellers = ports.filter((b) => canExport(w, b))
    const pending = incomingGoods(w)
    for (let i = 5; i < products.length; i++) {
      const orders: { to: Port; gap: number; bid: number; urgent: boolean; empty: boolean }[] = []
      for (const to of ports) {
        const goal = storeGoal(to, i)
        const p = to.plant
        if (!(goal > 0)) continue
        const held = stock(to, i),
          due = pending.get(to.id)?.[i] ?? 0
        let empty = false
        if (p.used[i] > 0 && to.kind !== 'city') {
          stores.months++
          empty = held < 0.05 * p.used[i]
          if (empty) stores.empty++
          // A store without its own production can only be refilled by trade.
          if (empty && !(p.made[i] > 0)) stores.emptyImported++
          const key = to.id + '|' + i
          if (empty && !vacant.has(key)) stores.episodes++
          if (empty) vacant.add(key)
          else vacant.delete(key)
          if (empty && due > 0) stores.emptyCovered++
          if (held + due < 0.68 * goal) stores.low++
          if (held + due > 1.5 * goal) stores.over++
          stores.spoiledCr += (p.spoiled?.[i] ?? 0) * p.price[i] * cr
        }
        const gap = shortage(to, i, due)
        if (gap > 1e-9 * goal)
          orders.push({ to, gap, bid: bidPrice(to, i), urgent: held < 0.68 * goal, empty })
      }
      if (!orders.length) continue
      orders.sort((a, b) => b.bid - a.bid)
      const left = new Map<Port, number>()
      for (const from of sellers) {
        const free = spare(from, i)
        if (free > 0) left.set(from, free)
      }
      for (const { to, gap, bid, urgent, empty } of orders) {
        const chunks = judge(w, sellers, left, to, i, bid, gap)
        // One order is booked once, however many suppliers share it.
        if (Math.abs(chunks.reduce((n, c) => n + c.part, 0) - 1) > 1e-6)
          throw Error('不足量と理由別の合計が一致しません')
        for (const { reason, seller, part } of chunks) {
          const value = gap * bid * cr * part
          // Cities can also fill an order on the ground.
          const scope =
            (seller ? sameGround(seller, to) : to.kind === 'city') ? 'ground' : 'space'
          const row = (trade[scope][reasons[reason]] ??= { orders: 0, value: 0, urgent: 0, empty: 0 })
          row.orders++
          row.value += value
          if (urgent) row.urgent += value
          if (empty) row.empty += part
          ;(items[products[i].name] ??= reasons.map(() => 0))[reason] += value
          if (seller && seller.ownerId !== to.ownerId)
            (countries[w.factions[seller.ownerId].name] ??= reasons.map(() => 0))[reason] += value
        }
      }
    }
    for (const b of Object.values(w.bases) as Base[]) {
      const h = b.households,
        p = b.plant
      if (!h || !p || !(b.population > 0)) continue
      // The same split as settleHouseholds. Sales are booked once: to
      // necessities, then services and durables, and the rest to other goods.
      let essential = 0,
        optional = 0
      for (const g of h.groups) {
        essential += g.essential
        optional += g.optional
      }
      const sold = p.household ?? 0
      const vitalPaid = Math.min(essential, p.essentialPaid ?? 0)
      const wanted = b.serviceDemand ?? 0
      const served = Math.min(wanted, b.serviceSales ?? 0)
      const durable = (h.durableOrder ?? 0) * p.price[32]
      const durablePaid = Math.min(durable, (h.durableBought ?? 0) * p.price[32])
      const goods = Math.max(0, optional - wanted - durable)
      const goodsPaid = Math.min(goods, Math.max(0, sold - vitalPaid - served - durablePaid))
      const add = (kind: string, ordered: number, bought: number) => {
        const row = (home[kind] ??= { ordered: 0, bought: 0 })
        row.ordered += ordered * cr
        row.bought += bought * cr
      }
      add('必需品', essential, vitalPaid)
      add('サービス', wanted, served)
      add('耐久財', durable, durablePaid)
      add('その他の商品', goods, goodsPaid)
      // Necessities that the budget could not cover were never ordered.
      const vital = Math.max(0, essential - (h.basics ?? 0))
      if (h.essentials > 0) unfunded += vital * (1 / h.essentials - 1) * cr
      for (let i = 0; i < (p.unpaid?.length ?? 0); i++)
        unfunded += p.unpaid![i] * p.price[i] * cr
    }
  }
  const top = (o: Record<string, number[]>) =>
    Object.fromEntries(
      Object.entries(o)
        .sort((a, b) => b[1].reduce((n, x) => n + x, 0) - a[1].reduce((n, x) => n + x, 0))
        .slice(0, 10)
        .map(([k, v]) => [k, v.map((x) => Math.round(x / periods / 1e6))]),
    )
  return {
    seed: w.seed,
    periods,
    reasons,
    trade,
    items: top(items),
    countries: top(countries),
    home,
    unfunded,
    voyages: {
      ships: voyages.ships,
      wait: voyages.wait / voyages.ships,
      cruise: voyages.cruise / voyages.ships,
      load: voyages.load / voyages.ships,
    },
    stores,
  }
}
