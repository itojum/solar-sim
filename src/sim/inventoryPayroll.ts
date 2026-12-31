import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { inventoryDebt, type Bank } from './credit'
import { borrower } from './firmBranches'
import { corporateRate } from './tax'
import type { Base, Business, Faction, World } from './types'
import { workplaces } from './workplaces'

const bankWords = 12
const claimWords = 19

// A regional shop holds the proceeds. The first operating branch is the
// borrower, including for duplicate-loan checks later in the same closing.
export function inventoryPayroll(w: World, bases: Base[]) {
  const positions = new Map<Business, number>()
  const banks = new Map<
    Bank,
    { id: number; f: Faction; first: Map<string, number> }
  >()
  const claims: { bank: Bank; name: string; base: string; shop: Business }[] =
    []
  const rows: number[] = [corporateRate, 0]
  for (const b of bases) {
    const f = w.factions[b.ownerId],
      bank = f.bank
    if (!bank || b.unmanned || b.blockade || banks.has(bank)) continue
    banks.set(bank, { id: banks.size, f, first: new Map() })
    const pool = f.budget?.finance
    rows.push(
      bank.cash,
      bank.deposits,
      bank.loans,
      bank.funding ?? 0,
      bank.equity,
      bank.rate,
      bank.stress,
      +bank.crisis,
      pool?.cash ?? 0,
      f.budget?.trend ?? 0,
      +!!pool,
      0,
    )
  }
  rows[1] = banks.size
  const start = rows.length
  for (const b of bases) {
    const bank = w.factions[b.ownerId].bank
    if (!bank || b.unmanned || b.blockade) continue
    const { id, first } = banks.get(bank)!
    for (const { name, shop } of workplaces(b.businesses)) {
      // Only payroll and positive additions to inventory can generate a claim.
      if (
        name === '商社' ||
        !jobFields.payroll(shop) ||
        !(shop.stockChange && shop.stockChange > 0)
      )
        continue
      const site = borrower(b, name)
      const debt = inventoryDebt(bank, site, name)
      const key = site.id + '|' + name
      const index = first.get(key) ?? claims.length
      first.set(key, index)
      positions.set(shop, rows.length + 2)
      rows.push(
        id,
        index,
        shop.subsidy ?? 0,
        shop.reserves,
        shop.stockChange,
        branchFacts.profit(shop),
        jobFields.payroll(shop)!,
        branchFacts.revenue(shop) ?? 0,
        branchFacts.cost(shop) ?? 0,
        branchFacts.turnoverTrend(shop) ?? 0,
        branchFacts.earningsTrend(shop) ?? 0,
        branchFacts.losses(shop),
        +!!shop.badDebt,
        +!!shop.arrears,
        +(jobFields.state(shop) === '閉鎖' || !!site.blockade || debt.split),
        +debt.missed,
        +debt.ordinary,
        0,
        0,
      )
      claims.push({ bank, name, base: site.id, shop })
    }
  }
  if (!claims.length) rows.length = 0
  function post(data: Float64Array) {
    if (!claims.length) return
    for (const [bank, { id, f }] of banks) {
      const k = 2 + id * bankWords
      bank.cash = data[k]
      bank.loans = data[k + 2]
      if (data[k + 11]) {
        bank.funding = data[k + 3]
        f.budget!.finance!.cash = data[k + 8]
      }
    }
    let k = start
    for (const { bank, name, base, shop } of claims) {
      const amount = data[k + 17]
      if (amount > 0) {
        shop.reserves = data[k + 3]
        bank.book.push({
          name,
          base,
          principal: amount,
          balance: amount,
          rate: data[k + 18],
          age: 0,
          missed: 0,
          stake: 0,
          bridge: true,
        })
        shop.reason = '在庫増による給与不足を融資で補填'
      }
      k += claimWords
    }
  }
  return { rows, positions, post }
}
