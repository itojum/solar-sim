import * as jobFields from './workplaceColumns'
import type { Base, Business, World } from './types'
import type { Lot } from './plots'

const unit = (x: number) => Math.min(1, Math.max(0, x))

// Relative counts, normalized when the five groups are combined. No draws
// or saved preferences. Only vacancies within the same workplace compete.
export function applicantMix(w: World, b: Base, x: Business) {
  const inflation = w.factions[b.ownerId]?.budget?.finance?.inflation ?? 0.02
  const stress = unit(((b.labor?.unemployment ?? 0.05) - 0.05) / 0.15)
  const expansion = unit(((b.labor?.vacancyRate ?? 0) - 0.05) / 0.15)
  const comfort = unit(((b.welfare ?? 0.8) - 0.8) / 0.2)
  return [
    35 + 15 * unit((inflation - 0.02) / 0.1) + 5 * expansion,
    25 + 20 * stress + (x.arrears ? 10 : 0),
    15 + 15 * expansion,
    10 + 5 * comfort,
    15 + 5 * comfort + 5 * unit(((jobFields.hours(x) ?? 40) - 40) / 4),
  ]
}

export function hiringCapacity(l: Lot) {
  return l.stopped
    ? 0
    : (l.weight ?? l.units) * Math.max(0, 3 - (l.employer?.delinquent ?? 0))
}

// Use information available before setting this closing's payroll. Common
// wages and hours cannot distinguish employers within one occupation.
function appeal(w: World, l: Lot, retained: number) {
  const f = w.companies?.[l.owner]
  const e = l.employer!
  const values = f?.values
  const bonus =
    e.payroll && !e.arrears ? unit((l.premium ?? 0) / (0.08 * e.payroll)) : 0
  const paid =
    e.arrears || f?.overdue || f?.defaulted
      ? 0
      : e.payroll
        ? unit(e.reserves / (2 * e.payroll))
        : 0.5
  const equipment = unit((l.equipment?.lines ?? 0) / Math.max(1, l.units))
  // A thinly staffed shift has less cover for leave. A new employer
  // without a prior roster starts neutral rather than at zero.
  const staff = jobFields.workers(e)
  const cover =
    retained && staff
      ? unit((5 * staff) / (retained * (l.weight ?? l.units)))
      : 0.5
  return [
    0.75 * bonus + 0.25 * ((values?.sharing ?? 50) / 100),
    paid,
    0.5 * ((values?.expansion ?? 50) / 100) + 0.5 * equipment,
    ((values?.publicGood ?? 50) + (f?.trust?.score ?? 50)) / 200,
    cover,
  ]
}

// Normalize within each group before combining so no group gains extra
// applicants just because every employer scores well on its criterion.
export function applicantShares(
  w: World,
  b: Base,
  x: Business,
  lots: Lot[],
  retained: number,
) {
  const groups = applicantMix(w, b, x)
  const size = groups.reduce((sum, n) => sum + n, 0)
  const offers = lots.map((l) => {
    const capacity = hiringCapacity(l)
    return appeal(w, l, retained).map(
      (score) => capacity * (0.75 + 0.5 * score),
    )
  })
  const shares = lots.map(() => 0)
  for (const [i, count] of groups.entries()) {
    let total = 0
    for (const offer of offers) total += offer[i]
    if (!total) continue
    for (let j = 0; j < lots.length; j++)
      shares[j] += (count / size) * (offers[j][i] / total)
  }
  return shares
}
