import {
  askPrice,
  bidPrice,
  shortage,
  stock,
  surplus,
  type Port,
} from './portQuotes'
import { products } from './products'
import type { World } from './types'

// A restored world gets a different table. Neither the table nor its rows
// keep discarded ports alive.
const books = new WeakMap<World['bases'], OrderBook>()

// A single clearing and its export survey see the same production, use,
// replacement costs and targets. Store one row per real port. Regional
// projections and speculative resale bids have different terms.
export class OrderBook {
  private readonly rows = new WeakMap<Port, PortOrders>()
  private generation = 0

  // Reuse only storage. Reset on each invocation, including same-day tests
  // and opening calibrations that can change prices without advancing time.
  static begin(w: World) {
    let book = books.get(w.bases)
    if (!book) books.set(w.bases, (book = new OrderBook()))
    book.generation++
    return book
  }

  at(port: Port) {
    let row = this.rows.get(port)
    if (!row) this.rows.set(port, (row = new PortOrders(port)))
    row.begin(this.generation)
    return row
  }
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
  private readonly quotes = new Float64Array(products.length * columns)
  private readonly valid = new Uint8Array(products.length)
  private generation = -1

  constructor(port: Port) {
    this.port = port
  }

  begin(generation: number) {
    if (this.generation === generation) return
    this.generation = generation
    this.valid.fill(0)
  }

  // A local sale, a new launch or yard work can change inventory even for
  // other items (fuel, parts). Export surveys also replace old inquiries.
  private current(i: number) {
    const n = stock(this.port, i)
    const cargo = this.port.plant.inquiries?.[i] ?? 0
    const pos = i * columns
    const row = this.quotes
    if (row[pos + held] !== n || row[pos + inquiry] !== cargo) {
      this.valid[i] = 0
      row[pos + held] = n
      row[pos + inquiry] = cargo
    }
    return pos
  }

  // Keep the order before pending cargo. A new booking changes only the
  // caller's incoming quantity. Each survey retains its own manifest.
  wanted(i: number, pending = 0) {
    const pos = this.current(i) + demand
    if (!(this.valid[i] & 1)) {
      this.quotes[pos] = shortage(this.port, i)
      this.valid[i] |= 1
    }
    return this.quotes[pos] - pending
  }

  spare(i: number) {
    const pos = this.current(i) + supply
    if (!(this.valid[i] & 2)) {
      this.quotes[pos] = surplus(this.port, i)
      this.valid[i] |= 2
    }
    return this.quotes[pos]
  }

  bid(i: number) {
    const pos = this.current(i) + bid
    if (!(this.valid[i] & 4)) {
      this.quotes[pos] = bidPrice(this.port, i)
      this.valid[i] |= 4
    }
    return this.quotes[pos]
  }

  ask(i: number) {
    // Only basic resources use inventory pressure. Other asks are just
    // the higher of the live posted price and unit cost.
    if (i >= 5) return askPrice(this.port, i)
    const pos = this.current(i)
    const unit = this.port.plant.unitCost?.[i] ?? this.port.plant.price[i]
    // Even equal quantities can have a different cost after a delivery.
    if (!(this.valid[i] & 8) || this.quotes[pos + cost] !== unit) {
      this.quotes[pos + cost] = unit
      this.quotes[pos + ask] = askPrice(this.port, i)
      this.valid[i] |= 8
    }
    return this.quotes[pos + ask]
  }
}
