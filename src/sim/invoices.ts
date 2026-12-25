import { basicName } from './basicCatalog'
import { factoryFor } from './factories'
import type { Base, World } from './types'

// Materials drawn by each facility this month, at the price the seller got.
export function materialBills(b: Base) {
  const p = b.plant!,
    lots = p.inputLots ?? []
  const bills: Record<string, number> = {}
  for (let k = 0; k < lots.length; k += 3) {
    const out = lots[k],
      item = lots[k + 1]
    const name = out < 15 ? basicName(b, out) : factoryFor(out)
    if (name)
      bills[name] =
        (bills[name] ?? 0) +
        lots[k + 2] * (p.salePrice?.[item] || p.price[item])
  }
  return bills
}

// Split a facility's cash expense into payroll, goods and everything else.
// The rest is rent, contractors and fees, earned by residents of the site.
// Returns what is still owed if the booked cost fell short of the goods.
export function settleInvoices(
  b: Base,
  goods: number | undefined,
  cost: number,
  stockChange: number,
  payroll: number,
) {
  const other = cost + stockChange - payroll - (goods ?? 0)
  payLocals(b, Math.max(0, other))
  return Math.max(0, -other)
}
export function payLocals(b: Base, amount: number) {
  if (amount > 0) b.dividends = (b.dividends ?? 0) + amount
}

// Goods that no local maker owns belong to the merchants who shipped them in.
// They paid the supplier and the duty on arrival, so the account starts in
// the red and residents share what remains once the goods have been sold.
export function settleMerchants(b: Base) {
  const p = b.plant!
  let sales = -(p.ownSales ?? 0)
  for (let i = 0; i < 40; i++)
    sales +=
      Math.max(0, p.used[i] - (p.spoiled?.[i] ?? 0) - (p.unpaid?.[i] ?? 0)) *
      (p.salePrice?.[i] || p.price[i])
  p.ownSales = 0
  b.merchants = (b.merchants ?? 0) + Math.max(0, sales)
  if (b.merchants <= 0) return
  payLocals(b, b.merchants)
  b.merchants = 0
}
// Nobody lives at a robotic site. Its owners are residents of the capital.
export function remit(w: World, b: Base) {
  if (!b.unmanned || !b.dividends) return
  const home = w.bases[w.factions[b.ownerId].capitalId]
  if (home?.households) payLocals(home, b.dividends)
  b.dividends = 0
}
