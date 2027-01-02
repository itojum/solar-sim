import { position, type Vec3 } from '../orbit/kepler'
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
