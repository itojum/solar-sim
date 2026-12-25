import { moons, childrenOf } from '../data/moons'

// Preserve direction, separate close orbits and fit distant irregular moons.
// The same continuous radial mapping applies to local flights and their paths.
const scales = new Map<
  string,
  { inner: number; outer: number; span: number; start: number }
>()
for (const parent of new Set(Object.values(moons).map((m) => m.parent))) {
  const ids = childrenOf(parent)
  const inner = moons[ids[0]].a,
    outer = moons[ids[ids.length - 1]].a
  scales.set(parent, {
    inner,
    outer,
    span: Math.min(172, 32 * (ids.length - 1)),
    start: parent === 'saturn' ? 61 : parent === 'jupiter' ? 48 : 40,
  })
}
export function satelliteDistance(host: string, km: number) {
  const cfg = scales.get(host)
  if (!cfg) return (km * 69) / 384400
  const { inner, outer, start, span } = cfg
  if (km <= inner || outer === inner) return (start * km) / inner
  return start + (span * Math.log(km / inner)) / Math.log(outer / inner)
}
