import { tightness } from './construction'
import { emergencyReasons } from './rotation'
import { economyTier } from './smallEconomy'
import type { Base } from './types'

export type RegionalHiring = {
  members: Set<Base>
  premium: number
  market?: Base
  essentials?: number
  benchmark?: number
}

// One connected production area, before any of its jobs are settled. Freeze
// last month's signals so a hiring round cannot affect the next site's bid.
export function regionalHiring(
  sites: Base[],
  market: Base,
  day: number,
): RegionalHiring | undefined {
  if (sites.length < 2) return
  let first: Base | undefined, members: Set<Base> | undefined
  let force = 0, jobless = 0, vacancy = 0
  for (const b of sites) {
    const l = b.labor
    if (
      b.kind !== 'colony' || b.unmanned || b.ring || b.status !== 'stable' ||
      b.criticalMonths || !l?.force || l.settledDay !== day - 30 ||
      economyTier(b) === 'city' || emergencyReasons(b, day)
    ) continue
    if (!first) first = b
    else (members ??= new Set([first])).add(b)
    force += l.force
    jobless += l.unemployed
    // Unlike vacancies per employer, the prior rate is saved on every site.
    vacancy += l.force * (l.vacancyRate ?? 0)
  }
  if (!members) return
  const pressure = tightness({
    ...first!.labor!,
    force,
    unemployment: jobless / force,
    vacancyRate: vacancy / force,
  })
  return {
    members,
    premium: 0.09 * pressure,
    // A mixed district includes other households in its price index.
    market: members.size === sites.length ? market : undefined,
  }
}
