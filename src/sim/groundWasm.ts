import { engine } from '../wasm/engine'
import { cargoMonths } from './exports'
import type { Depot, Region } from './ground'
import { groundTerms } from './credit'
import { available } from './importFunds'
import { stock, storeGoal } from './portQuotes'
import { products } from './products'
import type { World } from './types'

// Keep the catalogue order for each site while pooling the same product
// across a region. Orders and credit share one snapshot of opening funds.
export function openGround(w: World, regions: Region[], singles: Set<Region>) {
  const live = engine!.world!
  const data = [cargoMonths]
  const sites: Depot[] = []
  const items: number[] = []
  const indices: number[] = []
  const ports: Depot[] = []
  for (const region of regions) {
    const group = region.sites
    const base = ports.length
    ports.push(...group)
    for (let i = 0; i < products.length; i++) {
      if (!group.some((d) => d.b.plant.target[i] > 0 || d.resale?.has(i)))
        continue
      for (let j = 0; j < group.length; j++) {
        const d = group[j],
          p = d.b.plant
        const trade = d.resale?.get(i)
        const active = p.target[i] > 0
        indices.push(base + j)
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
  if (!items.length) return
  const start = 1 + 20 * ports.length
  const output = start + data.length + indices.length
  const rows = live.ledger(48, output + 5 * items.length, (a) => {
    a[0] = ports.length
    for (let j = 0; j < ports.length; j++) {
      const d = ports[j],
        b = d.b,
        at = 1 + j * 20
      const status = singles.has(d.region) ? -1 : +d.eligible
      const terms = status > 0 && groundTerms(w.factions[b.ownerId], b)
      if (terms) a.set(terms, at)
      else a.fill(0, at, at + 15)
      a[at + 15] = b.merchants ?? 0
      a[at + 16] = available(b)
      a[at + 17] = status
    }
    a.set(data, start)
    a.set(indices, start + data.length)
  })
  for (let j = 0; j < items.length; j++) {
    const d = sites[j],
      i = items[j],
      k = output + 5 * j
    d.flow.ordered[i] = rows[k]
    d.bids[i] = rows[k + 1]
    if (rows[k + 2]) d.region.shared[i] = true
    if (rows[k + 4] >= 0) (d.allocated ??= [])[i] = rows[k + 4]
  }
}

// Keep the auction-time stock snapshot, not a reference to a mutable store.
// Later space bookings may consume the very same stock. Only the diagnostic
// flow fields are deferred; the next auction sees its own outstanding orders.
export class GroundGaps {
  private data: number[] = []
  private groups: Region[] = []
  private items: number[] = []

  add(region: Region, i: number, incoming: Map<string, Float64Array>) {
    const pooled = i >= 5 && region.sites.length > 1
    if (
      pooled
        ? !(region.need > 0)
        : !region.sites.some((d) => d.b.plant.inputs[i] > 0)
    )
      return
    this.groups.push(region)
    this.items.push(i)
    this.data.push(pooled ? region.need : 0, region.sites.length)
    for (const { b, flow } of region.sites)
      this.data.push(
        b.plant.inputs[i],
        storeGoal(b, i),
        stock(b, i),
        incoming.get(b.id)?.[i] ?? 0,
        flow.ordered[i],
        flow.unmet[i],
      )
  }

  flush() {
    if (!this.data.length) return
    const out = engine!.world!.ledger(50, this.data.length, (a) =>
      a.set(this.data),
    )
    let k = 0
    for (let j = 0; j < this.groups.length; j++) {
      const i = this.items[j]
      k += 2
      for (const { flow } of this.groups[j].sites) {
        flow.curtailed[i] = out[k]
        flow.ordered[i] = out[k + 4]
        flow.unmet[i] = out[k + 5]
        k += 6
      }
    }
    this.data.length = this.groups.length = this.items.length = 0
  }
}
