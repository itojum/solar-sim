import type { Base } from './types'
import { clamp } from './core'
import { livingGoods } from './households'

// Descriptive index only. Each constituent already affects the economy,
// so feeding this aggregate into growth or unrest would double count it.
export function livingStandard(bases: Base[]) {
  let residents = 0,
    essentials = 0,
    goods = 0,
    demand = 0,
    covered = 0,
    city = 0,
    tech = 0,
    service = 0,
    housing = 0,
    income = 0,
    equipment = 0
  for (const b of bases) {
    const n = b.population
    if (b.unmanned || b.status === 'abandoned' || !(n > 0)) continue
    residents += n
    const l = b.labor
    // Household earning power is net real pay per participant. Use the
    // original basket weights until the first payroll has been settled.
    if (b.households) income += n * b.households.income
    else if (l && l.force) {
      const net =
        (l.payroll - l.incomeTax - (b.insurance?.premiums ?? 0)) /
        Math.max(1, l.contractedWorkers ?? l.paidWorkers ?? l.employed)
      income += n * clamp(((1 - l.unemployment) * net) / l.reference, 1)
    } else
      income +=
        n *
        (0.5 * clamp(b.basicCoverage ?? 1, 1) +
          0.25 * clamp(b.welfare ?? b.plant?.welfare ?? 1, 1) +
          0.25 * clamp(b.capacity / (n + (b.visitors ?? 0)), 1))

    essentials +=
      n * (b.households?.realized ?? 1) * clamp(b.basicCoverage ?? 1, 1)
    goods +=
      n *
      livingGoods(
        b.welfare ?? b.plant?.welfare ?? 1,
        b.households?.serviceCoverage,
      )
    const target = b.households?.aspirations
    if (target && b.households?.serviceCoverage != null) {
      covered += n
      demand += target.factor * n
      city += target.urban * n
      tech += target.technology * n
      service += b.households.serviceCoverage * n
    }
    housing += n * clamp(b.capacity / (n + (b.visitors ?? 0)), 1)
    equipment += n * clamp((1 - b.damage) * (b.maintenancePaid ?? 1), 1)
  }
  if (!residents) return
  return {
    needs: covered
      ? {
          factor: demand / covered,
          urban: city / covered,
          technology: tech / covered,
          service: service / covered,
        }
      : undefined,
    score:
      (35 * essentials +
        25 * goods +
        10 * housing +
        10 * equipment +
        20 * income) /
      residents,
    income: income / residents,
    essential: essentials / residents,
    goods: goods / residents,
    housing: housing / residents,
    equipment: equipment / residents,
  }
}
