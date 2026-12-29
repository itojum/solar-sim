import type { prepareRepayments } from './creditWasm'
import type { World, Base, Business } from './types'
import type { Bank } from './credit'
import type { Lot, Workshop } from './plots'
import { postCash, unencumbered } from './branchCash'
import { YEAR } from './core'

type Loan = Bank['book'][number]

// The only unsecured need is a gap in the next production cycle. A first
// closing and genuine receipts are required, not a forecast or a subsidy.
export function operatingGap(p: Workshop, l: Lot) {
  const e = l.employer!
  if (
    l.stopped ||
    l.operating ||
    e.state === '閉鎖' ||
    e.badDebt ||
    (e.delinquent ?? 0) >= 3 ||
    !(l.sales > 0 && l.result > 0)
  )
    return 0
  const inputs = p.accounts?.[l.owner]?.inputCost ?? 0
  const payroll = e.payroll ?? 0
  const bills = Math.max(inputs + payroll, l.sales - l.result, 0)
  const inventory = Math.max(0, e.stockChange ?? 0)
  const need = bills + inventory + (e.arrears ?? 0) - e.reserves
  // Do not advance more than a quarter's sustainable net cash flow.
  return Math.min(need, 0.4 * l.sales, 3 * l.result)
}

function collect(x: Business, p: Workshop, l: Lot, amount: number) {
  const e = l.employer ?? (!l.owner && p.lots.length === 1 ? x : undefined)
  if (!e || e.arrears || e.wageClaim) return 0
  const paid = Math.min(
    amount,
    Math.max(0, e.reserves - (e.payroll ?? 0)),
    unencumbered(x, p),
  )
  postCash(x, -paid, l)
  return paid
}

export function serviceOperator(
  w: World,
  bank: Bank,
  loan: Loan,
  payments?: ReturnType<typeof prepareRepayments>,
) {
  const id = loan.operator!
  const b = w.bases[loan.base],
    x = b?.businesses?.[id.activity],
    p = b?.plots?.[id.activity]
  const l = !id.closed && p?.lots.find((t) => t.owner === id.owner)
  if (!x || !p || !l || !l.operating) {
    bank.writeOff += loan.balance
    loan.balance = 0
    return
  }
  const f = w.companies?.[id.owner]
  if (payments) {
    const e = l.employer ?? (!l.owner && p.lots.length === 1 ? x : undefined)
    const r = payments.facility(
      loan,
      e && !e.arrears && !e.wageClaim ? e.reserves - (e.payroll ?? 0) : 0,
      unencumbered(x, p),
    )
    if (e && !e.arrears && !e.wageClaim) postCash(x, -r[1], l)
    if (f) f.interest = (f.interest ?? 0) + r[2]
    bank.cash += r[1]
    loan.balance = r[0]
    loan.overdue = r[4]
    loan.missed = r[5]
  } else {
    const interest = (loan.balance * loan.rate * 90) / YEAR
    const due = Math.min(loan.balance, loan.principal / 4 + (loan.overdue ?? 0))
    const paid = collect(x, p, l, due + interest)
    const charge = Math.min(paid, interest)
    const principal = Math.min(due, paid - charge)
    if (f) f.interest = (f.interest ?? 0) + charge
    bank.cash += paid
    loan.balance -= principal
    loan.overdue = Math.max(0, due - principal)
    loan.missed = paid + 1e-9 < due + interest ? loan.missed + 1 : 0
  }
  l.operating.balance = loan.balance
  l.operating.missed = loan.missed
  if (loan.missed >= 4) {
    const r = f?.branches.find((t) => t.base === b.id && t.name === id.activity)
    if (r) r.defaulted = loan.balance
    else {
      bank.writeOff += loan.balance
      if (l.employer) l.employer.badDebt = loan.balance
      loan.balance = 0
    }
  }
  if (loan.balance < 1e-9) {
    bank.writeOff += Math.max(0, loan.balance)
    loan.balance = 0
    l.operating = undefined
  }
  if (l.employer) l.employer.advanced = loan.balance || undefined
}

// The former owner remains liable on exit. Cash already in this operator's
// ledger pays first. The remainder is settled from its own buyback only.
export function exitOperator(
  w: World,
  b: Base,
  name: string,
  p: Workshop,
  l: Lot,
  proceeds: number,
) {
  const state = l.operating
  if (!state) return proceeds
  let f = w.factions[state.lender]
  while (f.mergedInto && !f.bank?.book.length) f = w.factions[f.mergedInto]
  const bank = f.bank!
  const loan = bank.book.find(
    (t) =>
      t.operator?.owner === l.owner &&
      !t.operator.closed &&
      t.base === b.id &&
      t.operator.activity === name,
  )
  if (!loan) return proceeds
  const x = b.businesses?.[name]
  const local = x ? collect(x, p, l, loan.balance) : 0
  const sale = Math.min(proceeds, loan.balance - local)
  bank.cash += local + sale
  bank.loans -= local + sale
  loan.balance -= local + sale
  loan.operator!.closed = true
  return proceeds - sale
}
