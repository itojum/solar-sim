import { material } from './materialId'
import { shipParts } from './hull'
import { clamp } from './core'
import { dockHeld, dockShortage, dockTarget, supplyDock } from './dockParts'
import type { Plant } from './accounts'
import type { Base, Business } from './types'

type Item = { recipe: [number, number][] }

// Scratch is local to one synchronous close. Nothing in this object is
// serialized, and every field is overwritten before a new port is processed.
export function createAllocation(catalogue?: readonly { price: number }[]) {
  const quantity = new Float64Array(40)
  const priority = new Float64Array(40)
  const required = new Float64Array(40)
  const weighted = new Float64Array(40)
  // A production run prices even a paused line. The next line sees the
  // freight of goods actually made and mixed by the preceding one.
  const quote = { materials: 0, energy: 0, freight: 0 }
  // Parts the dock has ordered but not yet received.
  const reserved = new Float64Array(40)
  // The dock buys for its own warehouse: first from goods already in port,
  // then from each month's output as it leaves the line.
  function supply(
    b: Base,
    p: Plant,
    i: number,
    sites?: Base[],
    stage?: 'initial' | 'opening',
  ) {
    if (i !== 24 && (i < 34 || i > 36)) return
    // Slips and inquiries cannot change while this part is being issued.
    // Read each target once and inspect holdings after the physical sale.
    const init = stage === 'initial'
    if (sites) {
      let need = 0, short = 0
      for (const site of sites) {
        const target = dockTarget(site, i)
        if (!init) supplyDock(site, p, i, target)
        const held = dockHeld(site, i)
        short += Math.max(0, target - held)
        if (stage) need += Math.max(0, 1.6 * target - held)
      }
      reserved[i] = init ? dockShortage(b, i) : short
      if (stage) p.target[i] = Math.max(p.target[i], need)
      return
    }
    const target = dockTarget(b, i)
    if (!init) supplyDock(b, p, i, target)
    const held = dockHeld(b, i)
    reserved[i] = Math.max(0, target - held)
    if (stage) p.target[i] = Math.max(p.target[i], 1.6 * target - held)
  }
  // An opening estimate moves no goods.
  function order(b: Base, p: Plant, init = false, sites?: Base[]) {
    for (const i of shipParts) supply(b, p, i, sites, init ? 'initial' : 'opening')
  }

  // One factory makes one product and ingredients always precede it in
  // catalogue order. Inspect the recipe once for three independent bounds:
  // marginal capacity, affordability of the original order and physical
  // availability after previously screened orders. Only the last bound
  // can use emergency power. No material is spent during this pass.
  function screen(
    p: Plant,
    i: number,
    recipe: Item['recipe'],
    supply: Float64Array,
    repairPower: number,
    requested: number,
    shop?: Business,
    available?: number[],
    capacity = 0,
  ) {
    const priced = shop?.revenue !== undefined && requested > 0
    let cost = 0, possible = requested
    for (let k = 0; k < recipe.length; k++) {
      const input = recipe[k], r = input[0], amount = input[1]
      if (priced) cost += requested * amount * p.price[r]
      if (r < 5) {
        const free = supply[r]
        if (capacity > 0) capacity = Math.min(capacity, free / amount)
        const held = r === 2 && i === material ? free + repairPower : free
        possible = Math.min(possible, held / amount)
      } else {
        const stock = p.stock[r], protectedStock = reserved[r]
        if (available && capacity > 0)
          capacity = Math.min(
            capacity,
            Math.max(0, stock + available[r] - protectedStock) / amount,
          )
        possible = Math.min(
          possible,
          Math.max(0, stock + quantity[r] - protectedStock) / amount,
        )
      }
    }
    if (available) available[i] = capacity
    if (priced) {
      const cash = Math.max(0, shop.reserves) + shop.revenue!
      if (cost > cash) requested *= cash / cost
    }
    quantity[i] = Math.min(requested, possible)
  }

  // Reference callers already have planned quantities and need only the
  // physical bound. The production pass calls screen as it quotes each line.
  function plan(
    b: Base,
    p: Plant,
    items: Item[],
    supply: Float64Array,
    lines: number[],
    repairPower = 0,
  ) {
    for (const i of lines)
      if (quantity[i] > 0)
        screen(p, i, items[i].recipe, supply, repairPower, quantity[i])
    bid(b, p, items, lines)
  }

  function bid(b: Base, p: Plant, items: Item[], lines: number[]) {
    required.fill(0)
    weighted.fill(0)
    // Bid for each physical ingredient. Downstream orders transmit part
    // of their scarcity premium to producers of intermediate goods.
    for (let k = lines.length - 1; k >= 0; k--) {
      const i = lines[k]
      const n = quantity[i]
      if (!(n > 0)) continue
      const gap = p.target[i] > 0 ? clamp(1 - p.stock[i] / p.target[i], 1) : 0
      const value = clamp(
        p.price[i] / Math.max(0.001, p.productionCost![i]),
        3,
        0.15,
      )
      let weight = (0.35 + 0.65 * value) * (0.6 + 1.7 * gap)
      if (reserved[i] > 0) weight *= b.recovery ? 3 : 1.8
      // Recovery favours actual dock orders. Other civilian goods bid
      // on the same terms, including oxygen, food and medicine.
      if (b.recovery && (i === 37 || i === 38 || i === 32)) weight *= 0.35
      priority[i] =
        required[i] > 0
          ? 0.6 * weight + (0.4 * weighted[i]) / required[i]
          : weight
      const recipe = items[i].recipe
      for (let j = 0; j < recipe.length; j++) {
        const [r, amount] = recipe[j]
        required[r] += n * amount
        weighted[r] += n * amount * priority[i]
      }
    }
  }

  function release(
    i: number,
    p: Plant,
    recipe: Item['recipe'],
    supply: Float64Array,
  ) {
    const order = quantity[i]
    const ordered = order > 0
    if (!ordered && !catalogue) return 0
    let actual = ordered ? order : 0
    let materials = 0, energy = 0, freight = 0
    for (let j = 0; j < recipe.length; j++) {
      const r = recipe[j][0], amount = recipe[j][1]
      if (catalogue) {
        const unit = p.price[r] ?? catalogue[r].price
        if (r === 2) energy += unit * amount
        else materials += unit * amount
        freight += (p.embeddedFreight?.[r] ?? p.stockFreight?.[r] ?? 0) * amount
        if (!ordered) continue
      }
      const free = r < 5 ? supply[r] : Math.max(0, p.stock[r] - reserved[r])
      actual = Math.min(actual, free / amount)
      // When there is no shortage all orders can be filled. Otherwise
      // divide stock by weighted outstanding volume, not catalogue order.
      if (free < required[r] && weighted[r] > 0)
        actual = Math.min(actual, (free * priority[i] * order) / weighted[r])
      required[r] = Math.max(0, required[r] - amount * order)
      weighted[r] = Math.max(0, weighted[r] - amount * order * priority[i])
    }
    quote.materials = materials
    quote.energy = energy
    quote.freight = freight
    return actual
  }
  return { quantity, reserved, order, supply, screen, bid, plan, release, quote }
}
