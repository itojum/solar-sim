import { shipNumber } from './shipColumns'
import type { Base, Ship, World } from './types'

// The year of *resolution* is immutable once it ends, even when a passenger
// boarded years earlier. Save ship IDs only for still-open manifests.
type Mode = '地上' | '移住船' | '入植' | '避難' | '軌道交代'
type Manifest = {
  year: number
  from: string
  owner: string
  to: string
  host: string
  body: string
  mode: Mode
}
export type MovementHistory = {
  since: number
  aboard: Record<string, Manifest>
  years: Record<number, Record<string, [people: number, trips: number]>>
}
export const calendarYear = (day: number) =>
  new Date(946728000000 + day * 86400000).getUTCFullYear()

export function beginMovements(w: World) {
  if (w.movementHistory) return
  w.movementHistory = { since: w.day, aboard: {}, years: {} }
  // Legacy saves have no boarding date. Count future landings, but never
  // invent an embarkation in the first observed period.
  for (const s of Object.values(w.ships)) boardMigrants(w, s, true)
}

export function boardMigrants(w: World, s: Ship, legacy = false) {
  const h = w.movementHistory
  if (
    !h ||
    !shipNumber(s, 'passengers') ||
    !(
      s.kind === 'colony' ||
      s.travel === 'migration' ||
      (s.travel === 'return' && s.purpose !== '往復観光')
    )
  )
    return
  const target = s.travel === 'return' ? undefined : w.bases[s.targetId!]
  h.aboard[s.id] = {
    year: legacy ? 0 : calendarYear(w.day),
    from: s.originId ?? '',
    owner: w.bases[s.originId!]?.ownerId ?? s.ownerId,
    to: target?.id ?? '',
    host: s.travel === 'return' ? '' : (target?.ownerId ?? s.ownerId),
    body:
      s.travel === 'return' ? '' : (target?.bodyId ?? s.route?.to ?? s.bodyId),
    mode: s.evacuation ? '避難' : s.kind === 'colony' ? '入植' : '移住船',
  }
}

type Result = '到着' | '帰還' | '遭難'
function add(
  h: MovementHistory,
  year: number,
  m: Manifest,
  result: Result,
  people: number,
  port?: Base,
) {
  // Internal IDs contain no pipes. Group passenger counts by route, both
  // event years and status. Keep landfall ownership separate from the plan.
  const key = [
    m.year,
    m.from,
    m.owner,
    m.to,
    m.host,
    m.body,
    m.mode,
    result,
    port?.id,
    port?.ownerId,
  ].join('|')
  const rows = (h.years[year] ??= {})
  const v = (rows[key] ??= [0, 0])
  v[0] += people
  v[1]++
}

export function endMigration(w: World, s: Ship, port?: Base) {
  const h = w.movementHistory
  const m = h?.aboard[s.id]
  if (!m || !h) return
  add(
    h,
    calendarYear(w.day),
    m,
    !port ? '遭難' : port.id === m.from ? '帰還' : '到着',
    shipNumber(s, 'passengers'),
    port,
  )
  delete h.aboard[s.id]
}

export function directMigration(w: World, a: Base, b: Base, n: number) {
  if (!w.movementHistory || n <= 0) return
  const year = calendarYear(w.day)
  const mode =
    a.kind === 'station' || b.kind === 'station' || a.ring || b.ring
      ? '軌道交代'
      : '地上'
  add(
    w.movementHistory,
    year,
    {
      year,
      from: a.id,
      owner: a.ownerId,
      to: b.id,
      host: b.ownerId,
      body: b.bodyId,
      mode,
    },
    '到着',
    n,
    b,
  )
}

export function* movements(w: World, first: number) {
  const h = w.movementHistory
  if (!h) return
  for (const y in h.years) {
    const end = Number(y)
    if (end < first) continue
    for (const key in h.years[y]) {
      const [start, from, owner, to, host, body, mode, result, port, receiver] =
        key.split('|')
      const [people, trips] = h.years[y][key]
      yield {
        year: Number(start),
        from,
        owner,
        to,
        host,
        body,
        mode: mode as Mode,
        result: result as Result,
        port,
        receiver,
        people,
        trips,
        end,
      }
    }
  }
  for (const id in h.aboard) {
    const s = w.ships[id]
    if (s)
      yield {
        ...h.aboard[id],
        people: shipNumber(s, 'passengers'),
        trips: 1,
        result: '航行中' as const,
        end: Infinity,
        port: '',
        receiver: '',
      }
  }
}
