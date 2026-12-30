import { engine } from '../wasm/engine'
import { shortlist, marketLimit } from './shortlist'
import { costBreakdown } from './costing'
import { factoryFor, firstFactory, hasLand } from './factories'
import { installed } from './industry'
import type { Port } from './portQuotes'
import type { PortOrders } from './orderBook'
import { normal, products, processRecipe, siteRestriction } from './products'
import { tariff } from './tariff'
import type { World } from './types'

// Primary materials, chemicals and industrial components, before final goods.
// Water and energy alone do not make a town a source of mineral inputs.
export const lastComponent = 26

export function fullOverhead(scale: number, i: number, lines = 1) {
  return scale * normal[i] * products[i].price * 0.012 * lines
}

function localFeed(b: Port, i: number) {
  let volume = 0
  for (const [j, units] of processRecipe(b, i))
    if ((j === 1 || j >= 5) && units > 0)
      volume = Math.max(volume, b.plant.made[j] / units)
  return volume
}

type Offer = {
  from: Port
  capacity: number
  cost: number
  orders: number
  value: number
}

function quotePlants(
  w: World,
  sources: Port[],
  land: boolean[],
  name: string,
  i: number,
) {
  const offers: Offer[] = []
  for (let k = 0; k < sources.length; k++) {
    const from = sources[k]
    const p = from.plant,
      f = w.factions[from.ownerId]
    const built = from.factories?.includes(name)
    // A machinery workshop can use imported components. Its measured
    // ceiling already accounts for ingredients and reserved inventory.
    const feed = Math.max(
      localFeed(from, i),
      built && (i === 25 || i === 26) ? (p.available?.[i] ?? 0) : 0,
    )
    if (!(feed > 0) || siteRestriction(from, f, i)) continue
    if (
      !built &&
      !from.factoryProjects?.some((job) => job.name === name) &&
      !(land[k] ??= hasLand(from, f, name, from.factoryProjects))
    )
      continue
    const capacity =
      Math.min(
        feed,
        Math.max(installed(from) * normal[i], p.available?.[i] ?? 0),
      ) - (from.supplyOrders?.[i] ?? 0)
    if (!(capacity > 0)) continue
    // A missing factory has no current production quote. Price its actual
    // recipe without posting a fictitious valuation to the plant ledger.
    const cost = costBreakdown(from, f, i).total
    offers.push({ from, capacity, cost, orders: 0, value: 0 })
  }
  return offers
}

