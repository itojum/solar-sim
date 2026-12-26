import { payrollVariance } from './costing'
import type { Base, Business } from './types'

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
      ledger.quantity[i] = ledger.value[i] = 0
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
    const price = p.salePrice?.[i] || p.price[i]
    revenue += sold * price
    // Deliveries within the port; the rest was shipped to other buyers.
    p.ownSales =
      (p.ownSales ?? 0) + Math.max(0, sold - ledger.shipped[i]) * price
    soldCost += sold * average
    inventory += held * average
    ledger.quantity[i] = held
    ledger.value[i] = held * average
    // Whatever the maker did not own belonged to the merchants.
    ledger.shipped[i] = Math.max(0, ledger.shipped[i] - sold)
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
