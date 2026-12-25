import { clamp } from './core'
import type { Base, Faction } from './types'

// Effective population coverage, fraction of the essential treatment bundle
// guaranteed to each enrollee and contribution as a fraction of gross pay.
// Money fields are actual receipts and payments in the last 30-day period.
export type Insurance = {
  coverage: number
  benefit: number
  rate: number
  premiums: number
  payouts: number
}

export function initialInsurance(f: Faction): Insurance {
  return {
    coverage: 0.62 + 0.0028 * f.values.autonomy,
    benefit: 0.76 - 0.0017 * f.values.military,
    rate: 0.043,
    premiums: 0,
    payouts: 0,
  }
}

export function openInsurance(b: Base, f: Faction) {
  const policy = f.insurance ?? initialInsurance(f)
  b.insurance = { ...policy, premiums: 0, payouts: 0 }
}

export function insuredShare(b: Base) {
  return b.insurance ? b.insurance.coverage * b.insurance.benefit : 0
}

// The current closing is binding. Only the following period changes terms.
// Use the same pass that totals wages to estimate pressure from eligible homes.
export function renewInsurance(
  f: Faction,
  pressure: number,
  wages: number,
  premiums: number,
  payouts: number,
) {
  const old = f.insurance ?? initialInsurance(f)
  const t = f.budget!
  const strain = clamp(
    (t.debt / Math.max(1, t.trend) - 0.75) * 0.65 +
      (t.stress ? 0.45 : 0) +
      (Math.max(0, -t.balance) / Math.max(1, t.trend)) * 2,
    1,
  )
  const coverage = clamp(
    0.69 + f.values.autonomy * 0.0024 + pressure * 0.24 - strain * 0.22,
    1,
    0.35,
  )
  const benefit = clamp(
    0.84 - f.values.military * 0.0015 + pressure * 0.17 - strain * 0.32,
    0.96,
    0.28,
  )
  // Pooling also finances non-workers. Residual costs come from general revenue.
  const rate = clamp(
    (payouts / Math.max(1, wages)) * (0.72 + strain * 0.24),
    0.105,
    0.002,
  )
  f.insurance = {
    coverage: old.coverage + 0.025 * (coverage - old.coverage),
    benefit: old.benefit + 0.025 * (benefit - old.benefit),
    rate: old.rate + 0.07 * (rate - old.rate),
    premiums,
    payouts,
  }
}
