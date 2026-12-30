import { trainingThresholds } from '../data/technology'
import type { engine } from '../wasm/engine'
import { campusWords, postCampus, writeCampus } from './academyClose'
import { appendSpecialists } from './migrationSkills'
import type { Base, Business, World } from './types'

// Each region writes its thresholds only once. In the worst case every
// site is an independent market and every business has specialists.
const header = 1 + trainingThresholds.length
const link = 7
export function academyWords(sites: number, shops: number) {
  return (header + link + campusWords) * sites + shops
}

export function prepareAcademy(
  w: World, sites: Base[], eligible: (b: Base) => boolean,
  monthly: NonNullable<typeof engine>['production'],
) {
  const shops: Business[] = []
  const campuses = new Map<Base, { site: number; start: number; first: number; count: number }>()
  let cursor = header
  for (let site = 0; site < sites.length; site++) {
    const b = sites[site]
    if (!b.academy?.active || !b.plant || !eligible(b) ||
        !b.businesses?.研究所 || !b.businesses.大学) continue
    const first = shops.length
    appendSpecialists(shops, b)
    const count = shops.length - first
    campuses.set(b, { site, start: cursor, first, count })
    cursor += link + campusWords + count
  }
  if (!campuses.size) return
  const data = monthly.allocate(cursor)
  data[0] = trainingThresholds.length
  data.set(trainingThresholds, 1)
  for (const [b, { site, start, first, count }] of campuses) {
    data[start] = site
    writeCampus(data, start + link, w, b, shops, first, count)
  }
  return {
    data,
    post(b: Base) {
      const plan = campuses.get(b), p = b.plant
      if (!plan || !p || !b.academy?.active) return false
      const { start, first } = plan, at = start + link
      // If an earlier project, repair or recycling posting changed the
      // resources available to this campus, settle it on the live TS books.
      if (b.stock.energy !== data[start + 1] ||
          p.stock[2] !== data[start + 1] || p.used[2] !== data[start + 2] ||
          p.inputs[2] !== data[start + 3] || p.stock[24] !== data[start + 4] ||
          p.used[24] !== data[start + 5] || p.inputs[24] !== data[start + 6] ||
          p.price[2] !== data[at + 19] || p.price[24] !== data[at + 23] ||
          b.damage !== data[at + 10] || b.academy.allowance !== data[at + 4] ||
          (b.businesses!.研究所.payroll ?? 0) !== data[at + 30] ||
          (b.businesses!.大学.payroll ?? 0) !== data[at + 41])
        return false
      postCampus(data, at, b, shops, first)
      return true
    },
  }
}
