import * as jobFields from './workplaceColumns'
import { laborEfficiencyAt } from './staffingFactor'
import data from '../data/economy.json'
import { miningFacilities } from './mining'
import type { Base } from './types'

// The first five equipment slots make the five resources, one each. All other
// goods come from the single-product plants listed in factories.ts.
const civilian = Object.values(data.resources).map(
  (resource) => resource.facility,
)
const catalogue: Record<string, readonly number[]> = {}
for (let i = 0; i < civilian.length; i++) {
  catalogue[civilian[i]] = [i]
  catalogue[miningFacilities[i]] = i === 3 ? [] : [i]
}
const empty: readonly number[] = []
export function basicItems(name: string): readonly number[] {
  return catalogue[name] ?? empty
}
export function basicName(b: Base, i: number): string | undefined {
  return (b.unmanned ? miningFacilities : civilian)[i]
}

// Operating schedule only. Damage and weather apply to physical throughput
// separately, so a damaged plant is never penalized twice.
export function basicRate(b: Base, i: number) {
  if (
    i < 0 ||
    i >= civilian.length ||
    b.status === 'abandoned' ||
    (i === 3 && b.unmanned)
  )
    return 0
  const facility = b.facilities[i]
  if (!facility?.level || facility.type !== basicName(b, i)) return 0
  const shop = b.businesses?.[facility.type]
  if (!shop) return 1
  const jobs = jobFields.workplaceRow(shop)
  if (jobs) {
    const state = jobs.columns.state[jobs.id]
    if (state === jobFields.pausedState || state === jobFields.closedState) return 0
  } else if (shop.state === '休止' || shop.state === '閉鎖') return 0
  return (
    Math.min(1, Math.max(0, shop.rate)) *
    laborEfficiencyAt(b, facility.type, shop, jobs) *
    (b.plots?.[facility.type]?.active ?? 1)
  )
}

// Public works enlarge a site by the same share as an owner's extension does,
// in equipment and in jobs. Cities are laid out at grade 3, colonies at 1.
// People read that opening size as Lv.1.
export const extension = 0.05
const opening = (b: Base) => (b.kind === 'city' ? 3 : 1)
export const publicLevel = (b: Base, grade: number) => grade - opening(b) + 1
export const siteScale = (b: Base, i: number) =>
  1 + extension * ((b.facilities[i]?.level ?? 0) - opening(b))
