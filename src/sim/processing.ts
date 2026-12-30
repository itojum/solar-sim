import { engine } from '../wasm/engine'
import { RankWindow, marketLimit } from './shortlist'
import { quoteProductionCost } from './costing'
import { factoryFor, firstFactory, factoryLayout, hasLand } from './factories'
import { installed } from './industry'
import type { Port } from './portQuotes'
import type { PortOrders } from './orderBook'
import {
  normal,
  products,
  processRecipe,
  siteRestriction,
  type ProductionLine,
} from './products'
import { tariff } from './tariff'
import type { World } from './types'

// Primary materials, chemicals and industrial components, before final goods.
// Water and energy alone do not make a town a source of mineral inputs.
export const lastComponent = 26

export function fullOverhead(scale: number, i: number, lines = 1) {
  return scale * normal[i] * products[i].price * 0.012 * lines
}

function localFeed(b: Port, recipe: ProductionLine['recipe']) {
  let volume = 0
  for (let k = 0; k < recipe.length; k++) {
    const j = recipe[k][0], units = recipe[k][1]
    if ((j === 1 || j >= 5) && units > 0)
      volume = Math.max(volume, b.plant.made[j] / units)
  }
  return volume
}

type Offer = {
  from: Port
  built: boolean
  capacity: number
  cost: number
  orders: number
  value: number
}

function quotePlants(
  w: World,
  sources: Port[],
  land: boolean[],
  lines: Uint8Array[],
  name: string,
  i: number,
  offers: Offer[],
  line: ProductionLine,
) {
  let count = 0
  for (let k = 0; k < sources.length; k++) {
    const from = sources[k]
    const p = from.plant,
      f = w.factions[from.ownerId]
    const built = !!(lines[k] ??= factoryLayout(from).installed)[i]
    // A machinery workshop can use imported components. Its measured
    // ceiling already accounts for ingredients and reserved inventory.
    const recipe = processRecipe(from, i)
    const feed = Math.max(
      localFeed(from, recipe),
      built && (i === 25 || i === 26) ? (p.available?.[i] ?? 0) : 0,
    )
    if (!(feed > 0)) continue
    const gear = from.equipment?.[name]
    if (siteRestriction(from, f, i, gear?.levels)) continue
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
    line.shop = from.businesses?.[name]
    line.gear = gear
    line.recipe = recipe
    let offer = offers[count++]
    if (offer) {
      offer.from = from
      offer.built = built
      offer.capacity = capacity
      offer.orders = offer.value = 0
    } else {
      offer = { from, built, capacity, cost: NaN, orders: 0, value: 0 }
      offers.push(offer)
    }
    quoteProductionCost(from, f, i, line, offer)
  }
  offers.length = count
}

function canExport(sources: Port[], body: string, i: number) {
  for (const from of sources) {
    if (from.bodyId === body) continue
    if (localFeed(from, processRecipe(from, i)) > 0) return true
    if ((i === 25 || i === 26) && (from.plant.available?.[i] ?? 0) > 0)
      return true
  }
  return false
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
  // A survey finishes one product before starting the next. The Wasm
  // ledger retains numbers and ports only, never references to these rows.
  const line: ProductionLine = { shop: undefined, gear: undefined, recipe: [] }
  const buyers: { port: Port; gap: number; bid: number }[] = []
  const offers: Offer[] = []
  const eligible: Offer[] = []
  const prices: number[] = []
  const range = new RankWindow()
  const ledger = engine?.world ? [caution] : undefined
  const plans: { from: Port; item: number; offset: number; built: boolean }[] =
    []
  // The survey cannot grant land or change the construction queue.
  // All surveyed components are factory goods, never mines.
  const land: boolean[] = []
  const lines: Uint8Array[] = []
  for (let i = firstFactory; i <= lastComponent; i++) {
    const name = factoryFor(i)!
    let count = 0,
      single = true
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
      if (gap > 0) {
        if (count && port.bodyId !== buyers[0].port.bodyId) single = false
        const buyer = buyers[count++]
        if (buyer) {
          buyer.port = port
          buyer.gap = gap
          buyer.bid = bid
        } else buyers.push({ port, gap, bid })
      }
    }
    if (!count) continue
    buyers.length = count
    // A single-body market needs at least one producer elsewhere. Keep
    // local offers in the price ranking whenever an export is possible.
    if (single && !canExport(sources, buyers[0].port.bodyId, i)) continue
    quotePlants(w, sources, land, lines, name, i, offers, line)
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
        const { from, built } = offer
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
        range.select(offers.length, w.day, port.id)
        for (let pos = 0; pos < range.count; pos++) {
          const offer = offers[range.index(pos)]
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
    for (const { port, gap, bid } of buyers) {
      if (local && port.bodyId === origin) continue
      // The rotating shortlist keeps ascending cost order only in large
      // markets. Do not skip cheaper followers in an unsorted small one.
      if (ranked && bid <= caution * offers[0].cost) continue
      let room = 0
      eligible.length = 0
      range.select(offers.length, w.day, port.id)
      for (let pos = 0; pos < range.count; pos++) {
        const offer = offers[range.index(pos)]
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
    for (const { from, built, orders, value, cost } of offers) {
      if (!(orders > 0)) continue
      const p = from.plant
      if (!built) {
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
