import { lotRows } from './groundRows'
import { engine } from '../wasm/engine'
import { workplaceSignal } from './companyTrust'
import { START_DAY } from './core'
import { cargoMonths } from './exports'
import type { Depot, Region } from './ground'
import { workshop } from './ownerStock'
import { stock } from './portQuotes'
import { products } from './products'
import { newArrivals } from './resale'
import type { World } from './types'

type Market = { book: Region[]; demand: Uint8Array; highest?: Float64Array }
const width = 18

// Snapshot the full catalogue once. A booking can draw on another
// commodity (fuel, parts), so refresh affected items before contracts.
export function groundLots(w: World, markets: Market[]) {
  const live = engine!.world!
  const now = Math.floor((w.day - START_DAY) / 30)
  const all: Depot[] = []
  const sites: Depot[] = []
  const starts: number[] = []
  const rows: number[] = [cargoMonths]
  for (const { book } of markets)
    for (const region of book) all.push(...region.sites)

  const nextLot = lotRows(all.length * 2)
  function write(d: Depot, i: number, first: boolean, available: boolean) {
    const { b } = d,
      p = b.plant
    const held = stock(b, i)
    const lot = w.resale?.[b.id]?.[i]
    const selling = available && held > 0
    rows.push(
      first ? i : -1,
      +(d.region.sites.length > 1),
      d.flow.ordered[i],
      d.allocated?.[i] ?? NaN,
      d.share,
      d.bids[i],
      selling ? workplaceSignal(w.companies, workshop(b, i)) : 0,
      d.processing?.[i] ?? 0,
      held,
      p.target[i],
      p.inquiries?.[i] ?? 0,
      p.inputs[i],
      +available,
      +!!d.resale?.has(i),
      lot?.quantity ?? 0,
      lot?.received === now ? lot.fresh : 0,
      selling ? newArrivals(w, b.id, i) : 0,
      selling ? d.row.spare(i) : 0,
    )
  }
  for (let i = 0; i < products.length; i++) {
    starts.push(sites.length)
    for (const { book, demand, highest } of markets) {
      for (const region of book) {
        const pooled = i >= 5 && region.sites.length > 1
        let first = true
        for (const d of region.sites) {
          // Match prepareLots before the hub totals the national supply.
          const available = !!demand[i] && d.available &&
            !(highest && i >= 5 && !(d.flow.ordered[i] > 0) && d.b.plant.price[i] >= highest[i])
          if (
            !available &&
            !(d.flow.ordered[i] > 0) &&
            !(pooled && d.b.plant.inputs[i] > 0)
          )
            continue
          sites.push(d)
          write(d, i, first, available)
          first = false
        }
      }
    }
  }
  starts.push(sites.length)
  // Keep the catalogue before live invoices. Rebind after memory growth.
  function prepare() {
    return live.ledger(254, rows.length, (data) => data.set(rows))
  }
  const initial = sites.length ? prepare() : undefined
  if (initial) live.holdLots(initial)
  let snapshot = initial?.subarray(1) ?? new Float64Array(0)
  const offset = snapshot.byteOffset
  const length = snapshot.length
  const journal = w.unposted?.length ?? 0
  function changed(i: number, start: number, end: number) {
    const arrivals = (w.unposted?.length ?? 0) !== journal
    for (let j = start; j < end; j++) {
      const { b } = sites[j],
        k = j * width
      if (
        (b.plant.inquiries?.[i] ?? 0) !== snapshot[k + 10] ||
        b.plant.target[i] !== snapshot[k + 9] ||
        b.plant.inputs[i] !== snapshot[k + 11]
      )
        return true
      if (!snapshot[k + 12]) continue
      const held = stock(b, i)
      if (held !== snapshot[k + 8]) return true
      if (!(held > 0)) continue
      const lot = w.resale?.[b.id]?.[i]
      if (
        (lot?.quantity ?? 0) !== snapshot[k + 14] ||
        (lot?.received === now ? lot.fresh : 0) !== snapshot[k + 15] ||
        (arrivals && newArrivals(w, b.id, i) !== snapshot[k + 16])
      )
        return true
    }
    return false
  }
  return function activate(i: number) {
    const start = starts[i],
      end = starts[i + 1]
    if (length && !snapshot.byteLength) snapshot = new Float64Array(live.utilities.memory.buffer, offset, length)
    let data = snapshot
    let k = start * width
    if (changed(i, start, end)) {
      rows.length = 1
      for (let j = start; j < end; j++) {
        const d = sites[j]
        write(
          d,
          i,
          j === start || d.region !== sites[j - 1].region,
          !!snapshot[j * width + 12],
        )
      }
      data = prepare().subarray(1)
      k = 0
    }
    for (const d of all) {
      d.order = d.offer = undefined
      d.region.need = d.region.value = 0
    }
    for (let j = start; j < end; j++, k += width) {
      const d = sites[j]
      d.region.need = data[k]
      d.region.value = data[k + 1]
      if (data[k + 2] > 0) {
        const order = (d.requestBuffer ??= {
          depot: d,
          ...nextLot(),
          quantity: 0,
          resale: undefined,
          bid: 0,
          nextLot: undefined,
          start: 0,
          end: 0,
          next: 0,
        })
        order.columns.budget[order.id] = data[k + 3]
        order.columns.left[order.id] = data[k + 2]
        order.quantity = order.start = order.end = order.next = 0
        order.resale = d.resale?.get(i)
        order.bid = d.bids[i]
        order.nextLot = undefined
        order.columns.fundsAt[order.id] = -1
        d.order = order
      }
      if (data[k + 4] > 0) {
        const offer = (d.supplyBuffer ??= {
          depot: d,
          ...nextLot(),
          quantity: 0,
          nextLot: undefined,
          checked: undefined,
          ask: 0,
          preference: 1,
          keep: 0,
          use: 0,
        })
        offer.columns.left[offer.id] = data[k + 4]
        offer.quantity = 0
        offer.nextLot = undefined
        offer.checked = data[k + 7] ? 'opening' : undefined
        offer.ask = d.row.ask(i)
        offer.preference = data[k + 6]
        offer.keep = data[k + 5]
        offer.use = d.processing![i]
        d.offer = offer
      }
    }
  }
}
