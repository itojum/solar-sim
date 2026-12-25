import { hullParts, shipParts } from './hull'
import { clamp } from './core'
import { automatedYard, installed } from './industry'
import type { Plant } from './accounts'
import type { Base } from './types'

const unitParts = hullParts(1)
const ratios = new Float64Array(40)
for (let i = 0; i < shipParts.length; i++) ratios[shipParts[i]] = unitParts[i]

// Protect a complete set, including the electronics shared with civilian
// industries. During a blockade the dock and its existing inventory persist.
export function shipReserve(b: Base, i: number) {
  if (
    !ratios[i] ||
    !b.facilities[5]?.level ||
    b.facilities[5]?.type !== (b.unmanned ? automatedYard : '造船所') ||
    b.status === 'abandoned'
  )
    return 0
  const lines = installed(b)
  const mass = Math.min(250 * lines, 820 + 20 * lines, 12000)
  return mass * ratios[i]
}

type Item = { recipe: [number, number][] }

// Scratch is local to one synchronous close. Nothing in this object is
// serialized, and every field is overwritten before a new port is processed.
export function createAllocation() {
  const quantity = new Float64Array(40)
  const priority = new Float64Array(40)
  const required = new Float64Array(40)
  const weighted = new Float64Array(40)
  const reserved = new Float64Array(40)
  function reserve(b: Base, p: Plant) {
    for (const i of shipParts) {
      const floor = shipReserve(b, i)
      reserved[i] = floor
      // Leave headroom for maintenance, exports and replacement of losses.
      // A target is a purchase order, never free inventory.
      p.target[i] = Math.max(p.target[i], 1.6 * floor)
    }
  }

  function plan(b: Base, p: Plant, items: Item[], supply: Float64Array) {
    required.fill(0)
    weighted.fill(0)
    // Screen out orders which cannot use even their full allocation. This
    // keeps an absent imported intermediate from locking up grid power.
    for (let i = 5; i < items.length; i++) {
      let n = quantity[i]
      if (!(n > 0)) continue
      const recipe = items[i].recipe
      for (let j = 0; j < recipe.length; j++) {
        const [r, amount] = recipe[j]
        const held =
          r < 5
            ? supply[r]
            : Math.max(0, p.stock[r] + quantity[r] - reserved[r])
        n = Math.min(n, held / amount)
      }
      quantity[i] = n
    }
    // Bid for each physical ingredient. Downstream orders transmit part
    // of their scarcity premium to producers of intermediate goods.
    for (let i = items.length - 1; i >= 5; i--) {
      const n = quantity[i]
      if (!(n > 0)) continue
      const gap = p.target[i] > 0 ? clamp(1 - p.stock[i] / p.target[i], 1) : 0
      const value = clamp(
        p.price[i] / Math.max(0.001, p.productionCost![i]),
        3,
        0.15,
      )
      let weight = (0.35 + 0.65 * value) * (0.6 + 1.7 * gap)
      if (reserved[i] > p.stock[i]) weight *= b.recovery ? 3 : 1.8
      if (b.recovery) {
        if (i === 5 || i === 20 || i === 27 || i === 28 || i === 31 || i === 33)
          weight *= 3
        else if (i === 37 || i === 38 || i === 32) weight *= 0.35
      }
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
  return { quantity, reserved, reserve, plan, release }
}
