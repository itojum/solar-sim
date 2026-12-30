import { orbitalRadius } from '../orbit/kepler'
import { engine } from '../wasm/engine'
import { START_DAY } from './core'
import { lifeReserves } from './stability'
import { stock, type Port } from './portQuotes'
import { lineKey } from './lines'
import { products } from './products'
import { exportable } from './regionalPolicy'
import { tariff } from './tariff'
import type { SpaceBids } from './commerceWasm'
import type { Candidate } from './commerce'
import type { PortOrders, OrderBook } from './orderBook'
import type { ResaleBid } from './resale'
import type { World } from './types'

type Seller = {
  row: PortOrders
  from: Port
  ask: number
  free?: number
  surveyed: Map<Port, boolean>
}
export type SpaceBuyer = {
  to: Port
  row: PortOrders
  manifest?: Float64Array
  remaining?: number[]
  resale?: Map<number, ResaleBid>
}
type ShippingStock = (w: World, p: Port, i: number, row: PortOrders) => number

// A fixed seller snapshot precedes the ground auction. Re-price the same
// catalogue after ground bookings instead of adding newly stocked sellers.
export function marketSurvey(
  w: World,
  cycle: number,
  ports: Port[],
  sellers: Port[],
  orders: OrderBook,
  available: (p: Port) => number,
  capacity: (p: Port) => number,
  shippingStock: ShippingStock,
  offers: Seller[][],
  direct: Seller[][],
  singleSurface: (string | undefined)[],
  requests: Map<Port, number>,
) {
  const rows = [w.day, Math.floor((w.day - START_DAY) / 30), cycle]
  const exporting = new Set(sellers)
  const items: number[] = []
  for (const b of ports) {
    const start = rows.length,
      room = available(b)
    rows.push(
      Number(b.id.slice(1)),
      b.founded,
      +!!b.blockade,
      b.damage,
      +(b.kind === 'colony' && b.status !== 'stable'),
      lifeReserves(b),
      b.cycles?.oxygenCoverage ?? 1,
      room,
      capacity(b),
      b.parked?.length ?? 0,
      0,
      0,
      0,
      0,
    )
    if (!exporting.has(b) || room <= 0) continue
    const row = orders.at(b)
    for (let i = 5; i < products.length; i++) {
      const held = stock(b, i)
      if (!(held > 0)) continue
      items.push(i)
      rows.push(held, shippingStock(w, b, i, row), 0)
      rows[start + 10]++
    }
  }
  const data = engine!.world!.ledger(210, rows.length, (d) => d.set(rows))
  let offset = 3,
    j = 0
  const reviewing = new Set<Port>()
  for (const from of ports) {
    const count = data[offset + 10]
    if (data[offset + 11]) reviewing.add(from)
    requests.set(from, data[offset + 12])
    offset += 14
    if (!count) continue
    const seller: Seller = {
      from,
      row: orders.at(from),
      ask: 0,
      surveyed: new Map(),
    }
    for (let k = 0; k < count; k++, offset += 3) {
      const item = items[j++]
      const listed = data[offset + 2]
      if (!listed) continue
      offers[item].push(seller)
      if (listed !== 2) continue
      if (!direct[item].length && !from.ring) singleSurface[item] = from.bodyId
      else if (from.ring || singleSurface[item] !== from.bodyId)
        singleSurface[item] = undefined
      direct[item].push(seller)
    }
  }
  return reviewing
}

