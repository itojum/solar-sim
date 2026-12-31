import { setLoanNumber, setLoanBalance, loanNumber, loanBalance } from './loanLedger'
import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { YEAR, resources } from './core'
import { cargoContext, type Bank } from './credit'
import { cargoMonths } from './exports'
import { factoryFor } from './factories'
import { processRecipe } from './products'
import { minimumStock } from './regionalProduction'
import type { Base, Business, Faction, World } from './types'

type Request = {
  b: Base
  bank: Bank
  name: string
  x: Business
  old?: Bank['book'][number]
  at: number
}

const header = 5
const bankWords = 12

// Each named factory owns one product and one cargo credit line. Keep the
// payment map's iteration order, even for interleaved sites at one bank.
export function cargoFunds(w: World, sites: Base[]) {
  const { plan, audit, cargoLoan, splitGoods, delinquent } = cargoContext(w)
  const banks = new Map<Bank, Faction>()
  const ids = new Map<Bank, number>()
  for (const b of sites) {
    if (!plan.has(b) || !b.plant || b.blockade || b.unmanned) continue
    const f = w.factions[b.ownerId]
    if (f.bank && !banks.has(f.bank)) {
      ids.set(f.bank, banks.size)
      banks.set(f.bank, f)
    }
  }
  const rows = [
    banks.size,
    YEAR,
    minimumStock,
    cargoMonths,
    +!!audit?.unrestricted,
  ]
  for (const [bank, f] of banks) {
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
  const positions = new Map<Business, { reserves: number; advanced: number }>()
  const requests: Request[] = []
  for (const b of sites) {
    const port = plan.get(b),
      p = b.plant
    if (!port || !p || b.blockade || b.unmanned) continue
    const bank = w.factions[b.ownerId].bank
    if (!bank) continue
    for (const [i, r] of port) {
      const name = factoryFor(i)
      if (!name) continue
      const x = b.businesses?.[name]
      if (
        !x ||
        !x.rate ||
        (jobFields.state(x) !== '稼働' && jobFields.state(x) !== '減産') ||
        b.enterpriseStock?.paid?.[i]
      )
        continue
      const old = cargoLoan(bank, b, name)
      const recipe = processRecipe(b, i)
      const at = rows.length
      requests.push({ b, bank, name, x, old, at })
      positions.set(x, { reserves: at + 27, advanced: at + 28 })
      rows.push(
        ids.get(bank)!,
        i,
        +!!r.waiting,
        r.days,
        r.afloat,
        r.ordered,
        r.price,
        r.deposit ?? 0,
        b.enterpriseStock?.aboard?.[i] ?? 0,
        b.enterpriseStock?.transit?.[i] ?? 0,
        p.stock[i],
        b.enterpriseStock?.quantity?.[i] ?? 0,
        p.inquiries?.[i] ?? 0,
        b.supplyOrders?.[i] ?? 0,
        p.price[i],
        p.productionCost?.[i] ?? Infinity,
        p.made[i],
        branchFacts.turnoverTrend(x) ?? 0,
        branchFacts.profit(x),
        branchFacts.earningsTrend(x) ?? 0,
        branchFacts.losses(x),
        x.delinquent ?? 0,
        +!!x.badDebt,
        +!!splitGoods(b, name),
        jobFields.payroll(x) ?? 0,
        x.arrears ?? 0,
        x.customerFunds ?? 0,
        x.reserves,
        x.advanced ?? 0,
        loanNumber(old, 'missed') ?? 0,
        +(bank.crisis && delinquent(bank, b, name)),
        loanBalance(old) ?? 0,
        loanNumber(old, 'rate') ?? 0,
        recipe.length,
        0,
        0,
        0,
        0,
        +!!old,
      )
      for (const [j, n] of recipe) {
        const resource = resources[j]
        rows.push(
          n,
          p.price[j],
          j < 5 ? b.stock[resource] : p.stock[j],
          j < 5 ? b.reserves[resource] : 0,
        )
      }
    }
  }
  if (!requests.length) rows.length = 0

  const limits = new Map<Base, number>()
  function post(data: Float64Array) {
    if (!requests.length) return
    // The first request of the next site at this bank carries the balance
    // after this site, even if some intervening sites have no cargo orders.
    const next = new Map<Bank, number>()
    let cursor = requests.length
    for (let i = sites.length - 1; i >= 0; i--) {
      const b = sites[i]
      const bank = w.factions[b.ownerId].bank
      if (!bank) continue
      const limit = next.get(bank)
      if (limit !== undefined) limits.set(b, limit)
      while (cursor && requests[cursor - 1].b === b)
        next.set(bank, data[requests[--cursor].at])
    }
    let k = header
    for (const [bank, f] of banks) {
      bank.cash = data[k]
      bank.loans = data[k + 2]
      if (data[k + 11]) {
        bank.funding = data[k + 3]
        f.budget!.finance!.cash = data[k + 8]
      }
      k += bankWords
    }
    for (const { b, bank, name, x, old, at } of requests) {
      if (!data[at + 34]) continue
      const paid = data[at + 35],
        amount = data[at + 37],
        balance = data[at + 31],
        rate = data[at + 32]
      if (old) {
        setLoanBalance(old, balance)
        if (paid) audit?.settle(old, paid, false)
      }
      if (data[at + 36]) audit?.shortage(b, name)
      if (amount > 0) {
        const loan = old ?? {
          name,
          base: b.id,
          principal: balance,
          balance,
          rate,
          missed: 0,
          stake: 0,
          age: 0,
          cargo: true,
        }
        if (old) {
          setLoanNumber(old, 'principal', balance)
          setLoanNumber(old, 'rate', rate)
        } else bank.book.push(loan)
        audit?.draw(loan, b, name, amount, plan.get(b))
      }
      x.reserves = data[at + 27]
      x.advanced = data[at + 28] || undefined
    }
  }
  return { rows, positions, post, limits }
}