// Allocate a buyer's shortage only once across rival production sites.
// No sales are booked and no stock changes hands until an actual delivery.
export function surveyProcessing(
  w: World,
  rows: PortOrders[],
  sources: Port[],
  incoming: Map<string, number[]>,
  freight: (from: string, to: string, i: number) => number,
  caution: number,
) {
  const selected: Offer[] = []
  const ledger = engine?.world ? [caution] : undefined
  const plans: { from: Port; item: number; offset: number; built: boolean }[] =
    []
  // The survey cannot grant land or change the construction queue.
  // All surveyed components are factory goods, never mines.
  const land: boolean[] = []
  for (let i = firstFactory; i <= lastComponent; i++) {
    const name = factoryFor(i)!
    const buyers = []
    for (const row of rows) {
      const port = row.port
      const gap =
        port.plant.target[i] > 0
          ? row.wanted(i, incoming.get(port.id)?.[i] ?? 0)
          : 0
      // A bid does not depend on the inquiry, unlike the shortage.
      const bid = gap > 0 ? row.bid(i) : 0
      // The previous export buffer is part of target and must still be
      // subtracted by shortage() before replacing the old inquiry.
      if (port.plant.inquiries?.[i]) port.plant.inquiries[i] = 0
      if (port.plant.netback?.[i]) port.plant.netback[i] = 0
      if (gap > 0) buyers.push({ port, gap, bid })
    }
    if (!buyers.length) continue
    // A single-body market needs at least one producer elsewhere. Keep
    // local offers in the price ranking whenever an export is possible.
    const body = buyers[0].port.bodyId
    if (
      buyers.every(({ port }) => port.bodyId === body) &&
      !sources.some(
        (from) =>
          from.bodyId !== body &&
          (localFeed(from, i) > 0 ||
            ((i === 25 || i === 26) && (from.plant.available?.[i] ?? 0) > 0)),
      )
    )
      continue
    const offers = quotePlants(w, sources, land, name, i)
    if (!offers.length) continue
    const origin = offers[0].from.bodyId
    const local = offers.every(({ from }) => from.bodyId === origin)
    const ranked = offers.length > marketLimit
    if (ranked) offers.sort((a, b) => a.cost - b.cost)
    if (ledger) {
      const start = ledger.length
      ledger.push(offers.length, 0)
      const indexes = new Map<Offer, number>()
      for (const offer of offers) {
        const { from } = offer
        const built = !!from.factories?.includes(name)
        const scale = installed(from)
        indexes.set(offer, indexes.size)
        plans.push({ from, item: i, offset: ledger.length, built })
        ledger.push(
          offer.capacity,
          offer.cost,
          +built,
          scale * normal[i],
          fullOverhead(scale, i),
          0,
          0,
        )
      }
      for (const { port, gap, bid } of buyers) {
        if (local && port.bodyId === origin) continue
        if (ranked && bid <= caution * offers[0].cost) continue
        ledger[start + 1]++
        const n = ledger.length + 2
        ledger.push(gap, bid, 0)
        for (const offer of shortlist(offers, w.day, port.id, selected)) {
          const { from } = offer
          if (ranked && bid <= caution * offer.cost) break
          if (from.bodyId === port.bodyId) continue
          ledger[n]++
          ledger.push(
            indexes.get(offer)!,
            freight(from.bodyId, port.bodyId, i),
            tariff(w, from.ownerId, port.ownerId, i),
            0,
          )
        }
      }
      continue
    }
    const eligible: Offer[] = []
    const prices: number[] = []
    for (const { port, gap, bid } of buyers) {
      if (local && port.bodyId === origin) continue
      // The rotating shortlist keeps ascending cost order only in large
      // markets. Do not skip cheaper followers in an unsorted small one.
      if (ranked && bid <= caution * offers[0].cost) continue
      let room = 0
      eligible.length = 0
      for (const offer of shortlist(offers, w.day, port.id, selected)) {
        const { from, capacity, orders, cost } = offer
        if (bid <= caution * cost) {
          if (ranked) break
          continue
        }
        if (from.bodyId === port.bodyId || orders >= capacity) continue
        // Duties never raise the seller's net proceeds.
        const shipping = freight(from.bodyId, port.bodyId, i)
        if (bid / caution - shipping <= cost) continue
        const net =
          bid / ((1 + tariff(w, from.ownerId, port.ownerId, i)) * caution) -
          shipping
        if (net <= cost) continue
        const free = capacity - orders
        prices[eligible.length] = net
        eligible.push(offer)
        room += free
      }
      const fraction = Math.min(1, gap / room)
      for (let k = 0; k < eligible.length; k++) {
        const offer = eligible[k],
          net = prices[k]
        const quantity = (offer.capacity - offer.orders) * fraction
        offer.orders += quantity
        offer.value += quantity * net
      }
    }
    for (const { from, orders, value, cost } of offers) {
      if (!(orders > 0)) continue
      const p = from.plant
      if (!from.factories?.includes(name)) {
        // A candidate cannot promise inventory. Test the export margin alone
        // against the fixed costs of a normal line before seeking ingredients.
        const output = installed(from) * normal[i]
        const price = value / orders
        const margin =
          Math.min(orders, output) * (price - cost) -
          fullOverhead(installed(from), i)
        if (margin > 0)
          (p.prospects ??= {})[i] = { volume: Math.min(output, orders), price }
        continue
      }
      ;(p.inquiries ??= Array(40).fill(0))[i] = orders
      ;(p.netback ??= Array(40).fill(0))[i] = value / orders
    }
  }
  if (ledger && plans.length) {
    const result = engine!.world!.ledger(80, ledger.length, (data) =>
      data.set(ledger),
    )
    for (const { from, item, offset, built } of plans) {
      const volume = result[offset + 5],
        price = result[offset + 6],
        p = from.plant
      if (!(volume > 0)) continue
      if (!built) (p.prospects ??= {})[item] = { volume, price }
      else {
        ;(p.inquiries ??= Array(40).fill(0))[item] = volume
        ;(p.netback ??= Array(40).fill(0))[item] = price
      }
    }
  }
}
