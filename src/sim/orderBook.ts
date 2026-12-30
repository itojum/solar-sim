import { engine } from '../wasm/engine'
import { acceptOrders, portHandling, type PortPlans } from './monthlyPorts'
import { resources } from './core'
import { cargoMonths } from './exports'
import {
  askPrice,
  bidPrice,
  sameBid,
  shortage,
  stock,
  surplus,
  type Port,
} from './portQuotes'
import { products } from './products'
import type { World } from './types'
import type { ImportCheck } from './credit'

// A restored world gets a different table. Neither the table nor its rows
// keep discarded ports alive.
const books = new WeakMap<World['bases'], OrderBook>()

// A single clearing and its export survey see the same production, use,
// replacement costs and targets. Store one row per real port. Regional
// projections and speculative resale bids have different terms.
export class OrderBook {
  private readonly rows = new WeakMap<Port, PortOrders>()
  private generation = 0
  private prepared = -1
  // Shared by this book's rows only. Do not retain the port list here.
  private readonly opening = { active: false }
  openingPlans?: PortPlans

  // Reuse only storage. Reset on each invocation, including same-day tests
  // and opening calibrations that can change prices without advancing time.
  static begin(w: World) {
    let book = books.get(w.bases)
    if (!book) books.set(w.bases, (book = new OrderBook()))
    book.generation++
    book.finishOpening()
    return book
  }

  // Scheduled departures have finished changing stocks. The resale,
  // export-candidate and ground-order surveys make no physical transfers.
  startOpening(ports: Port[], plans?: PortPlans) {
    for (const b of ports) {
      const row = this.at(b)
      row.resetPrices()
      const plan = plans?.get(b)?.data
      if (plan) {
        acceptOrders(b, row, plan)
        row.handling = portHandling(b, plan)
      }
    }
    this.opening.active = true
    this.openingPlans = plans
  }

  finishOpening() {
    this.opening.active = false
    this.openingPlans = undefined
  }

  // Standalone ground clearings do not pass through commerce.prepare.
  // Warm their rows once without redoing a completed survey.
  prepareGround(ports: Iterable<Port>) {
    if (this.prepared !== this.generation) this.prepare(Array.from(ports))
  }

  // Precompute the whole catalogue before the first booking. Keep mutable
  // holdings and the acquisition cost in the key for intra-day re-quotes.
  prepare(ports: Port[]) {
    const live = engine?.world
    if (!live) return
    this.prepared = this.generation
    if (!ports.length) return
    const data = live.ledger(
      21,
      14 * ports.length * products.length,
      (rows) => {
        let at = 0
        for (const port of ports)
          for (let i = 0; i < products.length; i++, at += 14)
            writeStore(rows, at, port, i)
      },
    )
    let k = 0
    for (const port of ports) {
      const row = this.at(port)
      for (let i = 0; i < products.length; i++, k += 14)
        row.accept(i, data, k, data, k + 2)
    }
  }

  // Requote only stores changed since the previous phase. Use the same
  // keys and the same Zig prices as the single-store fallback below.
  refresh(ports: Iterable<Port>, first = 0) {
    const live = engine?.world
    if (!live) return
    const stores: PortOrders[] = []
    const items: number[] = []
    for (const port of ports) {
      const row = this.at(port)
      for (let i = first; i < products.length; i++) {
        if (row.fresh(i)) continue
        stores.push(row)
        items.push(i)
      }
    }
    if (!items.length) return
    const data = live.ledger(21, 14 * items.length, (d) => {
      for (let j = 0; j < items.length; j++)
        writeStore(d, 14 * j, stores[j].port, items[j])
    })
    for (let j = 0; j < items.length; j++)
      stores[j].accept(items[j], data, 14 * j, data, 14 * j + 2)
  }

  at(port: Port) {
    let row = this.rows.get(port)
    if (!row) this.rows.set(port, (row = new PortOrders(port, this.opening)))
    row.begin(this.generation)
    return row
  }
}

export function writeStore(
  data: number[] | Float64Array,
  at: number,
  b: Port,
  i: number,
) {
  const p = b.plant,
    n = stock(b, i)
  data[at + 0] = i
  data[at + 1] = n
  data[at + 2] = i < 5 ? b.reserves[resources[i]] : 0
  data[at + 3] = p.target[i]
  data[at + 4] = p.made[i]
  data[at + 5] = p.used[i]
  data[at + 6] = p.spoiled?.[i] ?? 0
  data[at + 7] = p.unpaid?.[i] ?? 0
  data[at + 8] = p.productionCost?.[i] ?? -1
  data[at + 9] = cargoMonths * (p.inquiries?.[i] ?? 0)
  data[at + 10] = p.price[i]
  data[at + 11] = p.unitCost?.[i] ?? p.price[i]
  data[at + 12] = p.robotBid ?? Infinity
  data[at + 13] = +(
    !!p.lastBasicCost?.[i] ||
    (!!p.deliveries?.[i]?.share && n > 0)
  )
}

// One numerical block per port, without an object for each item. The quote
// is independent of the counterparty, tariff, credit and transport rules.
const held = 0,
  inquiry = 1,
  demand = 2,
  supply = 3,
  bid = 4,
  ask = 5,
  cost = 6,
  columns = 7
