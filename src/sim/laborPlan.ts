import type { Business } from './types'

export type LaborReview = { day: number; emergency: boolean }

// Three reviews per year at the starting site count, distributed across 12 closes.
// The undated opening calibration retains the historical per-review rate.
export function mobilityRate(redundant: number, planned: boolean) {
  return planned
    ? (0.024 + 0.096 * redundant) / 12
    : 0.008 + 0.032 * redundant
}

// A negative quota asks the auction to set this quarter's hiring budget.
export function preparePlan(x: Business, review?: LaborReview) {
  if (!review || x.state === '閉鎖') {
    x.laborPlan = undefined
    return
  }
  const { day, emergency } = review
  const plan = (x.laborPlan ??= {
    hiringDay: day,
    remaining: -1,
    wageDay: day,
    hourly: 0,
  })
  if (day - plan.hiringDay >= 90 || emergency) {
    plan.hiringDay = day
    plan.remaining = -1
  }
  if (day - plan.wageDay >= 180) plan.hourly = 0
}

export function finishPlan(
  x: Business,
  day: number,
  offer: number,
  hours: number,
  quota: number,
) {
  const plan = x.laborPlan
  if (!plan) return
  if (!plan.hourly && hours && offer) {
    plan.wageDay = day
    plan.hourly = offer / hours
  }
  plan.remaining = Math.max(0, quota - x.hired!)
}
