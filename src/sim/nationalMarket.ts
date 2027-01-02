import type { Depot, Region, Request, Supply } from './ground'

type Nation = {
  id: string
  bids: Request[]
  asks: Supply[]
  demand: number
  supply: number
}

type Route = { from: Nation; to: Nation; margin: number }

function volume(lot: Supply | Request, room: number, mass: number) {
  return Math.min(lot.columns.left[lot.id], mass > 0 ? room / mass : Infinity)
}

// One clearing house per surface. The state is scratch space for a single
// closing. It never owns goods, carries credit or becomes a treaty partner.
export function nationalMarket(book: Region[]) {
  const desks = new Map<string, Nation>()
  const ports: { port: Depot; desk: Nation }[] = []
  for (const region of book) for (const port of region.sites) {
    const id = port.b.ownerId
    let desk = desks.get(id)
    if (!desk) {
      desk = { id, bids: [], asks: [], demand: 0, supply: 0 }
      desks.set(id, desk)
    }
    ports.push({ port, desk })
  }
  if (desks.size < 2 || ports.length < 8) return
  const nations = [...desks.values()]
  const routes: Route[] = []
  return (
    mass: number,
    special: (order: Request) => boolean,
    duty: (seller: string, buyer: string) => number,
    open: () => void,
    deliver: (seller: Supply, order: Request, limit: number) => boolean,
  ) => {
    let buys = 0, sells = 0
    for (const n of nations) n.bids.length = n.asks.length = n.demand = n.supply = 0
    for (const { port, desk } of ports) {
      const { order, offer } = port
      if (order && order.columns.left[order.id] > 0) {
        if (order.resale || special(order)) return false
        if (port.received > 0) {
          desk.bids.push(order)
          desk.demand += volume(order, port.received, mass)
          buys++
        }
      }
      if (offer && offer.columns.left[offer.id] > 0 && port.sent > 0) {
        desk.asks.push(offer)
        desk.supply += volume(offer, port.sent, mass)
        sells++
      }
    }
    // Avoid the national auction when there is little to consolidate.
    if (buys * sells < 64) return false
    // A two-cursor sweep needs at most B + S - 1 inspections per
    // national pair. Require at least a third fewer than the full grid
    // before giving up the ordinary auction's wider choice of suppliers.
    let buyers = 0, sellers = 0
    for (const n of nations) {
      if (n.bids.length) buyers++
      if (n.asks.length) sellers++
    }
    const visits = buys * sellers + sells * buyers - buyers * sellers
    if (3 * visits > 2 * buys * sells) return false
    open()
    for (const n of nations) {
      n.bids.sort((a, b) => b.bid - a.bid)
      n.asks.sort((a, b) => a.ask - b.ask)
    }
    routes.length = 0
    for (const to of nations) if (to.demand > 0)
      for (const from of nations) if (from.supply > 0) {
        const margin = to.bids[0].bid / (1 + duty(from.id, to.id)) - from.asks[0].ask
        if (margin > 0) routes.push({ from, to, margin })
      }
    routes.sort((a, b) => b.margin - a.margin)
    for (const { from, to } of routes) {
      // The national award is conditional on actual port settlement.
      // An unfilled balance remains available to later counterparties.
      let award = Math.min(from.supply, to.demand)
      let buy = 0, sell = 0
      while (award > 0 && buy < to.bids.length && sell < from.asks.length) {
        const o = to.bids[buy], s = from.asks[sell]
        if (s.ask >= o.bid) break
        const need = volume(o, o.depot.received, mass)
        if (!(need > 0)) { buy++; continue }
        const available = volume(s, s.depot.sent, mass)
        if (!(available > 0)) { sell++; continue }
        if (s.depot === o.depot) { sell++; continue }
        const quoted = deliver(s, o, Math.min(award, available, need))
        // Direct space bookings reduce only demand. Stock clamps reduce
        // only supply. Neither one counts as a ground delivery.
        const used = need - volume(o, o.depot.received, mass)
        const released = available - volume(s, s.depot.sent, mass)
        to.demand -= used
        from.supply -= released
        award = Math.min(from.supply, to.demand)
        // Advance at least one cursor even on failed credit or a partial fill.
        if (released >= available) sell++
        else if (quoted) buy++
        else sell++
      }
    }
    return true
  }
}
