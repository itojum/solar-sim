import { position, type Vec3 } from '../orbit/kepler'
import { marketAccess } from './tradeAccess'
import type { Base, World } from './types'

// A propagation delay depends only on the bodies and date. Do not cache
// active sites, work availability or access policy across service markets.
type Session = {
  day: number
  positions: Map<string, Vec3>
  rates: Map<string, Map<string, number>>
}
let current: Session | undefined
export function withServiceRoutes(w: World, run: () => void) {
  const prior = current
  current = { day: w.day, positions: new Map(), rates: new Map() }
  try {
    run()
  } finally {
    current = prior
  }
}

function locate(body: string, day: number, session?: Session) {
  const known = session?.positions.get(body)
  if (known) return known
  const point = position(body, day)
  session?.positions.set(body, point)
  return point
}

// A remote task needs a reply after an hour of work. One AU takes about
// 499 light seconds. Only the date and body IDs affect round-trip latency.
export function remoteRate(from: Base, to: Base, day: number) {
  const a = from.bodyId, b = to.bodyId
  if (a === b) return 1
  const session = current?.day === day ? current : undefined
  const first = a < b ? a : b, second = a < b ? b : a
  let row = session?.rates.get(first)
  const known = row?.get(second)
  if (known !== undefined) return known
  const p = locate(a, day, session), q = locate(b, day, session)
  const distance = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
  const rate = 3600 / (3600 + 2 * 499 * distance)
  if (session) {
    if (!row) session.rates.set(first, (row = new Map()))
    row.set(second, rate)
  }
  return rate
}

export function serviceRoutes(sites: Base[], w?: World) {
  const countries = new Map<string, number>()
  const bodies = new Map<string, number>()
  const anchors: Base[] = []
  for (const b of sites) {
    if (!countries.has(b.ownerId)) countries.set(b.ownerId, countries.size)
    if (!bodies.has(b.bodyId)) {
      bodies.set(b.bodyId, bodies.size)
      anchors.push(b)
    }
  }
  const links = new Float64Array(countries.size ** 2 + bodies.size ** 2)
  if (!w) {
    links.fill(1)
    return { countries, bodies, links }
  }
  let i = 0
  for (const from of countries.keys())
    for (const to of countries.keys()) {
      const access = marketAccess(w, from, to)
      links[i++] = +(access !== '全面禁輸' && access !== '経済制裁')
    }
  // Remote calls are round trips. The two directions have identical delay.
  for (const [a, from] of anchors.entries()) {
    for (let b = 0; b < a; b++) {
      const value = remoteRate(from, anchors[b], w.day)
      links[i + a * anchors.length + b] = links[i + b * anchors.length + a] =
        value
    }
    links[i + a * anchors.length + a] = 1
  }
  return { countries, bodies, links }
}
