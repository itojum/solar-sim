import type { Business } from './types'
import type { Lot, Workshop } from './plots'
import { investable } from './investmentCash'

type Operator = Lot & { employer?: Business }

// Employer reserves are contained in the facility balance. An identifiable
// transfer must affect both of them by exactly the same amount.
export function postCash(x: Business, amount: number, owner?: Operator) {
  x.reserves += amount
  if (owner?.employer) owner.employer.reserves += amount
}

export function availableCash(x: Business, l: Operator) {
  if (!l.employer) return investable(x)
  // The same collateral can never be pledged to two operators. Site-wide
  // third-party claims stay locked even when this employer is solvent.
  const free = Math.max(
    0,
    x.reserves -
      (x.customerFunds ?? 0) -
      (x.merchantDue ?? 0) -
      Math.max(x.advanced ?? 0, x.float ?? 0),
  )
  return Math.min(free, investable(l.employer))
}

export function cooperativeOwner(p?: Workshop) {
  if (p?.item === -1) return p.lots.find((l) => !l.owner)
}

// On full withdrawal the cooperative inherits the branch's contracts. Its
// remaining balances are already present in the facility, so don't repost.
export function inheritBranch(p: Workshop, l: Operator) {
  if (!l.employer) return
  const coop: Operator | undefined = cooperativeOwner(p)
  const x = coop?.employer
  if (!x) return
  const e = l.employer
  x.reserves += e.reserves
  x.workers = (x.workers ?? 0) + (e.workers ?? 0)
  x.payroll = (x.payroll ?? 0) + (e.payroll ?? 0)
  x.arrears = (x.arrears ?? 0) + (e.arrears ?? 0)
  if (e.arrears) x.delinquent = Math.max(x.delinquent ?? 0, e.delinquent ?? 0)
}
