import { loanNumber, setLoanNumber, loanBalance, setLoanBalance } from './loanLedger'
import type { prepareRepayments } from './creditWasm'
import type { BranchRight } from './companies'
import type { World } from './types'
import type { Bank } from './credit'

// The loan book owns principal. This mirror is also the local payment order
// so monthly closings need no bank-wide scan and no shared object identity.
export type FacilityLoan = {
  lender: string
  balance: number
  next: number
  held: number
  missed: number
}

// The site has actually paid this amount. Keep debt service first, then
// one period of payroll for the branch's own operating losses.
export function remitBranch(r: BranchRight, paid: number, buffer: number) {
  const loan = r.finance
  if (loan && paid > 0) {
    const reserve = Math.min(paid, Math.max(0, loan.next - loan.held))
    loan.held += reserve
    paid -= reserve
  }
  const retained = r.working ?? 0
  const next = Math.max(0, Math.min(buffer, retained + paid))
  if (next !== retained) r.working = next
  return paid + retained - next
}

type Loan = Bank['book'][number]
export function collectBranch(
  w: World,
  bank: Bank,
  l: Loan,
  quarter: number,
  payments?: ReturnType<typeof prepareRepayments>,
) {
  const id = l.branch!
  const f = w.companies?.[id.owner]
  const r =
    !id.closed &&
    f?.branches.find((t) => t.base === l.base && t.name === id.activity)
  if (!r || !r.finance || !f) {
    bank.writeOff += loanBalance(l)
    setLoanBalance(l, 0)
    return
  }
  const a = r.finance
  if (payments) {
    const row = payments.facility(l, a.held)
    a.held = row[6]
    bank.cash += row[1]
    f.interest = (f.interest ?? 0) + row[2]
    setLoanBalance(l, a.balance = row[0])
    l.overdue = row[4]
    setLoanNumber(l, 'missed', a.missed = row[5])
    a.next = row[7]
  } else {
    const interest = loanBalance(l) * loanNumber(l, 'rate') * quarter
    const due = Math.min(loanBalance(l), loanNumber(l, 'principal') / l.term! + (l.overdue ?? 0))
    const charge = Math.min(a.held, interest)
    const principal = Math.min(due, a.held - charge)
    a.held -= charge + principal
    bank.cash += charge + principal
    f.interest = (f.interest ?? 0) + charge
    setLoanBalance(l, loanBalance(l) - principal)
    l.overdue = due - principal
    setLoanNumber(l, 'missed', charge + 1e-9 < interest || l.overdue > 1e-9 ? loanNumber(l, 'missed') + 1 : 0)
    a.missed = loanNumber(l, 'missed')
    a.balance = loanBalance(l)
    a.next =
      Math.min(loanBalance(l), loanNumber(l, 'principal') / l.term! + l.overdue) +
      loanBalance(l) * loanNumber(l, 'rate') * quarter
  }
  // The monthly exit will sweep any sale proceeds before the final write-off.
  if (loanNumber(l, 'missed') >= 4) r.defaulted = loanBalance(l)
  if (!loanBalance(l)) {
    f.cash += Math.max(0, a.held)
    delete r.finance
  }
}

// The lender has first claim on the branch's own proceeds. Any remaining
// shortfall hits bank equity at its next closing, never a new tenant.
export function releaseBranch(
  w: World,
  owner: string,
  r: BranchRight,
  proceeds: number,
) {
  let cash = proceeds + (r.working ?? 0)
  const a = r.finance
  if (!a) return cash
  cash += a.held
  let lender = w.factions[a.lender]
  // Between formal succession and the next banking quarter the original
  // creditor can still have a book, including the outlet's contract.
  while (lender.mergedInto && !lender.bank?.book.length)
    lender = w.factions[lender.mergedInto]
  const bank = lender.bank!
  const l = bank.book.find(
    (t) =>
      t.branch?.owner === owner &&
      !t.branch.closed &&
      t.base === r.base &&
      t.branch.activity === r.name,
  )
  if (l) {
    const paid = Math.min(loanBalance(l), cash)
    setLoanBalance(l, loanBalance(l) - paid)
    l.branch!.closed = true
    bank.loans -= paid
    bank.cash += paid
    cash -= paid
  }
  return cash
}
