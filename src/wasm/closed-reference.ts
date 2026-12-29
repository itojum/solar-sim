// Benchmark fixture, never imported by the Worker. Load the normal simulation
// entry first to preserve the initialization order of the product catalogue.
import '../sim'
import { createAllocation } from '../sim/allocation'
import { mixProduction, updateProductionCost } from '../sim/costing'
import { forecastUse, localQuote } from '../sim/planning'
import {
  domestic,
  normal,
  operatingAnchor,
  products,
  stockPressure,
} from '../sim/products'
import type { Plant } from '../sim/accounts'
import type { Base, Faction } from '../sim/types'

const line = products.map(({ recipe }) => ({
  recipe,
  gear: undefined,
  shop: undefined,
}))
const lines = products.map((_, i) => i).slice(5)
const row = () => Array<number>(40).fill(0)
const prices = () => products.map((p) => p.price)
const retail = products.map((_, i) => (i < 5 ? 0 : domestic[i] + 0.01))
const need = retail.slice()
for (let i = 39; i >= 5; i--)
  for (const [j, n] of products[i].recipe) need[j] += need[i] * n
export const catalog = products.map((p, i) => ({
  price: p.price,
  normal: Math.max(need[i], normal[i], 0.01),
  retail: retail[i],
  decay: p.spoilage,
  hazard: p.hazard,
  recipe: p.recipe,
}))

function market(j: number) {
  const scale = 1 + j / 16
  const p = {
    stock: catalog.map((c) => c.normal * scale),
    price: prices(),
    productionCost: prices(),
    unitCost: prices(),
    used: row(),
    inputs: row(),
    made: row(),
    useTrend: row(),
    target: row(),
    available: row(),
    embeddedFreight: row(),
    productionFreight: row(),
    spoiled: row(),
  }
  // The real cost and allocation helpers only need level-1 facilities, a
  // standard technology level and the plant in this scenario.
  const plant = p as Plant
  const base = { plant, facilities: [], damage: 0 } as unknown as Base
  const owner = { tech: { automation: 1 } } as Faction
  const alloc = createAllocation()
  const supply = new Float64Array(5)
  const sold = row()
  let sales = 0,
    spending = 0
  return {
    close(demand: number, delivery: number, total: number) {
      for (let i = 0; i < 40; i++) {
        const item = catalog[i]
        const nominal = item.normal * scale
        const estimate = forecastUse(plant, i, nominal * demand, false)
        p.used[i] = p.inputs[i] = p.made[i] = 0
        if (i < 5) {
          const incoming = Math.min(
            nominal * delivery,
            Math.max(0, nominal * 3 - p.stock[i]),
          )
          p.stock[i] += incoming
          supply[i] = p.stock[i]
          spending += incoming * item.price
          continue
        }
        const months = item.decay > 0.01 ? 2 : item.hazard ? 3 : 4
        const target = (p.target[i] =
          Math.max(estimate, nominal * 0.12) * months)
        const stock = p.stock[i]
        const loss = Math.min(
          stock,
          item.decay * (stock + Math.max(0, stock - 2 * target)),
        )
        p.used[i] = p.spoiled[i] = loss
        p.stock[i] -= loss
        alloc.quantity[i] = p.available[i] = 0
        const margin = Math.min(
          2,
          Math.max(-1, p.price[i] / Math.max(0.001, p.productionCost[i]) - 1),
        )
        if (margin < -0.7 || (margin < -0.28 && p.stock[i] >= 0.6 * target))
          continue
        const capacity =
          nominal * 1.35 * Math.min(1.34, Math.max(0.16, 0.9 + 0.52 * margin))
        let ceiling = capacity
        for (const [id, qty] of item.recipe) {
          const free =
            id < 5 ? supply[id] : Math.max(0, p.stock[id] + p.available[id])
          ceiling = Math.min(ceiling, free / qty)
        }
        p.available[i] = ceiling
        const buffer = target * (1 + Math.min(1, Math.max(0, margin)) * 0.4)
        alloc.quantity[i] = Math.min(
          Math.max(0, estimate + (buffer - p.stock[i]) * 0.36),
          capacity,
          Math.max(0, target * 2.5 - p.stock[i]),
        )
      }
      alloc.plan(base, plant, line, supply, lines)
      for (const i of lines) {
        updateProductionCost(base, owner, i, line[i])
        const recipe = line[i].recipe
        const made = alloc.release(i, plant, recipe, supply)
        if (!(made > 0)) continue
        for (const [id, qty] of recipe) {
          const used = qty * made
          if (id < 5) supply[id] = Math.max(0, supply[id] - used)
          p.stock[id] = Math.max(0, p.stock[id] - used)
          p.inputs[id] += used
          p.used[id] += used
        }
        mixProduction(plant, i, p.stock[i], made)
        p.made[i] = made
        p.stock[i] += made
      }
      for (const i of lines) {
        const item = catalog[i]
        const order = item.retail * scale * demand
        const bought = (sold[i] = Math.min(order, p.stock[i]))
        const amount = bought * p.price[i]
        sales += amount
        total += amount
        p.stock[i] -= bought
        p.used[i] += bought
        const shortage = order > 0 ? 1 - bought / order : 0
        const ratio = p.stock[i] / p.target[i]
        const anchor = operatingAnchor(
          item.price,
          p.productionCost[i],
          p.unitCost[i],
        )
        const quote = Math.max(
          item.price * 0.1,
          Math.min(item.price * 16, anchor * stockPressure(ratio, shortage)),
        )
        p.price[i] = localQuote(
          p.price[i],
          quote,
          shortage > 0.15 || ratio < 0.15,
        )
      }
      return total
    },
    report(out: Float64Array, k: number) {
      for (const values of [
        p.stock,
        p.price,
        p.productionCost,
        p.unitCost,
        p.useTrend,
        p.used,
        p.inputs,
        p.made,
        sold,
        p.spoiled,
        p.target,
        p.available,
      ]) {
        out.set(values, k)
        k += 40
      }
      out[k++] = sales
      out[k++] = spending
      return k
    },
  }
}

export function reference(n: number) {
  const markets = Array.from({ length: n }, (_, i) => market(i))
  function step(demand: number, supply: number) {
    let total = 0
    for (const m of markets) total = m.close(demand, supply, total)
    return total
  }
  return {
    step,
    advance(events: Float64Array) {
      let sum = 0
      for (let i = 0; i < events.length; i += 2)
        sum += step(events[i], events[i + 1])
      return sum
    },
    report() {
      const out = new Float64Array(n * 482)
      let k = 0
      for (const m of markets) k = m.report(out, k)
      return out
    },
  }
}