// One seller sort per item. The consumer of this ledger still applies
// agreement and trade restrictions before the existing pricing ledger (127).
export function collectSpace(
  w: World,
  ports: Port[],
  buyers: SpaceBuyer[],
  offers: Seller[][],
  period: number,
  reviewDay: number,
  attempted: Set<string>,
  shippingStock: ShippingStock,
  ceiling: (
    w: World,
    p: Port,
    i: number,
    pending: number,
    bid: number,
  ) => number,
  spot: SpaceBids,
) {
  if (!buyers.length) return
  const ids = new Map(ports.map((p, i) => [p.id, i]))
  const bodies = new Map(
    [...new Set(ports.map((p) => p.bodyId))].map((id, i) => [id, i]),
  )
  const groups: {
    item: number
    offset: number
    to: Port
    merchant?: ResaleBid
    local: number
    cap: number
  }[] = []
  const rows = [period, Math.floor((reviewDay - START_DAY) / 30)]
  for (let i = 5; i < offers.length; i++) {
    const sellers = offers[i]
    if (!sellers.length) continue
    let header = -1
    for (const { to, row, remaining, manifest, resale } of buyers) {
      const merchant = resale?.get(i)
      if (!merchant && (to.plant.target[i] <= 0 || remaining?.[i] === 0))
        continue
      const pending = manifest?.[i] ?? 0
      const wanted = merchant ? 0 : row.wanted(i)
      if (!merchant && wanted <= pending) continue
      if (header < 0) {
        header = rows.length
        rows.push(sellers.length, 0)
        for (const [j, { from, row }] of sellers.entries())
          rows.push(
            j,
            ids.get(from.id)!,
            Number(from.id.slice(1)),
            bodies.get(from.bodyId)!,
            orbitalRadius(from.bodyId),
            +!!from.ring,
            row.ask(i),
          )
      }
      const local = merchant?.bid ?? row.bid(i)
      const cap =
        merchant || i < 34 || i > 36 || !to.plant.dockWait
          ? local
          : ceiling(w, to, i, pending, local)
      groups.push({ item: i, offset: rows.length, to, merchant, local, cap })
      rows[header + 1]++
      rows.push(
        ids.get(to.id)!,
        Number(to.id.slice(1)),
        bodies.get(to.bodyId)!,
        orbitalRadius(to.bodyId),
        +!!to.ring,
        merchant ? (ids.get(merchant.outlet) ?? -1) : -1,
        to.plant.target[i],
        remaining?.[i] ?? Infinity,
        wanted,
        pending,
        merchant?.quantity ?? -1,
        cap,
      )
      for (let j = 0; j < 18; j++) rows.push(0)
    }
  }
  if (!groups.length) return
  const result = engine!.world!.ledger(211, rows.length, (d) => d.set(rows))
  // The first bid can build the supplier risk book in the same scratch
  // memory. Preserve just the need, length and selected IDs for each buyer.
  for (const { offset } of groups) {
    const end = offset + 14 + result[offset + 13]
    for (let j = offset + 12; j < end; j++) rows[j] = result[j]
  }
  let item = -1
  const free: number[] = []
  for (const { item: i, offset, to, merchant, local, cap } of groups) {
    if (i !== item) {
      free.length = 0
      item = i
    }
    const count = rows[offset + 13]
    let group: ReturnType<SpaceBids['start']> | undefined
    for (let k = 0; k < count; k++) {
      const id = rows[offset + 14 + k]
      const { from, row } = offers[i][id]
      const key = lineKey(from, to, i)
      if (w.lines?.[key] || attempted.has(key)) continue
      const gross = 1 + tariff(w, from.ownerId, to.ownerId, i)
      const available = exportable(
        w,
        from,
        to,
        i,
        (free[id] ??= shippingStock(w, from, i, row)),
      )
      spot.add(
        (group ??= spot.start(local, cap)),
        from,
        to,
        i,
        row.ask(i),
        gross,
        rows[offset + 12],
        available,
        merchant,
      )
    }
  }
}

export function dispatchRules(
  options: Candidate[][],
  priority: Map<Candidate[], number>,
  available: (p: Port) => number,
) {
  const rows = [0, 0]
  const docks: Candidate[][] = []
  let count = 0
  for (const bids of options) {
    count += bids.length
    const ahead = priority.get(bids)
    if (ahead === undefined || ahead < 0) continue
    const { from, to } = bids[0].offer
    docks.push(bids)
    rows.push(
      ahead,
      +!!to.criticalMonths,
      from.parked?.length ?? 0,
      available(from),
      available(to),
      0,
    )
  }
  rows[0] = count
  rows[1] = docks.length
  const data = engine!.world!.ledger(212, rows.length + count, (d) => {
    d.set(rows.slice(0, 2))
    d.set(rows.slice(2), 2 + count)
  })
  const ceiling = new Map<Candidate[], number>()
  for (const [j, bids] of docks.entries()) {
    const max = data[2 + count + j * 6 + 5]
    if (max > 0) ceiling.set(bids, max)
  }
  return { ceiling, required: data.slice(2, 2 + count) }
}
