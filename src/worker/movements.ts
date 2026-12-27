import { movements } from '../sim/movementHistory'
import type { World } from '../sim/types'

export type MovementScope = 'world' | 'nation' | 'body' | 'base'
type Route = {
  key: string
  from: string
  owner: string
  to: string
  host: string
  body: string
  mode: string
  people: number
  trips: number
  到着: number
  帰還: number
  遭難: number
  航行中: number
  transfer: number
}
function flow() {
  return { incoming: 0, outgoing: 0 }
}
function cohort() {
  return { people: 0, trips: 0, 到着: 0, 帰還: 0, 遭難: 0, 航行中: 0 }
}

// Flows count each local census posting when it happened. Cohorts instead
// follow one boarding group to its status at the selected end of year.
export function movementReport(
  w: World,
  scope: MovementScope,
  id: string,
  first: number,
  last: number,
) {
  function matches(base: string, owner: string, body = w.bases[base]?.bodyId) {
    return (
      scope === 'world' ||
      (scope === 'base'
        ? id === base
        : scope === 'nation'
          ? id === owner
          : id === body)
    )
  }
  const ground = flow(),
    space = flow(),
    ships = cohort()
  const routes = new Map<string, Route>()
  for (const m of movements(w, first)) {
    const origin = matches(m.from, m.owner)
    const opened = m.year >= first && m.year <= last
    const resolved = m.end <= last
    const landed = resolved && !!m.port
    const arrived = landed && m.result === '到着'
    const to = arrived ? m.port : m.to,
      host = arrived ? m.receiver : m.host
    const target = matches(to, host, m.body)
    const outgoing = opened && origin
    const incoming = landed && matches(m.port, m.receiver)
    const byLand = m.mode === '地上'
    const f = byLand ? ground : space
    if (outgoing) f.outgoing += m.people
    if (incoming) f.incoming += m.people
    if (!incoming && !(opened && (origin || target))) continue
    const key = [m.from, m.owner, to, host, m.body, m.mode].join('|')
    let row = routes.get(key)
    if (!row) {
      row = {
        key,
        from: m.from,
        owner: m.owner,
        to,
        host,
        body: m.body,
        mode: m.mode,
        ...cohort(),
        transfer: 0,
      }
      routes.set(key, row)
    }
    if (incoming) row.transfer += m.people
    if (!opened || !(origin || target)) continue
    const status = resolved ? m.result : '航行中'
    row.people += m.people
    row.trips += m.trips
    row[status] += m.people
    if (!byLand && origin) {
      ships.trips += m.trips
      ships.people += m.people
      ships[status] += m.people
    }
  }
  return {
    ground,
    space,
    ships,
    routes: [...routes.values()].sort(
      (a, b) => b.people - a.people || b.transfer - a.transfer,
    ),
  }
}
