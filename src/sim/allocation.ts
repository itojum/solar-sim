import { material } from './materialId'
import { shipParts } from './hull'
import { clamp } from './core'
import { dockHeld, dockShortage, dockTarget, supplyDock } from './dockParts'
import type { Plant } from './accounts'
import type { Base, Business } from './types'

type Item = { recipe: [number, number][] }

// Scratch is local to one synchronous close. Nothing in this object is
// serialized, and every field is overwritten before a new port is processed.
export function createAllocation() {
  const quantity = new Float64Array(40)
  const priority = new Float64Array(40)
  const required = new Float64Array(40)
  const weighted = new Float64Array(40)
  // Parts the dock has ordered but not yet received.
  const reserved = new Float64Array(40)
  // The dock buys for its own warehouse: first from goods already in port,
  // then from each month's output as it leaves the line.
  function supply(b: Base, p: Plant, i: number, sites?: Base[]) {
    if (i !== 24 && (i < 34 || i > 36)) return
    if (sites) {
      reserved[i] = 0
      for (const site of sites) {
        supplyDock(site, p, i)
        reserved[i] += dockShortage(site, i)
      }
      return
    }
    supplyDock(b, p, i)
    reserved[i] = dockShortage(b, i)
  }
  // An opening estimate moves no goods.
  function order(b: Base, p: Plant, init = false, sites?: Base[]) {
    for (const i of shipParts) {
      if (init) reserved[i] = dockShortage(b, i)
      else supply(b, p, i, sites)
      if (sites) {
        let need = 0
        for (const site of sites)
          need += Math.max(0, 1.6 * dockTarget(site, i) - dockHeld(site, i))
        p.target[i] = Math.max(p.target[i], need)
        continue
      }
      // Leave headroom for maintenance, exports and replacement of losses.
      // A target is a purchase order, never free inventory.
      p.target[i] = Math.max(
        p.target[i],
        1.6 * dockTarget(b, i) - dockHeld(b, i),
      )
    }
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
    if (!(order > 0)) return 0
    let actual = order
    for (let j = 0; j < recipe.length; j++) {
      const [r, amount] = recipe[j]
      const free = r < 5 ? supply[r] : Math.max(0, p.stock[r] - reserved[r])
      actual = Math.min(actual, free / amount)
      // When there is no shortage all orders can be filled. Otherwise
      // divide stock by weighted outstanding volume, not catalogue order.
      if (free < required[r] && weighted[r] > 0)
        actual = Math.min(actual, (free * priority[i] * order) / weighted[r])
      required[r] = Math.max(0, required[r] - amount * order)
      weighted[r] = Math.max(0, weighted[r] - amount * order * priority[i])
    }
    return actual
  }
  return { quantity, reserved, order, supply, screen, bid, plan, release }
}
