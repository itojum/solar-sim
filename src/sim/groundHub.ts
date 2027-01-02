import type { Depot, Region, Request, Supply } from './ground'

// A clearing desk has no wallet or inventory. Only references survive
// between items, and the desks are rebuilt at every monthly closing.
type Desk = {
  ports: Depot[]
  bids: Request[]
  asks: Supply[]
  demand: number
  supply: number
}

export function bodyHub(book: Region[]) {
  const desks = new Map<string, Desk>()
  for (const region of book) for (const port of region.sites) {
    const owner = port.b.ownerId
    let desk = desks.get(owner)
    if (!desk) {
      desk = { ports: [], bids: [], asks: [], demand: 0, supply: 0 }
      desks.set(owner, desk)
    }
    desk.ports.push(port)
  }
  const nations = [...desks.values()]
  if (!nations.some(d => d.ports.length > 2)) return

  return (mass: number, month: number, relief: (port: Depot) => boolean) => {
    let demand = 0, supply = 0
    for (const desk of nations) {
      desk.demand = desk.supply = desk.bids.length = desk.asks.length = 0
      for (const port of desk.ports) {
        port.deferBid = port.deferAsk = false
        const { order, offer } = port
        if (order && order.columns.left[order.id] > 0) {
          const emergency = port.manualRoom > 0 && relief(port)
          const room = port.received + (emergency ? port.manualRoom : 0)
          if (room > 0) {
            desk.demand += Math.min(order.columns.left[order.id], mass ? room / mass : Infinity)
            // Relief and resale have special funding or routing constraints.
            if (!emergency && !order.resale) desk.bids.push(order)
          }
        }
        if (offer && offer.columns.left[offer.id] > 0 && port.sent > 0) {
          desk.supply += Math.min(offer.columns.left[offer.id], mass ? port.sent / mass : Infinity)
          desk.asks.push(offer)
        }
      }
      demand += desk.demand
      supply += desk.supply
    }
    if (!demand || !supply) return false

    // Give each nation a proportional share of the short side for
    // screening only. A port can still win the full lot at settlement.
    let grouped = false
    for (const { bids, asks, demand: buy, supply: sell } of nations) {
      if (bids.length > 2) {
        bids.sort((a, b) => b.bid - a.bid)
        grouped = screen(bids, buy * Math.min(1, supply / demand), mass, month, true) || grouped
      }
      if (asks.length > 2) {
        asks.sort((a, b) => a.ask - b.ask)
        grouped = screen(asks, sell * Math.min(1, demand / supply), mass, month, false) || grouped
      }
    }
    return grouped
  }
}

// Send up to two price leaders and one rotating alternative. Never
// overwrite left: the unselected demand still feeds the shortage report.
function screen(lots: (Request | Supply)[], target: number, mass: number, month: number, buying: boolean) {
  const first = lots[0]
  const room = buying ? first.depot.received : first.depot.sent
  const volume = Math.min(first.columns.left[first.id], mass ? room / mass : Infinity)
  const leaders = volume >= target ? 1 : 2
  const alternate = leaders + month % (lots.length - leaders)
  for (let j = leaders; j < lots.length; j++) {
    if (j === alternate) continue
    if (buying) lots[j].depot.deferBid = true
    else lots[j].depot.deferAsk = true
  }
  return lots.length > leaders + 1
}