export class PortOrders {
  readonly port: Port
  handling?: ReturnType<typeof portHandling>
  // Index in the synchronous sales journal. It is never a saved port ID.
  posting = -1
  readonly funding: ImportCheck = { line: {} }
  // Points to the current journal's own receipt totals, not inbound cargo.
  arrivals?: Float64Array
  private readonly quotes = new Float64Array(products.length * columns)
  private readonly valid = new Uint8Array(products.length)
  private generation = -1

  private readonly opening: { active: boolean }

  constructor(port: Port, opening = { active: false }) {
    this.port = port
    this.opening = opening
  }

  resetPrices() {
    this.valid.fill(0)
    this.handling = undefined
  }

  begin(generation: number) {
    if (this.generation === generation) return
    this.generation = generation
    this.resetPrices()
    this.arrivals = undefined
    this.posting = -1
    // A new clearing can follow collections or a same-day book replacement.
    this.funding.line!.book = this.funding.line!.loan = undefined
    this.funding.borrower = this.funding.bank = this.funding.loan = undefined
  }

  accept(
    i: number,
    data: ArrayLike<number>,
    at: number,
    values: Float64Array,
    value: number,
  ) {
    const pos = i * columns
    const row = this.quotes
    row[pos + held] = data[at + 1]
    row[pos + inquiry] = this.port.plant.inquiries?.[i] ?? 0
    row[pos + cost] = data[at + 11]
    for (let field = 0; field < 4; field++)
      row[pos + demand + field] = values[value + field]
    this.valid[i] = 15
  }

  fresh(i: number) {
    const pos = i * columns
    const p = this.port.plant
    return (
      this.valid[i] === 15 &&
      this.quotes[pos + held] === stock(this.port, i) &&
      this.quotes[pos + inquiry] === (p.inquiries?.[i] ?? 0) &&
      this.quotes[pos + cost] === (p.unitCost?.[i] ?? p.price[i])
    )
  }

  private current(i: number) {
    const pos = i * columns
    if (!this.opening.active || !this.valid[i]) this.refreshStore(i, pos)
    return pos
  }

  // A local sale, a new launch or yard work can change inventory even for
  // other items (fuel, parts). Export surveys also replace old inquiries.
  private refreshStore(i: number, pos: number) {
    const n = stock(this.port, i)
    const cargo = this.port.plant.inquiries?.[i] ?? 0
    const row = this.quotes
    if (row[pos + held] !== n || row[pos + inquiry] !== cargo) {
      // Incoming cargo changes quantity, not the posted industrial price.
      // Keep only a bid proven insensitive to this inventory change.
      this.valid[i] = (this.valid[i] & 4) && sameBid(this.port, i, row[pos + held], n)
        ? 4 : 0
      row[pos + held] = n
      row[pos + inquiry] = cargo
    }
    if (
      engine?.world &&
      (this.valid[i] !== 15 ||
        row[pos + cost] !==
          (this.port.plant.unitCost?.[i] ?? this.port.plant.price[i]))
    ) {
      const data: number[] = []
      writeStore(data, 0, this.port, i)
      this.accept(i, data, 0, engine.world.run(21, data, 4), 0)
    }
  }

  // A seller may have been surveyed as a buyer, even if it did not bid.
  onHand(i: number) {
    return this.opening.active && this.valid[i]
      ? this.quotes[i * columns + held]
      : stock(this.port, i)
  }

  // Keep the order before pending cargo. A new booking changes only the
  // caller's incoming quantity. Each survey retains its own manifest.
  wanted(i: number, pending = 0) {
    return this.demandAt(i, this.current(i)) - pending
  }

  // Opening quantities and prices refer to exactly the same local stock.
  // An existing resale survey already has that stock and the physical gap.
  order(i: number, pending: number, bids: number[]) {
    const pos = this.current(i)
    const amount = this.demandAt(i, pos) - pending
    if (amount > 0) bids[i] = this.bidAt(i, pos)
    return amount
  }

  private demandAt(i: number, pos: number) {
    if (!(this.valid[i] & 1)) {
      this.quotes[pos + demand] = shortage(
        this.port, i, 0, this.quotes[pos + held], cargoMonths * this.quotes[pos + inquiry],
      )
      this.valid[i] |= 1
    }
    return this.quotes[pos + demand]
  }

  spare(i: number) {
    const pos = this.current(i)
    if (!(this.valid[i] & 2)) {
      this.quotes[pos + supply] = surplus(
        this.port, i, this.quotes[pos + held], cargoMonths * this.quotes[pos + inquiry],
      )
      this.valid[i] |= 2
    }
    return this.quotes[pos + supply]
  }

  bid(i: number) {
    return this.bidAt(i, this.current(i))
  }

  private bidAt(i: number, pos: number) {
    if (!(this.valid[i] & 4)) {
      this.quotes[pos + bid] = bidPrice(this.port, i, this.quotes[pos + held])
      this.valid[i] |= 4
    }
    return this.quotes[pos + bid]
  }

  ask(i: number) {
    // Industrial asking prices depend only on the posted price and the
    // acquisition cost. Neither requires reconstructing a stock snapshot.
    if (i >= 5 && !engine?.world) return askPrice(this.port, i)
    const pos = this.current(i)
    const unit = this.port.plant.unitCost?.[i] ?? this.port.plant.price[i]
    // Even equal quantities can have a different cost after a delivery.
    if (!(this.valid[i] & 8) || this.quotes[pos + cost] !== unit) {
      this.quotes[pos + cost] = unit
      this.quotes[pos + ask] = askPrice(this.port, i, this.quotes[pos + held])
      this.valid[i] |= 8
    }
    return this.quotes[pos + ask]
  }
}
