import type { Agreement } from './agreements'
import type { Depot, Quote, Request, Supply } from './ground'
import type { Review } from './monthlyAgreements'
import { portItem } from './monthlyPorts'
import { tariff } from './tariff'
import type { World } from './types'

type Contracts = NonNullable<ReturnType<Review['quotes']>>

// acceptOrders has matched all opening inputs. A flight for an earlier
// commodity can still consume this port's fuel or change acquisition costs.
// Resale stock and same-month arrivals have their own release restrictions.
export function openingLot(w: World, depot: Depot, i: number, held: number) {
  const data = depot.opening
  if (!data || i < 5 || depot.resale?.has(i) || depot.row.arrivals?.[i] ||
      w.resale?.[depot.b.id]?.[i]) return 0
  const k = portItem(i), p = depot.b.plant
  if (data[k] !== i || data[k + 1] !== held || data[k + 9] !== (p.inquiries?.[i] ?? 0) ||
      data[k + 10] !== p.price[i] || data[k + 11] !== (p.unitCost?.[i] ?? p.price[i])) return 0
  return k
}

// null requests a live quote. undefined is a valid rejection at these
// exact terms. Do not cache a rejection when grade, tariffs or bids move.
export function contractPrice(
  w: World, sheet: Contracts, at: number, item: number, terms: Agreement,
  supply: Supply, order: Request, reuse?: Quote,
): Quote | null | undefined {
  const { data } = sheet
  const seller = supply.depot, buyer = order.depot
  const source = seller.opening, target = buyer.opening
  if (item < 5 || !source || !target || buyer.closed || buyer.emergency ||
      data[at + 18] < 0 || data[at + 17] !== (terms.reprice ? -1 : terms.unitPrice)) return null
  const from = seller.b, to = buyer.b
  if (from === to || !(buyer.received > 0)) return
  const domestic = from.ownerId === to.ownerId
  const days = domestic ? Math.max(seller.domesticDays, buyer.domesticDays)
    : Math.max(seller.foreignDays, buyer.foreignDays)
  const k = portItem(item)
  const freight = domestic ? supply.domesticFreight : supply.foreignFreight
  if (!(days <= 30) || domestic !== (data[at + 16] > 0) ||
      source[k + 17] !== supply.ask || target[k + 16] !== order.bid ||
      source[k + 20] !== (from.plant.quality?.[item] ?? 1) ||
      target[k + 20] !== (to.plant.quality?.[item] ?? 1) ||
      freight === undefined || freight !== source[k + (domestic ? 32 : 33)]) return null
  // Treaty exceptions are selected only when the actual auction opens.
  const duty = domestic ? 0 : tariff(w, from.ownerId, to.ownerId, item)
  if (duty !== sheet.duties[data[at + 10]]) return null
  const price = data[at + 18], unit = data[at + 19]
  if (!(price > 0)) return
  if (!reuse) return { supply, order, days, freight, price, unit, assessed: 0, landed: 0, duty, net: 0 }
  reuse.supply = supply
  reuse.order = order
  reuse.days = days
  reuse.freight = freight
  reuse.price = price
  reuse.unit = unit
  reuse.assessed = reuse.landed = reuse.net = 0
  reuse.duty = duty
  return reuse
}
