import { engine } from '../wasm/engine'
import { baseIndex } from './baseIndex'
import { shipIds } from './shipIds'
import { clearRow, numericRow } from './numericRows'
import { OrderBook, type PortOrders } from './orderBook'
import { shortlist, marketLimit } from './shortlist'
import { lastComponent, surveyProcessing } from './processing'
import { growPit } from './pits'
import { plantLines } from './pitLines'
import { clamp, resources, START_DAY } from './core'
import { facilityName, firstFactory, firstPlant } from './factories'
import { installed } from './industry'
import { diggingAt, raw } from './ore'
import { depletion, open, type Port } from './portQuotes'
import { normal, products, siteRestriction } from './products'
import { reviewMonths } from './rotation'
import { canExport } from './stability'
import { separation } from './strategy'
import { tariff } from './tariff'
import type { World } from './types'

// Merchants ask mining towns for raw material that other bodies are short of. Without
// this a town plans for its own few buyers, digs nothing to spare, and the first
// cargo that would lead to a supply contract never exists. An inquiry is not a
// sale: no money moves, and each voyage is still priced and refused on its own.
// Merchants leave this margin for lost cargo, waiting and wrong estimates.
const caution = 1.25
// A town gathers this many months of output for one departure.
export const cargoMonths = 3

// Rough freight in Cr per unit of mass. Voyages between Earth, Mars and Jupiter
// in 300-year runs cost about 0.5 to 3. Only used to decide whom to ask.
export function roughFreight(from: string, to: string, i: number) {
  return products[i].mass * (0.5 + 0.35 * separation(from, to))
}

type Buyer = {
  port: Port
  gap: number
  flow: number
  bid: number
  own: number
  ownCost: number
  // Capacity of all mines that could serve it.
  rivals: number
}
type Miner = {
  from: Port
  name: string
  rated: number
  end: number
}

// Stock kept for merchants, on top of what the town needs for itself.
export function exportStore(b: { plant?: Port['plant'] }, i: number) {
  return cargoMonths * (b.plant?.inquiries?.[i] ?? 0)
}

// Banks lend against these invoices until the ships arrive.
function countAfloat(w: World) {
  for (const b of baseIndex(w).all) {
    const row = b.plant?.afloat
    if (row) clearRow(row)
  }
  const events: number[] = []
  const slots = new Map<number[], Map<number, number>>()
  let n = 0
  function add(row: number[], i: number, value: number, price: number) {
    if (!engine?.world) {
      row[i] += value * price
      return
    }
    let ids = slots.get(row)
    if (!ids) slots.set(row, (ids = new Map()))
    let id = ids.get(i)
    if (id === undefined) ids.set(i, (id = n++))
    events.push(id, value, price)
  }
  const count = (port: string, item: number, value: number, price = 1) => {
    const p = w.bases[port]?.plant
    if (p) add((p.afloat ??= numericRow(40)), item, value, price)
  }
  const incoming = new Map<string, number[]>()
  function expect(port: string, item: number, n: number) {
    let loads = incoming.get(port)
    if (!loads) incoming.set(port, (loads = numericRow(40)))
    add(loads, item, n, 1)
  }
  for (const id of shipIds(w)) {
    const s = w.ships[id]
    if (!s) continue
    const port = s.originId,
      q = s.quote
    if (s.targetId) {
      if (s.contract) expect(s.targetId, s.contract.item, s.contract.quantity)
      for (const { contract: c, stop } of s.parcels ?? [])
        expect(stop?.targetId ?? s.targetId, c.item, c.quantity)
    }
    if (!port) continue
    if (s.contract) count(port, s.contract.item, s.contract.goodsCr ?? 0)
    if (q)
      count(
        port,
        resources.indexOf(q.resource),
        q.quantity,
        q.localPrice ?? q.buyPrice,
      )
    if (s.parcels)
      for (const { contract: c } of s.parcels)
        count(port, c.item, c.goodsCr ?? 0)
  }
  for (const { originId, targetId, contract } of w.lastMile ?? []) {
    if (!contract) continue
    if (targetId) expect(targetId, contract.item, contract.quantity)
    if (originId) count(originId, contract.item, contract.goodsCr ?? 0)
  }
  if (n) {
    const result = engine!.world!.ledger(83, 1 + n + events.length, (data) => {
      data[0] = n
      data.set(events, 1 + n)
    })
    for (const [row, ids] of slots)
      for (const [i, id] of ids) row[i] = result[1 + id]
  }
  return incoming
}

