import { priority } from './households'
import type { Port } from './portQuotes'
import type { Base, Ship, World } from './types'

const share = 0.5,
  longest = 180

// A country's shipping company gathers the cargo of all sellers at a base
// and carries it on one ship per route, a pair of bases.
export const routeKey = (from: Base, to: Base) => from.id + '|' + to.id

// Ships still loading today, by route.
export type Loading = Map<string, Ship[]>
export function board(loading: Loading, s: Ship) {
  if (s.freighter?.leg !== 'outbound' || !s.trade || s.delivery) return
  if (s.contract?.loadedDay != null) return
  if (
    s.contract &&
    !s.freighter.refuel &&
    s.originId &&
    !s.parcels?.some((p) => p.stop)
  ) {
    const recent = loading.get(s.originId) ?? []
    if (recent.length === 3) recent.shift()
    recent.push(s)
    loading.set(s.originId, recent)
  }
  const key = s.originId + '|' + s.targetId
  const ships = loading.get(key)
  if (ships) ships.push(s)
  else loading.set(key, [s])
}

// A base in need does not wait for a full hold. That is so when less than a
// month's use is left of a good it is consuming, or of oxygen, life support
// and medicine it has planned for. In a crisis every planned use counts.
export function urgent(b: Port, item: number, pending: number) {
  const { used, forecast, stock } = b.plant
  const need =
    priority(item) || (b.criticalMonths ?? 0) > 0
      ? Math.max(used[item], forecast?.[item] ?? 0)
      : used[item]
  return need > 0 && stock[item] + pending < need
}

// Days that small cargo waits for company: half of the passage, at most half
// a year. Ports less than two months apart are served at once.
export function patience(passage: number) {
  const days = Math.min(longest, share * passage)
  return days < 30 ? 0 : days
}

// The ship sails once the small consignments fill the smallest hull, their
// wait is over or another ship is loading for the route.
export function sails(
  w: World,
  key: string,
  filled: number,
  passage: number,
  company: boolean,
) {
  const since = w.quays?.[key] ?? w.day
  if (company || filled >= 1 || w.day - since >= patience(passage)) {
    if (w.quays) delete w.quays[key]
    return true
  }
  ;(w.quays ??= {})[key] = since
  return false
}

// Orders for a route may be withdrawn while they wait.
export function clearQuays(w: World) {
  for (const key in w.quays) {
    const [from, to] = key.split('|')
    if (!w.bases[from] || !w.bases[to] || w.day - w.quays[key] > 720)
      delete w.quays[key]
  }
}
