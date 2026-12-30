import { engine } from '../wasm/engine'
import type { Candidate, Leg, Waiting } from './commerce'
import { dockHeld, dockTarget } from './dockParts'
import { hulls, maxQuantity } from './freighter'
import { importRoom } from './importFunds'
import { rations } from './materialId'
import type { OrderBook } from './orderBook'
import { relativeGrade, type Port } from './portQuotes'
import { products } from './products'
import type { sourceRisk } from './sourceRisk'
import { separation } from './strategy'
import type { World } from './types'

// Populate the sparse indices only during opening. Later bookings must
// see the live balances immediately, before another hull can be awarded.
export class OpeningManifest {
  private credits = new Map<string, number>()
  private holds = new Map<string, number>()
  private cargo = new Map<string, Map<number, number>>()
  private events: number[] = []
  private slots = 0

  private slot<K>(table: Map<K, number>, key: K) {
    let n = table.get(key)
    if (n === undefined) table.set(key, (n = this.slots++))
    return n
  }
  lock(owner: string, cost: number) {
    this.events.push(this.slot(this.credits, owner), cost, -1, 0)
  }
  reserve(id: string, item: number, quantity: number) {
    const p = products[item]
    this.events.push(this.slot(this.holds, id), quantity, p.mass, p.volume)
  }
  expect(id: string, item: number, quantity: number) {
    let items = this.cargo.get(id)
    if (!items) this.cargo.set(id, (items = new Map()))
    this.events.push(this.slot(items, item), quantity, -1, 0)
  }
  close(
    locked: Map<string, number>,
    reserved: Map<string, number>,
    incoming: Map<string, Float64Array>,
  ) {
    if (!this.slots) return
    const out = engine!.world!.ledger(
      126,
      3 + this.slots + this.events.length,
      (data) => {
        data.set([this.slots, hulls[0].maxMass, hulls[0].maxVolume])
        data.set(this.events, 3 + this.slots)
      },
    )
    for (const [id, k] of this.credits) locked.set(id, out[3 + k])
    for (const [id, k] of this.holds) reserved.set(id, out[3 + k])
    for (const [id, items] of this.cargo) {
      const row = new Float64Array(products.length)
      for (const [item, k] of items) row[item] = out[3 + k]
      incoming.set(id, row)
    }
  }
}

export function reviewDocks(
  day: number,
  ports: Port[],
  orders: OrderBook,
  incoming: Map<string, Float64Array>,
) {
  const docks = ports.filter(
    (b) => b.kind === 'colony' && (b.plant.dockWait || b.facilities[5]),
  )
  if (!docks.length) return
  const rows = [day]
  for (const b of docks) {
    const p = b.plant,
      row = orders.at(b),
      pending = incoming.get(b.id)
    for (let i = 34; i <= 36; i++)
      rows.push(
        p.target[i],
        dockTarget(b, i),
        dockHeld(b, i),
        p.stock[i],
        pending?.[i] ?? 0,
        row.wanted(i),
        p.dockWait?.[i] ?? -1,
      )
  }
  const out = engine!.world!.ledger(131, rows.length, (data) => data.set(rows))
  let k = 7
  for (const { plant: p } of docks) {
    for (let i = 34; i <= 36; i++, k += 7) {
      if (out[k] >= 0) (p.dockWait ??= {})[i] = out[k]
      else if (p.dockWait?.[i] !== undefined) delete p.dockWait[i]
    }
  }
}

type Group = { offset: number; cap: number; local: number }
function ids(labels: string[]) {
  return new Map([...new Set(labels)].sort().map((v, i) => [v, i]))
}
// One snapshot after ground clearing. All orders, including delayed dock
// requests, see the same capacity until the first real booking.
export class SpaceBids {
  private w: World
  private sources: Map<string, number>
  private owners: Map<string, number>
  private bodies: Map<string, number>
  private risk: ReturnType<typeof sourceRisk>
  private rows: number[] = []
  private candidates: Candidate[] = []
  private groups: Group[] = []

  constructor(w: World, ports: Port[], risk: ReturnType<typeof sourceRisk>) {
    this.w = w
    this.sources = ids(ports.map((p) => p.id))
    this.owners = ids(ports.map((p) => p.ownerId))
    this.bodies = ids(ports.map((p) => p.bodyId))
    this.risk = risk
  }
  start(local: number, cap: number) {
    const group = { offset: this.rows.length, cap, local }
    this.groups.push(group)
    this.rows.push(0)
    return group
  }
  add(
    group: Group,
    from: Port,
    to: Port,
    item: number,
    ask: number,
    gross: number,
    need: number,
    free: number,
    resale: Candidate['offer']['resale'],
  ) {
    const p = from.plant,
      q = to.plant
    this.rows[group.offset]++
    this.rows.push(
      this.candidates.length,
      this.sources.get(from.id)!,
      this.owners.get(from.ownerId)!,
      this.bodies.get(from.bodyId)!,
      ask,
      gross,
      relativeGrade(from, to, item),
      group.local,
      group.cap,
      need,
      free,
      maxQuantity(this.w.factions[from.ownerId], item),
      q.forecast?.[item] ?? 0,
      q.available?.[item] ?? 0,
      p.available?.[item] ?? 0,
      p.plan?.[item] ?? 0,
      from.parked?.length ? 1 : 0.5,
      separation(from.bodyId, to.bodyId),
      products[item].mass,
      this.risk(to, from.ownerId, item),
      0,
      0,
      0,
      0,
    )
    this.candidates.push({
      offer: { from, to, item, resale, quantity: 0, score: 0 },
      ask,
      gross,
      estimate: 0,
    })
  }
  finish(publish: (bids: Candidate[], delayed: boolean) => void) {
    if (!this.groups.length) return
    const out = engine!.world!.ledger(127, this.rows.length, (data) =>
      data.set(this.rows),
    )
    for (const group of this.groups) {
      const count = out[group.offset]
      if (!count) continue
      const rows: Candidate[] = []
      for (let j = 0; j < count; j++) {
        const k = group.offset + 1 + 24 * j,
          c = this.candidates[out[k]]
        c.offer.quantity = out[k + 20]
        c.offer.score = out[k + 21]
        c.estimate = out[k + 22]
        c.offer.dockBid = out[k + 23] > group.local ? out[k + 23] : undefined
        rows.push(c)
      }
      publish(rows, group.cap > group.local)
    }
  }
}

