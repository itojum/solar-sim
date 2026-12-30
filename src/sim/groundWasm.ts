import { engine } from '../wasm/engine'
import { cargoMonths } from './exports'
import type { Depot, Region } from './ground'
import { groundInput } from './shippingCreditWasm'
import { stock, storeGoal } from './portQuotes'
import { numericRow } from './numericRows'
import { processRecipe, products } from './products'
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
      if (!group.some((d) => d.b.plant.target[i] !== 0 || d.resale?.has(i)))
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
  if (!ports.length) return
  // Targets are already in the order book. Send masses once and include
  // only recipe edges actually used by a producer this month.
  const recipes: number[] = []
  const terms: number[][] = []
  for (const [id, d] of ports.entries()) {
    if (singles.has(d.region)) continue
    if (d.eligible && items.length) terms.push(groundInput(w, d.b))
    if (!d.available && d.region.sites.length === 1) continue
    d.processing = numericRow(products.length)
    const p = d.b.plant
    if (!p.productionCost) continue
    for (let j = 5; j < products.length; j++) {
      if (!(p.made[j] > 0 && p.productionCost[j] > 0)) continue
      for (const [i, units] of processRecipe(d.b, j))
        if (units > 0 && p.inputs[i] > 0)
          recipes.push(
            id,
            i,
            p.price[i],
            p.price[j],
            p.productionCost[j],
            units,
          )
    }
  }
  const desks = 3 + products.length
  const values = desks + 11 * ports.length + recipes.length
  const credit = values + (recipes.length ? products.length * ports.length : 0)
  const start = terms.reduce((at, opening) => at + opening.length, credit)
  const output = start + data.length + indices.length
  const rows = live.ledger(48, output + 5 * items.length, (a) => {
    a[0] = ports.length
    a[1] = products.length
    a[2] = recipes.length / 6
    for (let i = 0; i < products.length; i++) a[3 + i] = products[i].mass
    for (const [j, d] of ports.entries()) {
      const k = desks + 11 * j,
        b = d.b
      a[k] = singles.has(d.region) ? -1 : +(d.eligible && items.length > 0)
      a[k + 4] = b.population
      a[k + 5] = b.infrastructure?.coverage ?? 1
      a[k + 6] = b.damage
      a[k + 7] = b.maintenancePaid ?? 1
      a[k + 8] = +(b.kind === 'city')
      a[k + 9] = +!!b.blockade
      a[k + 10] = b.labor?.force ?? b.population
    }
    a.set(recipes, values - recipes.length)
    let at = credit
    for (const opening of terms) {
      a.set(opening, at)
      at += opening.length
    }
    a.set(data, start)
    a.set(indices, start + data.length)
  })
  for (const [j, d] of ports.entries()) {
    const k = desks + 11 * j
    d.sent = d.received = rows[k + 4]
    d.manualRoom = rows[k + 5]
    d.emergency = d.manualRoom > 0
    d.domesticDays = rows[k + 6]
    d.foreignDays = rows[k + 7]
    if (recipes.length && d.processing) {
      const at = values + j * products.length
      for (let i = 0; i < products.length; i++) d.processing[i] = rows[at + i]
    }
  }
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
