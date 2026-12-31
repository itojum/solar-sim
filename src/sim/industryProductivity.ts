import * as jobFields from './workplaceColumns'
import {
  industryNames,
  productIndustry,
  serviceIndustry,
} from '../data/industries'
import { START_DAY, YEAR } from './core'
import { factoryItems } from './factories'
import { services } from './services'
import type { World } from './types'

const staffGroups = new Map<string, number>([
  ['造船所', 3],
  ['商社', 5],
  ['オフィス', 5],
  ['大学', 8],
  ['研究所', 8],
])
for (const [i, name] of services.entries())
  staffGroups.set(name, serviceIndustry[i])

// Three additive fields per industry. Never average hourly ratios across
// sites or closings. Preserve gaps in schedules separately from zero hours.
export function productivityClosing(w: World) {
  if (w.accountsDay == null || w.accountsDay <= START_DAY) return
  const values = Array<number>(industryNames.length * 3).fill(0)
  let recorded = false
  for (const id in w.bodyAccounts) {
    const a = w.bodyAccounts[id]
    if (!a.sectors) {
      if (a.real) return
      continue
    }
    recorded = true
    for (let i = 0; i < industryNames.length; i++) {
      values[3 * i] += a.sectors[i] * (w.usdPerCr ?? 1)
    }
  }
  if (!recorded) return
  for (const id in w.bases) {
    const b = w.bases[id]
    if (b.status === 'abandoned') continue
    // Subsistence output is included in agricultural value added. Growers
    // occupy full-time posts outside the paid jobFields.
    values[1] += (b.labor?.growers ?? 0) * 40 * (YEAR / 7)
    for (const name in b.businesses) {
      const x = b.businesses[name]
      const staff = jobFields.workers(x)
      if (!staff) continue
      const sector =
        staffGroups.get(name) ?? productIndustry[factoryItems(name)[0]] ?? 11
      const hours = jobFields.hours(x)
      if (hours == null) values[3 * sector + 2]++
      else values[3 * sector + 1] += staff * hours * (YEAR / 7)
    }
  }
  return values
}

export function productivityRows(values?: number[]) {
  if (values?.length !== industryNames.length * 3) return []
  return industryNames.map((name, i) => {
    const real = values[3 * i]
    const hours = values[3 * i + 1]
    const missing = values[3 * i + 2] > 0
    return {
      name,
      real,
      hours,
      missing,
      perHour: !missing && hours > 0 ? real / hours : null,
    }
  })
}

export function worldProductivity(w: World) {
  return productivityRows(productivityClosing(w))
}