// Distant buyers are surveyed at every other closing. Between surveys the mines
// work from the last result, but a closed port must lose its inquiries at once.
export function reviewExports(w: World, book?: OrderBook) {
  const months = reviewMonths.exports
  if (Math.round((w.day - START_DAY) / 30) % months === 0)
    return surveyExports(w, book, months)
  for (const b of baseIndex(w).all) {
    const p = b.plant
    if (!p || open(b)) continue
    if (p.prospects) p.prospects = undefined
    p.inquiries?.fill(0)
    p.netback?.fill(0)
  }
}

// Run after the market has cleared. Next month's production reads the result.
export function surveyExports(w: World, book = new OrderBook(), months = 1) {
  const incoming = countAfloat(w)
  const rows: PortOrders[] = []
  for (const b of baseIndex(w).all) {
    if (b.plant?.prospects) b.plant.prospects = undefined
    if (!open(b)) {
      b.plant?.inquiries?.fill(0, firstFactory)
      b.plant?.netback?.fill(0, firstFactory)
      continue
    }
    rows.push(book.at(b))
    b.plant.inquiries?.fill(0, 0, firstFactory)
    b.plant.netback?.fill(0, 0, firstFactory)
  }
  // The survey excludes same-body pairs. A closed last outpost must still
  // cancel prior inquiries. Keep accounting for cargo already in transit.
  if (rows.every(({ port }) => port.bodyId === rows[0].port.bodyId)) {
    for (const { port } of rows) {
      const { inquiries, netback } = port.plant
      if (!inquiries && !netback) continue
      for (let i = firstFactory; i <= lastComponent; i++) {
        if (inquiries?.[i]) inquiries[i] = 0
        if (netback?.[i]) netback[i] = 0
      }
    }
    return
  }
  const exporters: Port[] = []
  for (const { port } of rows) if (canExport(w, port)) exporters.push(port)
  // Reprice after local deliveries and clearing old raw-material buffers.
  if (engine?.world) book.prepare(rows.map((row) => row.port))
  surveyProcessing(w, rows, exporters, incoming, roughFreight, caution)
  const sources = exporters.filter((port) => !port.ring)
  const selected: Buyer[] = []
  const ledger = engine?.world ? [caution] : undefined
  const plans: { from: Port; item: number; offset: number; name: string }[] = []
  // Each mineral is settled before the next. Keep the short lists and
  // their storage within this survey; none of the scratch rows escape.
  const buyers: Buyer[] = [], pool: Buyer[] = []
  const miners: Miner[] = []
  const sales: { buyer: Buyer; flow: number; net: number }[] = []
  for (const i of raw) {
    let highest = 0, count = 0
    buyers.length = 0
    miners.length = 0
    for (const row of rows) {
      const port = row.port
      if (port.plant.target[i] <= 0) continue
      const gap = row.wanted(i)
      if (!(gap > 0)) continue
      const bid = row.bid(i)
      highest = Math.max(highest, bid)
      const buyer = (pool[buyers.length] ??= {
        port, gap, bid, flow: 0, own: 0, ownCost: 0, rivals: 0,
      })
      buyer.port = port
      buyer.gap = gap
      buyer.bid = bid
      buyer.rivals = 0
      // Only expandable mines need the breakdown for investment.
      if (!ledger && i >= firstPlant) {
        const { used, made, price, productionCost } = port.plant
        buyer.flow = Math.max(0, used[i] - made[i]) + Math.max(0, depletion(port, i)) / 12
        buyer.own = Math.min(made[i], used[i])
        buyer.ownCost = Math.min(price[i], productionCost?.[i] ?? price[i])
      }
      buyers.push(buyer)
    }
    if (!buyers.length) continue
    // If every shortage is on one body, its own mines cannot serve
    // any of them. Keep all buyers in the ranking for other sources.
    const body = buyers[0].port.bodyId
    const local = buyers.every(({ port }) => port.bodyId === body)
    const ranked = buyers.length > marketLimit
    if (ranked) buyers.sort((a, b) => b.bid - a.bid)
    const start = ledger?.length ?? 0
    const indexes = ledger ? new Map<Buyer, number>() : undefined
    if (ledger) {
      ledger.push(buyers.length, 0)
      for (const buyer of buyers) {
        const p = buyer.port.plant
        indexes!.set(buyer, indexes!.size)
        ledger.push(
          buyer.gap,
          buyer.bid,
          p.used[i],
          p.made[i],
          depletion(buyer.port, i),
          p.price[i],
          p.productionCost?.[i] ?? p.price[i],
          0,
        )
      }
    }
    // Even zero separation costs half the unit mass. The same lower
    // bound applies to a small unsorted market and to every rotating list.
    const ceiling = highest / caution - 0.5 * products[i].mass
    for (const from of sources) {
      if (local && from.bodyId === body) continue
      const cost = from.plant.productionCost?.[i] ?? products[i].price
      if (ceiling <= cost || siteRestriction(from, w.factions[from.ownerId], i)) continue
      if (ledger) {
        const offset = ledger.length,
          name = facilityName(from, i)!
        const p = from.plant
        ledger[start + 1]++
        plans.push({ from, item: i, offset, name })
        ledger.push(
          0,
          cost,
          i < firstPlant ? 0 : installed(from),
          normal[i],
          plantLines(from, from.businesses?.[name]),
          diggingAt(from, i),
          p.available?.[i] ?? 0,
          from.supplyOrders?.[i] ?? 0,
          0,
          0,
          0,
          0,
          0,
          0,
        )
        for (const buyer of shortlist(buyers, w.day, from.id, selected)) {
          if (ranked && buyer.bid / caution <= cost) break
          const port = buyer.port
          if (port.bodyId === from.bodyId) continue
          ledger[offset]++
          ledger.push(
            indexes!.get(buyer)!,
            roughFreight(from.bodyId, port.bodyId, i),
            tariff(w, from.ownerId, port.ownerId, i),
            0,
            0,
          )
        }
        continue
      }
      let best = 0,
        gap = 0
      const first = count
      for (const buyer of shortlist(buyers, w.day, from.id, selected)) {
        const { port, bid } = buyer
        if (bid / caution <= cost) {
          if (ranked) break
          continue
        }
        if (port.bodyId === from.bodyId) continue
        const freight = roughFreight(from.bodyId, port.bodyId, i)
        if (bid / caution - freight <= cost) continue
        const duty = (1 + tariff(w, from.ownerId, port.ownerId, i)) * caution
        const net = bid / duty - freight
        if (!(net > cost)) continue
        gap += buyer.gap
        best = Math.max(best, net)
        if (i < firstPlant) continue
        const later = buyer.ownCost / duty - freight
        const own = later > cost ? buyer.own : 0
        const flow = buyer.flow + own
        if (flow > 0) {
          const sale = (sales[count++] ??= { buyer, flow, net: 0 })
          sale.buyer = buyer
          sale.flow = flow
          sale.net = (buyer.flow * net + own * later) / flow
        }
      }
      if (!gap) continue
      // Ask for a little more than the present mine can dig, so that a paying
      // one has a reason to grow. Contracts already signed are counted apart.
      const name = facilityName(from, i)!
      const p = from.plant
      // Automation and shifts can lift a working mine well above its size.
      const rated = Math.max(
        i < firstPlant
          ? 0
          : (installed(from) *
              normal[i] *
              plantLines(from, from.businesses?.[name])) /
              diggingAt(from, i),
        p.available?.[i] ?? 0,
      )
      const orders = (p.inquiries ??= numericRow(40))
      orders[i] = clamp(1.5 * rated - (from.supplyOrders?.[i] ?? 0), gap)
      ;(p.netback ??= numericRow(40))[i] = best
      if (count === first) continue
      for (let k = first; k < count; k++) sales[k].buyer.rivals += rated
      miners.push({ from, name, rated, end: count })
    }
    // All of them see the same shortage, so none may count on more than its part.
    let cursor = 0
    for (const { from, name, rated, end } of miners) {
      let room = 0,
        value = 0
      while (cursor < end) {
        const { buyer, flow, net } = sales[cursor++]
        const part = (flow * rated) / buyer.rivals
        room += part
        value += part * net
      }
      // Basic facilities are enlarged as public works instead.
      if (room > 0 && i >= firstPlant)
        growPit(w, from, i, name, room, value / room, months)
    }
  }
  if (ledger && plans.length) {
    // Opening a pit spends capital and can reuse Wasm storage. Preserve
    // the calculated order and margin before applying investments in order.
    const result = engine!.world!.ledger(81, ledger.length, (data) =>
      data.set(ledger),
    )
    const growth: {
      from: Port
      item: number
      name: string
      room: number
      price: number
    }[] = []
    for (const { from, item, offset, name } of plans) {
      if (!result[offset + 9]) continue
      const p = from.plant
      ;(p.inquiries ??= numericRow(40))[item] = result[offset + 11]
      ;(p.netback ??= numericRow(40))[item] = result[offset + 10]
      const room = result[offset + 12]
      if (room > 0 && item >= firstPlant)
        growth.push({ from, item, name, room, price: result[offset + 13] })
    }
    for (const { from, item, name, room, price } of growth)
      growPit(w, from, item, name, room, price, months)
  }
}
