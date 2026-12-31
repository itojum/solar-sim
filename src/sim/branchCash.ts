import * as jobFields from './workplaceColumns'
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

// Customer deposits and advances on shared cargo cannot pay an operator's
// bill, even if the firm's subledger has enough to cover it.
export function unencumbered(x: Business, p?: Workshop) {
  return Math.max(
    0,
    x.reserves -
      (x.customerFunds ?? 0) -
      (x.merchantDue ?? 0) -
      Math.max(x.advanced ?? 0, x.float ?? 0) -
      (p?.sharedBridge ?? 0),
  )
}

export function availableCash(x: Business, l: Operator, p?: Workshop) {
  if (!l.employer) return Math.max(0, investable(x) - (p?.sharedBridge ?? 0))
  return Math.min(unencumbered(x, p), investable(l.employer))
}

export function cooperativeOwner(p?: Workshop) {
  if (p && p.item >= -1) return p.lots.find((l) => !l.owner)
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
  jobFields.setWorkers(x, (jobFields.workers(x) ?? 0) + (jobFields.workers(e) ?? 0))
  x.payroll = (x.payroll ?? 0) + (e.payroll ?? 0)
  x.arrears = (x.arrears ?? 0) + (e.arrears ?? 0)
  if (e.arrears) x.delinquent = Math.max(x.delinquent ?? 0, e.delinquent ?? 0)
}
