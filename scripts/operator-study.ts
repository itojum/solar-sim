// Research fixture, independent of the normal world and save format.
// All money is in Cr, stock in normalized physical units.
import assert from 'node:assert/strict'
import { settleCash } from '../src/sim/business'
import { dispute } from '../src/sim/employment'
import { corporateTax } from '../src/sim/tax'
import type { Base, Business } from '../src/sim/types'

function near(a: number, b: number) {
  assert(Math.abs(a - b) < 1e-7, `${a} != ${b}`)
}

function workplace(n: number) {
  const shop: Business = {
    rate: 1,
    state: '稼働',
    profit: 0,
    losses: 0,
    reason: '',
    workers: 100 / n,
    reserves: 20 / n,
    capacity: 100 / n,
  }
  return {
    shop,
    lines: 100 / n,
    stock: 10 / n,
    limit: 20 / n,
    drawn: 0,
    sales: 0,
    wages: 0,
    due: 0,
  }
}

const impairment = { none: 0, mild: 0.2, partial: 0.6, default: 1, grid: 0 }
function trial(count: number, shock: keyof typeof impairment) {
  const firms = Array.from({ length: count }, () => workplace(count))
  const site = { dividends: 0 } as Base
  let bank = 20,
    tax = 0,
    output = 0,
    delivered = 0,
    unpaidSales = 0
  for (let month = 0; month < 12; month++) {
    for (const [i, firm] of firms.entries()) {
      const x = firm.shop
      const staff = x.workers!
      x.workers = staff - dispute(x, staff)
      x.payroll = x.workers
      firm.due += x.payroll
      const made =
        Math.min(firm.lines, x.workers) *
        (1 - (x.strike ?? 0)) *
        (shock === 'grid' ? 0.5 : 1)
      output += made
      firm.stock += made
      // Contracts do not migrate between suppliers during the measurement.
      const sold = Math.min(firm.stock, firm.lines)
      delivered += sold
      firm.stock -= sold
      const exposure = count === 1 ? 0.5 : i === 0 ? 1 : 0
      const loss = sold * 1.1 * exposure * impairment[shock]
      unpaidSales += loss
      x.revenue = sold * 1.1 - loss
      x.profit = x.revenue - x.payroll
      firm.sales += x.revenue
      tax += corporateTax(x.profit)
      // One revolving facility per borrower, with a single due date after
      // this observation window. Draw only against this payroll deficit.
      const draw = Math.min(
        firm.limit - firm.drawn,
        Math.max(0, -x.profit - x.reserves),
      )
      bank -= draw
      firm.drawn += draw
      x.advanced = firm.drawn
      x.reserves += draw
      settleCash(site, x)
      firm.wages += x.disbursed ?? 0
      near(firm.due, firm.wages + (x.arrears ?? 0))
    }
    const total = (fn: (firm: (typeof firms)[number]) => number) =>
      firms.reduce((s, f) => s + fn(f), 0)
    near(total((f) => f.stock) + delivered, 10 + output)
    near(total((f) => f.sales) + unpaidSales, delivered * 1.1)
    near(total((f) => f.drawn) + bank, 20)
    near(
      total((f) => f.shop.reserves + f.wages) + tax + site.dividends! + bank,
      40 + total((f) => f.sales),
    )
  }
  return {
    shock,
    count,
    output,
    delivered,
    bank,
    workers: firms.map((f) => f.shop.workers),
    arrears: firms.map((f) => f.shop.arrears),
  }
}

for (const shock of ['none', 'mild', 'partial', 'default', 'grid'] as const) {
  const one = trial(1, shock),
    two = trial(2, shock)
  if (shock === 'none') near(one.delivered, two.delivered)
  console.log(JSON.stringify([one, two]))
}