const statuses = [
  'ready',
  'inbound',
  'cancelled',
  'waiting',
  'ordered',
] as const
export function pilotKits(
  w: World,
  buyers: { to: Port }[],
  incoming: Map<string, Float64Array>,
  kits?: Map<Port, Map<number, Leg>>,
) {
  const rows = [w.day]
  const ports: Port[] = []
  for (const { to } of buyers) {
    const pilot = to.plant.pilotOrder
    if (!pilot) continue
    const offers = kits?.get(to),
      manifest = incoming.get(to.id)
    ports.push(to)
    rows.push(
      pilot.inputs.length,
      pilot.margin,
      pilot.since ?? w.day,
      importRoom(w, to),
      0,
    )
    for (const [i, units] of pilot.inputs) {
      const q = offers?.get(i)
      rows.push(
        units,
        to.plant.stock[i],
        manifest?.[i] ?? 0,
        q?.quantity ?? -1,
        q?.landed ?? 0,
        to.plant.price[i],
        0,
      )
    }
  }
  if (!ports.length) return
  const out = engine!.world!.ledger(128, rows.length, (data) => data.set(rows))
  let k = 1
  for (const to of ports) {
    const p = to.plant.pilotOrder!
    p.status = statuses[out[k + 4]]
    if (p.status === 'ready' || p.status === 'cancelled') p.since = undefined
    else if (p.status !== 'inbound') p.since = out[k + 2]
    if (p.status === 'ordered') {
      const tag = { product: p.product, since: p.since! }
      for (let j = 0; j < p.inputs.length; j++) {
        if (!out[k + 5 + j * 7 + 6]) continue
        const bids = kits!.get(to)!.get(p.inputs[j][0])!.bids
        for (const { offer } of bids) offer.pilot = tag
      }
    }
    k += 5 + p.inputs.length * 7
  }
}

export function spaceQueue(options: Candidate[][], delayed?: Set<Candidate[]>) {
  const ahead = new Map<Candidate[], number>()
  if (!options.length) return ahead
  const ports = new Map<Port, number>()
  function index(port: Port) {
    if (!ports.has(port)) ports.set(port, ports.size)
    return ports.get(port)!
  }
  const rows: number[] = [],
    suppliers: number[] = []
  for (let j = 0; j < options.length; j++) {
    const bids = options[j],
      { from, to, item, score, pilot } = bids[0].offer
    const essential =
      item === 5 || item === 27 || item === 28 || item === rations
    rows.push(
      j,
      score,
      +!!pilot,
      +essential,
      index(from),
      index(to),
      +!!delayed?.has(bids),
      suppliers.length,
      essential ? bids.length : 0,
      0,
      0,
      0,
    )
    if (essential) for (const b of bids) suppliers.push(index(b.offer.from))
  }
  const start = 2 + 4 * ports.size
  const out = engine!.world!.ledger(
    129,
    start + rows.length + suppliers.length,
    (data) => {
      data.set([ports.size, options.length])
      data.set(rows, start)
      data.set(suppliers, start + rows.length)
    },
  )
  const original = options.slice()
  for (let j = 0; j < options.length; j++) {
    const k = start + 12 * j
    const bids = (options[j] = original[out[k]])
    if (out[k + 11] >= 0) ahead.set(bids, out[k + 11])
  }
  return ahead
}

// A different booking can still open a departure. Retain the live loading
// check in the caller while precomputing the wait and the stable cargo order.
export function departures(w: World, quays: Map<string, Waiting[]>) {
  const rows = [w.day]
  for (const [key, cargoes] of quays) {
    rows.push(cargoes.length, w.quays?.[key] ?? w.day, cargoes[0].days, 0)
    for (let i = 0; i < cargoes.length; i++) rows.push(i, cargoes[i].filled)
  }
  const result = new Map<string, { ready: boolean; sorted: Waiting[] }>()
  if (!quays.size) return result
  const out = engine!.world!.ledger(130, rows.length, (d) => d.set(rows))
  let k = 1
  for (const [key, cargoes] of quays) {
    const sorted: Waiting[] = []
    for (let i = 0; i < cargoes.length; i++)
      sorted.push(cargoes[out[k + 4 + i * 2]])
    result.set(key, { ready: !!out[k + 3], sorted })
    k += 4 + 2 * cargoes.length
  }
  return result
}
