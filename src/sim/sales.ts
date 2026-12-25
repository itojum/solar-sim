import { payrollVariance } from './costing'
import { resources } from './core'
import type { Base, Business, Goods } from './types'

// Below the smallest normal double a unit price can overflow even for
// ordinary payroll. Treat subnormal output as idle machine residue.
const minNormal = 2 ** -1022
function output(n: number) {
  return n >= minNormal ? n : 0
}

// A producer's subledger owns only unsold local output. Imported goods and
// legacy public reserves remain in the physical store, never in this ledger.
// Record the cost of the actual deliveries, not the value of this month's
// output. Intermediate withdrawals and sales to exporters are deliveries too.
export function sellOutput(b: Base, name: string, items: readonly number[]) {
  const p = b.plant!
  const ledger = (b.enterpriseStock ??= {
    quantity: Array(p.stock.length).fill(0),
    value: Array(p.stock.length).fill(0),
    shipped: Array(p.stock.length).fill(0),
  })
  let revenue = 0,
    inventory = 0,
    soldCost = 0,
    opening = 0,
    writeOff = 0
  let madeCost = 0
  for (const i of items)
    madeCost += output(p.made[i]) * (p.productionCost?.[i] ?? p.price[i])
  // Absorb actual factory wages into units made. Idle payroll remains an
  // expense if there is no output. Never count the same wages twice.
  const wages = payrollVariance(b, name)
  const active = madeCost > 0 && madeCost > Math.abs(wages) / Number.MAX_VALUE
  const adjustment = active ? Math.max(0, 1 + wages / madeCost) : 1
  for (const i of items) {
    const prior = ledger.quantity[i]
    const cost = ledger.value[i]
    opening += cost
    const spoilage = Math.min(prior, p.spoiled?.[i] ?? 0)
    const loss =
      prior > 0 && prior < minNormal
        ? cost
        : prior > 0
          ? (cost * spoilage) / prior
          : 0
    const units = output(Math.max(0, prior - spoilage + output(p.made[i])))
    const produced =
      output(p.made[i]) * (p.productionCost?.[i] ?? p.price[i]) * adjustment
    const value = cost - loss + produced
    if (units === 0 || units <= value / Number.MAX_VALUE) {
      writeOff += cost + produced
      ledger.quantity[i] = ledger.value[i] = ledger.shipped[i] = 0
      continue
    }
    const average = value / units
    const sold = Math.min(
      units,
      Math.max(0, p.used[i] - (p.spoiled?.[i] ?? 0) - (p.unpaid?.[i] ?? 0)) +
        ledger.shipped[i],
    )
    const held = Math.max(
      0,
      Math.min(p.stock[i], units - sold - (p.unpaid?.[i] ?? 0)),
    )
    // Destruction and unmetered withdrawals do not earn revenue.
    writeOff += loss + Math.max(0, units - sold - held) * average
    revenue += sold * (p.salePrice?.[i] || p.price[i])
    soldCost += sold * average
    inventory += held * average
    ledger.quantity[i] = held
    ledger.value[i] = held * average
    ledger.shipped[i] = 0
  }
  return {
    revenue,
    soldCost,
    inventory,
    stockChange: inventory - opening,
    cost: soldCost + writeOff + (active ? 0 : wages),
  }
}

export function recordSales(x: Business, sales: ReturnType<typeof sellOutput>) {
  x.revenue = sales.revenue
  x.soldCost = sales.soldCost
  x.inventory = sales.inventory
  x.stockChange = sales.stockChange
}

// Construction is final investment, not additional intermediate consumption.
// The supplies are drawn physically now and settle in the next goods ledger.
export function drawCapital(
  b: Base,
  cost: Goods,
  months: number,
  work = 1,
  funded = false,
) {
  for (let i = 0; i < resources.length; i++) {
    const r = resources[i]
    const amount = (cost[r] * work) / months
    b.stock[r] -= amount
    if (!funded && b.plant)
      b.plant.constructionPaid =
        (b.plant.constructionPaid ?? 0) + amount * b.plant.price[i]
    if (b.enterpriseStock) b.enterpriseStock.shipped[i] += amount
  }
}
