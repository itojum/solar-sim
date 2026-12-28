import type { Company } from './companies'

// Shared upper bound for proposals. A caller must recheck before settlement.
// A quote never grants ownership, votes, or access to a port.
export function companyBudget(f: Company) {
  if (
    f.closed ||
    f.overdue ||
    f.defaulted ||
    !f.branches.length ||
    f.branches.some((r) => r.losses)
  )
    return 0
  return Math.max(0, f.cash - f.capital * 0.25 - (f.debt ?? 0))
}
