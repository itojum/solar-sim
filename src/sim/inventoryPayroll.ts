import { engine } from '../wasm/engine'
import { newLoan } from './loanRecord'
import { inventoryDebt, lendingRoom, type Bank, type InventoryForecast } from './credit'
import { borrower } from './firmBranches'
import { corporateRate } from './tax'
import type { Base, Business, Faction, World } from './types'
import { workplaces } from './workplaces'

const bankWords = 12
const claimWords = 19

// A regional shop holds the proceeds. The first operating branch is the
// borrower, including for duplicate-loan checks later in the same closing.
export function inventoryPayroll(w: World, bases: Base[], monthly = false, output?: Float64Array) {
  const day = w.day
  const production = engine?.production
  const run = production && production.runs + 1
  const positions = new Map<Business, number>()
  const banks = new Map<
    Bank,
    { id: number; f: Faction; first: Map<string, number> }
  >()
  const claims: { bank: Bank; name: string; base: string; shop: Business; read: boolean }[] = []
  const rows: number[] | Float64Array = output ?? []
  let used = 2
  rows[0] = corporateRate
  for (const b of bases) {
    const f = w.factions[b.ownerId],
      bank = f.bank
    if (!bank || b.unmanned || b.blockade || banks.has(bank)) continue
    banks.set(bank, { id: banks.size, f, first: new Map() })
    const pool = f.budget?.finance
    rows[used++] = bank.cash
    rows[used++] = bank.deposits
    rows[used++] = bank.loans
    rows[used++] = bank.funding ?? 0
    rows[used++] = bank.equity
    rows[used++] = bank.rate
    rows[used++] = bank.stress
    rows[used++] = +bank.crisis
    rows[used++] = pool?.cash ?? 0
    rows[used++] = f.budget?.trend ?? 0
    rows[used++] = +!!pool
    rows[used++] = 0
  }
  rows[1] = banks.size
  const start = used
  for (const b of bases) {
    const bank = w.factions[b.ownerId].bank
    if (!bank || b.unmanned || b.blockade) continue
    const { id, first } = banks.get(bank)!
    for (const { name, shop } of workplaces(b.businesses)) {
      // Live closing already knows the stock change. A monthly batch
      // replaces it after production, keeping the first position per shop.
      if (
        name === '商社' ||
        !shop.payroll ||
        (monthly ? positions.has(shop) : !(shop.stockChange && shop.stockChange > 0))
      )
        continue
      const site = borrower(b, name)
      const debt = inventoryDebt(bank, site, name)
      const key = site.id + '|' + name
      const index = first.get(key) ?? claims.length
      first.set(key, index)
      positions.set(shop, used + 2)
      rows[used++] = id
      rows[used++] = index
      rows[used++] = shop.subsidy ?? 0
      rows[used++] = shop.reserves
      rows[used++] = shop.stockChange ?? 0
      rows[used++] = shop.profit
      rows[used++] = shop.payroll
      rows[used++] = shop.revenue ?? 0
      rows[used++] = shop.cost ?? 0
      rows[used++] = shop.turnoverTrend ?? 0
      rows[used++] = shop.earningsTrend ?? 0
      rows[used++] = shop.losses
      rows[used++] = +!!shop.badDebt
      rows[used++] = +!!shop.arrears
      rows[used++] = +(shop.state === '閉鎖' || !!site.blockade || debt.split)
      rows[used++] = +debt.missed
      rows[used++] = +debt.ordinary
      rows[used++] = 0
      rows[used++] = 0
      claims.push({ bank, name, base: site.id, shop, read: false })
    }
  }
  if (!claims.length) {
    used = 0
    if (Array.isArray(rows)) rows.length = 0
  }
  function post(data: Float64Array) {
    if (monthly || !claims.length) return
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
        bank.book.push(newLoan(name, base, amount, data[k + 18], { bridge: true }))
        shop.reason = '在庫増による給与不足を融資で補填'
      }
      k += claimWords
    }
  }
  // In a monthly batch the bank rows are projections. Never write their
  // aggregate balances over earlier advances or a changed funding pool.
  function forecast(data: Float64Array): InventoryForecast | undefined {
    if (!monthly || !claims.length || data.length !== used) return
    return (site, f, name, x) => {
      const pos = positions.get(x)
      if (pos === undefined || w.day !== day || production !== engine?.production ||
          run !== production?.runs || data.length !== used) return
      const k = pos - 2
      const row = claims[(k - start) / claimWords]
      if (row.read) return
      row.read = true
      const bank = f.bank
      if (row.base !== site.id || row.name !== name || row.bank !== bank ||
          data[k + 18] !== x.reserves || data[k + 2] !== (x.subsidy ?? 0) ||
          data[k + 4] !== x.stockChange || data[k + 5] !== x.profit ||
          data[k + 6] !== x.payroll || data[k + 7] !== (x.revenue ?? 0) ||
          data[k + 8] !== (x.cost ?? 0) || data[k + 13] !== +!!x.arrears) return
      // monthly() replaces the first-claim link with -2 for an existing
      // loan, -1 for a business rejection, or the available lending room.
      const limit = data[k + 1]
      // Without a blocked flag, a business refusal depends only on the
      // invoice checked above. No bank or debt lookup can turn it into a draw.
      if (limit === -1 && !data[k + 14]) return 0
      const debt = inventoryDebt(bank, site, name)
      if (debt.ordinary !== (limit === -2) ||
          data[k + 14] !== +(x.state === '閉鎖' || !!site.blockade || debt.split)) return
      if (limit < 0) return 0
      const header = 2 + bankWords * data[k]
      if (bank.equity !== data[header + 4] || +bank.crisis !== data[header + 7]) return
      if (bank.crisis && (bank.stress !== data[header + 6] ||
          +debt.missed !== data[k + 15] || (x.turnoverTrend ?? 0) !== data[k + 9] ||
          (x.earningsTrend ?? 0) !== data[k + 10] || x.losses !== data[k + 11] ||
          +!!x.badDebt !== data[k + 12])) return
      const amount = data[k + 17]
      const room = lendingRoom(f)
      // A full offer independent of liquidity survives any prior draw
      // that still leaves enough. Reprice a rationed offer in either direction.
      if (room === limit || (amount > 0 && limit > amount && room >= amount)) return amount
    }
  }
  if (output && used > output.length) throw new RangeError('月次融資・補助金の作業領域が不足しています')
  return { rows: output ? output.subarray(0, used) : rows, positions, post, forecast }
}
