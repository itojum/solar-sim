import { YEAR } from './core'
import { cargoContext, lendingRoom, postCargoAdvance, type Bank } from './credit'
import { cargoMonths } from './exports'
import { factoryLayout } from './factories'
import { firmWords } from './factoryAccounts'
import { regionalBranches } from './firmBranches'
import type { prepareReview } from './monthlyReview'
import { minimumStock } from './regionalProduction'
import type { Base, Business, Faction, World } from './types'

export type CargoForecast = (
  b: Base, f: Faction, name: string, x: Business, item: number, materials: number,
) => boolean

const header = 5
const bankWords = 12
const rowWords = 44
export function cargoWords(areas: number, shops: number) {
  return header + bankWords * areas + rowWords * shops
}

// The sales ledger owns each branch's landed cargo, unsold production,
// payroll and renewed cash. Link to that ledger instead of copying it.
export function prepareCargo(
  w: World,
  markets: Base[],
  reviews: ReturnType<typeof prepareReview>[],
  scratchStart: number,
) {
  const { plan, audit, cargoLoan, splitGoods, delinquent } = cargoContext(w)
  const rows = [0, YEAR, minimumStock, cargoMonths, +!!audit?.unrestricted]
  const banks = new Map<Bank, number>()
  for (let a = 0; a < markets.length; a++) {
    if (!reviews[a]) continue
    const f = w.factions[markets[a].ownerId]
    const bank = f.bank
    if (!bank || banks.has(bank)) continue
    const pool = f.budget?.finance
    banks.set(bank, banks.size)
    rows.push(
      bank.cash, bank.deposits, bank.loans, bank.funding ?? 0,
      bank.equity, bank.rate, bank.stress, +bank.crisis,
      pool?.cash ?? 0, f.budget?.trend ?? 0, +!!pool, 0,
    )
  }
  rows[0] = banks.size
  const positions = new Map<Business, number>()
  for (let a = 0; a < markets.length; a++) {
    const market = markets[a]
    const bank = w.factions[market.ownerId].bank
    const review = reviews[a]
    if (!bank || !review) continue
    const { data, start } = review.accounts
    const offset = (data.byteOffset - scratchStart) / 8
    const layout = factoryLayout(market)
    const register = regionalBranches(market)
    // The first borrower at a shared bank can exhaust its free cash.
    for (let k = data[0] - 1; k >= 0; k--) {
      const at = start + k * firmWords
      const count = data[at + 2]
      if (!count) continue
      const i = layout.items[k]
      const name = layout.names[k]
      const group = register?.[name]
      for (let j = 0; j < count; j++) {
        const site = group?.[j].site ?? market
        const x = group?.[j].shop ?? market.businesses![name]
        const invoice = plan.get(site)?.get(i)
        const inquiries = site.plant?.inquiries?.[i] ?? 0
        const supply = site.supplyOrders?.[i] ?? 0
        if (!invoice && !x.advanced && !supply && !inquiries) continue
        const old = cargoLoan(bank, site, name)
        positions.set(x, rows.length)
        rows.push(
          offset, data.length, at, k, j, banks.get(bank)!, i,
          invoice?.days ?? 0, invoice?.afloat ?? 0, invoice?.ordered ?? 0,
          invoice?.price ?? 0, invoice?.deposit ?? 0,
          site.enterpriseStock?.aboard?.[i] ?? 0, site.enterpriseStock?.transit?.[i] ?? 0,
          inquiries, supply, x.turnoverTrend ?? 0, x.profit, x.earningsTrend ?? 0,
          x.losses, x.delinquent ?? 0, +!!x.badDebt, +!!splitGoods(site, name),
          x.arrears ?? 0, x.customerFunds ?? 0, x.advanced ?? 0, old?.missed ?? 0,
          +(bank.crisis && delinquent(bank, site, name)), old?.balance ?? -1, +!!site.blockade,
        )
        for (let t = 30; t < rowWords; t++) rows.push(0)
      }
    }
  }
  if (!positions.size) rows.length = 0

  function forecast(out: Float64Array) {
    if (!out.length) return
    // Construction, an acquisition or an earlier real draw may invalidate
    // the quote. Validate before touching the borrower's account or book.
    const apply: CargoForecast = (b, f, name, x, i, materials) => {
      const at = positions.get(x)
      const bank = f.bank
      const p = b.plant
      if (at === undefined || out[at + 30] !== 1 || !bank || !p) return false
      const id = out[at + 5]
      const base = header + id * bankWords
      const s = b.enterpriseStock
      if (
        banks.get(bank) !== id || b.businesses?.[name] !== x || x.state === '閉鎖' ||
        bank.equity !== out[base + 4] || bank.rate !== out[base + 5] ||
        bank.stress !== out[base + 6] || +bank.crisis !== out[base + 7] ||
        i !== out[at + 6] || (p.inquiries?.[i] ?? 0) !== out[at + 14] ||
        (b.supplyOrders?.[i] ?? 0) !== out[at + 15] ||
        (x.turnoverTrend ?? 0) !== out[at + 16] || x.profit !== out[at + 17] ||
        (x.earningsTrend ?? 0) !== out[at + 18] || x.losses !== out[at + 19] ||
        (x.delinquent ?? 0) !== out[at + 20] || +!!x.badDebt !== out[at + 21] ||
        +!!splitGoods(b, name) !== out[at + 22] || (x.arrears ?? 0) !== out[at + 23] ||
        (x.customerFunds ?? 0) !== out[at + 24] || (x.advanced ?? 0) !== out[at + 25] ||
        +!!b.blockade !== out[at + 29] || p.price[i] !== out[at + 31] ||
        materials !== out[at + 32] || x.reserves !== out[at + 33] ||
        (s?.quantity[i] ?? 0) !== out[at + 38] || (x.payroll ?? 0) !== out[at + 39] ||
        (s?.aboard?.[i] ?? 0) !== out[at + 40] || (s?.transit?.[i] ?? 0) !== out[at + 41] ||
        (out[at + 9] && p.productionCost?.[i] !== out[at + 42]) || p.stock[i] !== out[at + 43]
      ) return false
      const old = cargoLoan(bank, b, name)
      if (
        (old?.missed ?? 0) !== out[at + 26] ||
        +(bank.crisis && delinquent(bank, b, name)) !== out[at + 27] ||
        (old?.balance ?? -1) !== out[at + 28]
      ) return false
      const paid = out[at + 34], amount = out[at + 35], shortage = !!out[at + 36]
      // An excess-principal repayment normally leaves no headroom on
      // this line. Requote if cancellation could round into a tiny draw.
      if (paid && (amount || (!out[at + 37] && shortage))) return false
      if (!paid && !old?.missed && !b.blockade) {
        const room = Math.min(lendingRoom(f), 0.25 * bank.equity) * (1 - bank.stress)
        const previous = out[at + 37]
        if (room !== previous && (room < amount || previous <= amount || shortage)) return false
      }
      out[at + 30] = 0
      postCargoAdvance(b, f, name, x, old, paid, shortage, amount)
      return true
    }
    for (const review of reviews) if (review) review.accounts.cargo = apply
  }
  return { rows, forecast }
}
