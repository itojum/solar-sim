import { resources, YEAR } from './core'
import { cargoContext, lendingRoom, postCargoAdvance, type Bank } from './credit'
import { cargoMonths } from './exports'
import { branchWords, firmWords } from './factoryAccounts'
import { regionalBranches } from './firmBranches'
import type { prepareReview } from './monthlyReview'
import { processRecipe } from './products'
import { minimumStock } from './regionalProduction'
import type { Base, Business, Faction, World } from './types'

export type CargoForecast = {
  (b: Base, f: Faction, name: string, x: Business, item: number, materials: number): boolean
  repay?(x: Business, received: number, balance: number, cash: number): number | undefined
}

const header = 7
const bankWords = 12
const rowWords = 42
const maxInputs = 8
export function cargoWords(areas: number, shops: number) {
  return header + bankWords * areas + (rowWords + 3 + 5 * maxInputs) * shops
}

// The sales ledger owns each branch's landed cargo, unsold production,
// payroll and renewed cash. Link to that ledger instead of copying it.
export function prepareCargo(
  w: World,
  markets: Base[],
  reviews: ReturnType<typeof prepareReview>[],
  scratchStart: number,
  output?: Float64Array,
) {
  const { plan, audit, cargoLoan, splitGoods, delinquent } = cargoContext(w)
  // The monthly caller lends the unused tail of its Wasm allocation.
  // Compatibility callers can still receive an ordinary, dense number[].
  const list: number[] | undefined = output ? undefined : []
  const target = output ?? list!
  const banks = new Map<Bank, number>()
  const positions = new Map<Business, number>()
  let tail = 6, cursor = header
  for (let a = 0; a < markets.length; a++) {
    if (!reviews[a]) continue
    const f = w.factions[markets[a].ownerId]
    const bank = f.bank
    if (!bank || banks.has(bank)) continue
    banks.set(bank, banks.size)
    const pool = f.budget?.finance
    target[cursor++] = bank.cash
    target[cursor++] = bank.deposits
    target[cursor++] = bank.loans
    target[cursor++] = bank.funding ?? 0
    target[cursor++] = bank.equity
    target[cursor++] = bank.rate
    target[cursor++] = bank.stress
    target[cursor++] = +bank.crisis
    target[cursor++] = pool?.cash ?? 0
    target[cursor++] = f.budget?.trend ?? 0
    target[cursor++] = +!!pool
    target[cursor++] = 0
  }
  target[0] = banks.size
  target[1] = YEAR
  target[2] = minimumStock
  target[3] = cargoMonths
  target[4] = +!!audit?.unrestricted
  target[5] = target[6] = 0
  for (let a = 0; a < markets.length; a++) {
    const market = markets[a]
    const bank = w.factions[market.ownerId].bank
    const review = reviews[a]
    if (!bank || !review) continue
    const id = banks.get(bank)!
    const { data, start } = review.accounts
    const offset = (data.byteOffset - scratchStart) / 8
    const names = market.factories!
    const register = regionalBranches(market)
    // The first borrower at a shared bank can exhaust its free cash.
    for (let k = data[0] - 1; k >= 0; k--) {
      const at = start + k * firmWords
      const count = data[at + 2]
      if (!count) continue
      const i = data[at]
      const name = names[k]
      const group = register?.[name]
      for (let j = 0; j < count; j++) {
        const site = group?.[j].site ?? market
        const x = group?.[j].shop ?? market.businesses![name]
        const invoice = plan.get(site)?.get(i)
        const inquiries = site.plant?.inquiries?.[i] ?? 0
        const supply = site.supplyOrders?.[i] ?? 0
        const ledger = site.enterpriseStock
        if (!x.advanced && !supply && !inquiries && !invoice?.ordered &&
          !(invoice?.afloat && (ledger?.aboard?.[i] || ledger?.loaded?.[i]))) continue
        const old = cargoLoan(bank, site, name)
        const order = cursor
        cursor += rowWords
        positions.set(x, order)
        target[order] = offset
        target[order + 1] = data.length
        target[order + 2] = at
        target[order + 3] = k
        target[order + 4] = j
        target[order + 5] = id
        target[order + 6] = i
        target[order + 7] = invoice?.days ?? 0
        target[order + 8] = invoice?.afloat ?? 0
        target[order + 9] = invoice?.ordered ?? 0
        target[order + 10] = invoice?.price ?? 0
        target[order + 11] = invoice?.deposit ?? 0
        target[order + 12] = ledger?.aboard?.[i] ?? 0
        target[order + 13] = ledger?.transit?.[i] ?? 0
        target[order + 14] = inquiries
        target[order + 15] = supply
        target[order + 16] = x.turnoverTrend ?? 0
        target[order + 17] = x.profit
        target[order + 18] = x.earningsTrend ?? 0
        target[order + 19] = x.losses
        target[order + 20] = x.delinquent ?? 0
        target[order + 21] = +!!x.badDebt
        target[order + 22] = +!!splitGoods(site, name)
        target[order + 23] = x.arrears ?? 0
        target[order + 24] = x.customerFunds ?? 0
        target[order + 25] = x.advanced ?? 0
        target[order + 26] = old?.missed ?? 0
        target[order + 27] = +(bank.crisis && delinquent(bank, site, name))
        target[order + 28] = old?.balance ?? -1
        target[order + 29] = +!!site.blockade
        // Slots 30..40 are pure outputs guarded by status. Do not zero
        // them every month when reusing an existing Wasm allocation.
        if (list) for (let t = 30; t < 41; t++) list[order + t] = 0
        target[order + 41] = 0
        if (i < 15 || !invoice || !(invoice.ordered > 0)) continue
        const recipe = processRecipe(site, i)
        if (recipe.length > maxInputs) continue
        // Link confirmed bids in place, in the same order as the markets.
        // There is no temporary recipe array or second pass to append it.
        target[tail] = order
        tail = cursor
        target[order + 41] = cursor
        target[cursor++] = 0
        target[cursor++] = data[data[at + 1] + j * branchWords]
        target[cursor++] = recipe.length
        const keys = cursor
        cursor += recipe.length
        for (let t = 0; t < recipe.length; t++) {
          const [key, units] = recipe[t]
          target[keys + t] = key
          target[cursor++] = units
          target[cursor++] = key < 5 ? site.plant!.price[key] : 0
          target[cursor++] = 0
          target[cursor++] = key < 5 ? site.reserves[resources[key]] : 0
        }
      }
    }
  }
  if (!positions.size) cursor = 0
  if (output && cursor > output.length) throw new RangeError('貨物融資の明細枠が不足しています')
  target[5] = cursor
  if (list) list.length = cursor
  const rows = output ? output.subarray(0, cursor) : list!

  function forecast(out: Float64Array) {
    if (!out.length) return
    // Construction, an acquisition or an earlier real draw may invalidate
    // the quote. Validate before touching the borrower's account or book.
    const apply: CargoForecast = (b, f, name, x, i, materials) => {
      const at = positions.get(x)
      const bank = f.bank
      const p = b.plant
      if (at === undefined || !out[at + 30] || out[at + 30] === 4 || !bank || !p) return false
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
        (x.payroll ?? 0) !== out[at + 39] ||
        (s?.aboard?.[i] ?? 0) !== out[at + 12] || (s?.transit?.[i] ?? 0) !== out[at + 13] ||
        (out[at + 9] && p.productionCost?.[i] !== out[at + 40])
      ) return false
      // A change in unpledged surplus does not affect the loan, even if a
      // repair or an incoming delivery changed the warehouse total.
      const orders = out[at + 15] + cargoMonths * out[at + 14]
      if (Math.max(0, Math.min(s?.quantity[i] ?? 0, p.stock[i], orders)) !== out[at + 38])
        return false
      if (out[at + 30] === 2 && !sameInputs(out, at, b, i)) return false
      const old = cargoLoan(bank, b, name)
      if (
        (old?.missed ?? 0) !== out[at + 26] ||
        +(bank.crisis && delinquent(bank, b, name)) !== out[at + 27] ||
        (old?.balance ?? -1) !== out[at + 28]
      ) return false
      if (out[at + 30] === 3) {
        if (x.advanced !== undefined) return false
        out[at + 30] = 0
        return true
      }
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
    apply.repay = (x, received, balance, cash) => {
      const at = positions.get(x)
      if (at === undefined || out[at + 30] !== 4 || received !== out[at + 35] ||
        balance !== out[at + 28] || cash !== out[at + 33] || x.advanced !== out[at + 25]) return
      out[at + 30] = 0
      return out[at + 34]
    }
    for (const review of reviews) if (review) review.accounts.cargo = apply
  }
  return { rows, forecast }
}

// After local jobs have been posted, use the premium tranche only where
// both the manufacturing method and the port's usable lots still agree.
function sameInputs(out: Float64Array, row: number, b: Base, item: number) {
  const start = out[row + 41], ready = out[row + 7]
  const stock = out[row + 38]
  // An academy may have used some spare power. The quote still holds
  // when each input covers the same batch and its limiting term remains.
  let capped = ready < 0 || ready === Math.max(0, out[row + 9] - stock)
  const recipe = processRecipe(b, item)
  const n = out[start + 2]
  if (n !== recipe.length) return false
  const p = b.plant!
  for (let k = 0, at = start + 3 + n; k < n; k++, at += 4) {
    const [key, units] = recipe[k]
    if (key !== out[start + 3 + k] || units !== out[at]) return false
    if (!(units > 0)) continue
    if (p.price[key] !== out[at + 1]) return false
    if (ready < 0) continue
    const resource = resources[key]
    const free = key < 5 ? b.stock[resource] - minimumStock * b.reserves[resource] : p.stock[key]
    const available = Math.max(0, free) / units
    if (!(available >= ready)) return false
    if (available === ready) capped = true
  }
  return capped
}
