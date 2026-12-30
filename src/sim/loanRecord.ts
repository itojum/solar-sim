import type { Bank } from './credit'

type Loan = Bank['book'][number]
type Terms = Pick<
  Loan,
  | 'branch'
  | 'operator'
  | 'company'
  | 'cargo'
  | 'home'
  | 'bridge'
  | 'term'
  | 'pit'
  | 'merchant'
>

// Payroll, investment and cargo loans all pass through the same bank
// review. Reserve all optional slots before the first payment. Only
// populated fields are written to the save.
export function newLoan(
  name: string,
  base: string,
  amount: number,
  rate: number,
  terms: Terms,
): Loan {
  const line: { [K in keyof Required<Loan>]: Loan[K] } = {
    name,
    base,
    principal: amount,
    balance: amount,
    rate,
    missed: 0,
    stake: NaN,
    age: 0,
    operator: terms.operator,
    branch: terms.branch,
    company: terms.company,
    cargo: terms.cargo,
    bridge: terms.bridge,
    home: terms.home,
    merchant: terms.merchant,
    imports: undefined,
    term: terms.term,
    pit: terms.pit,
    overdue: undefined,
    foreign: undefined,
    site: undefined,
    participants: undefined,
    group: undefined,
    graceUsed: undefined,
    refinanced: undefined,
  }
  line.stake = 0
  return line
}

export function restoreLoan(x: Loan) {
  return Object.assign(newLoan(x.name, x.base, x.principal, x.rate, x), x)
}
