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

// These contracts have the same opening fields. Reserve their optional
// positions before the first repayment so ordinary changes to a balance
// or a payment schedule do not reshape a bank's book. JSON omits unused
// positions. Shareholder and payroll loans follow separate field orders.
export function newLoan(
  name: string,
  base: string,
  amount: number,
  rate: number,
  terms: Terms,
): Loan {
  return {
    name,
    base,
    principal: amount,
    balance: amount,
    rate,
    missed: 0,
    stake: 0,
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
  }
}
