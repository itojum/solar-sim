import { engine } from '../wasm/engine'
import { cargoMonths } from './exports'
import type { Depot, Region } from './ground'
import { approvedRoom } from './importFunds'
import { stock, storeGoal } from './portQuotes'
import { products } from './products'
import type { World } from './types'

const words = 4096

// Regional projections require stable site order. Capture the cash room only
// after consuming the order output: credit checks may reuse the Wasm buffer.
export function openGround(w: World, regions: Region[], singles: Set<Region>) {
  const live = engine!.world!
  const data = [cargoMonths]
  const sites: Depot[] = []
  const items: number[] = []
  const caps = new Map<Region, { ratio: number[]; bid: number[] }>()
  function flushOrders() {
    if (!sites.length) return
    const out = live.run(48, data, 5 * sites.length)
    for (let j = 0; j < sites.length; j++) {
      const d = sites[j],
        i = items[j],
        k = 5 * j
      d.flow.ordered[i] = out[k]
      d.bids[i] = out[k + 1]
      if (!out[k + 2]) continue
      d.region.shared[i] = true
      let cap = caps.get(d.region)
      if (!cap) caps.set(d.region, (cap = { ratio: [], bid: [] }))
      cap.ratio[i] = out[k + 3]
      cap.bid[i] = out[k + 4]
    }
    data.length = 1
    sites.length = items.length = 0
  }
  for (const region of regions) {
    const group = region.sites
    for (let i = 0; i < products.length; i++) {
      if (!group.some((d) => d.b.plant.target[i] > 0 || d.resale?.has(i)))
        continue
      for (let j = 0; j < group.length; j++) {
        const d = group[j],
          p = d.b.plant
        const trade = d.resale?.get(i)
        const active = p.target[i] > 0
        if (data.length + 17 > words) flushOrders()
        sites.push(d)
        items.push(i)
        data.push(
          +(j === 0),
          +(j === group.length - 1),
          i,
          +!!trade,
          p.price[i],
          p.productionCost?.[i] ?? -1,
          p.robotBid ?? Infinity,
          trade?.quantity ?? (active ? d.row.wanted(i) : 0),
          trade?.bid ?? (active ? d.row.bid(i) : 0),
          d.pending?.[i] ?? 0,
          p.made[i],
          p.stock[i],
          p.target[i],
          p.used[i],
          p.spoiled?.[i] ?? 0,
          p.unpaid?.[i] ?? 0,
          p.inquiries?.[i] ?? 0,
        )
      }
    }
  }
  flushOrders()
  data.length = 0
  function flushBudgets() {
    if (!sites.length) return
    const out = live.run(49, data, 3 * sites.length)
    for (let j = 0; j < sites.length; j++) {
      const d = sites[j],
        i = items[j],
        k = 3 * j
      d.flow.ordered[i] = out[k]
      d.bids[i] = out[k + 1]
      if (out[k + 2] >= 0) (d.allocated ??= [])[i] = out[k + 2]
    }
    data.length = sites.length = items.length = 0
  }
  for (const region of regions) {
    if (singles.has(region)) continue
    const cap = caps.get(region)
    for (const d of region.sites) {
      // Keep the whole shopping list together even at the end of a block.
      if (data.length + 6 * products.length > words) flushBudgets()
      const start = data.length
      for (let i = 0; i < products.length; i++) {
        const quantity = d.flow.ordered[i]
        if (!(quantity > 0)) continue
        sites.push(d)
        items.push(i)
        data.push(
          quantity,
          d.bids[i],
          cap?.ratio[i] ?? 1,
          cap?.bid[i] ?? Infinity,
          0,
          0,
        )
      }
      if (data.length > start) {
        data[data.length - 2] = 1
        data[data.length - 1] = d.eligible ? approvedRoom(w, d.b) : 0
      }
    }
  }
  flushBudgets()
}

// Keep the auction-time stock snapshot, not a reference to a mutable store.
// Later space bookings may consume the very same stock. Only the diagnostic
// flow fields are deferred; the next auction sees its own outstanding orders.
export class GroundGaps {
  private data: number[] = []
  private groups: Region[] = []
  private items: number[] = []
  private size = 0

  add(region: Region, i: number, incoming: Map<string, Float64Array>) {
    const pooled = i >= 5 && region.sites.length > 1
    if (
      pooled
        ? !(region.need > 0)
        : !region.sites.some((d) => d.b.plant.inputs[i] > 0)
    )
      return
    const need = pooled ? region.need : 0
    const count = region.sites.length
    if (this.data.length + 6 + 6 * count > words) this.flush()
    const block = Math.floor((words - 6) / 6)
    // Normal groups use one record across all three passes. If a region
    // alone exceeds the buffer, stream it once per pass, carrying the sums.
    let missing = need,
      uncovered = 0,
      spare = 0
    for (const phase of count > block ? [1, 2, 3] : [0]) {
      for (let start = 0; start < count; start += block) {
        const n = Math.min(block, count - start)
        this.data.push(phase, need, missing, uncovered, spare, n)
        for (let j = start; j < start + n; j++) {
          const { b, flow } = region.sites[j]
          this.data.push(
            b.plant.inputs[i],
            storeGoal(b, i),
            stock(b, i),
            incoming.get(b.id)?.[i] ?? 0,
            flow.ordered[i],
            flow.unmet[i],
          )
        }
        this.size += 3 + 3 * n
        if (phase === 0) {
          this.groups.push(region)
          this.items.push(i)
        } else {
          const out = engine!.world!.run(50, this.data, this.size)
          missing = out[0]
          uncovered = out[1]
          spare = out[2]
          if (phase === 3) this.write(out, 3, region, i, start, n)
          this.size = this.data.length = 0
        }
      }
    }
  }

  private write(
    out: Float64Array,
    k: number,
    region: Region,
    i: number,
    start: number,
    n: number,
  ) {
    for (let j = start; j < start + n; j++) {
      const flow = region.sites[j].flow
      flow.curtailed[i] = out[k++]
      flow.ordered[i] = out[k++]
      flow.unmet[i] = out[k++]
    }
    return k
  }

  flush() {
    if (!this.size) return
    const out = engine!.world!.run(50, this.data, this.size)
    let k = 0
    for (let j = 0; j < this.groups.length; j++) {
      const region = this.groups[j]
      k = this.write(out, k + 3, region, this.items[j], 0, region.sites.length)
    }
    this.size = this.data.length = this.groups.length = this.items.length = 0
  }
}
