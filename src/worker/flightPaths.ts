import type { Knot } from '../orbit/lowThrust'
import type { Ship, World } from '../sim'

// The computed path of an electric cruise makes up two thirds of a ship's
// data and never changes in flight. Frames refer to it by number and carry
// the points only the first time. Messages arrive in order, so both sides
// can forget a path once no ship of the current frame uses it.
export type FlightPaths = {
  // Path number by ship
  ships: Record<string, number>
  fresh: [number, Knot[]][]
}
type Ships = World['ships']

function withSamples(s: Ship, samples: Knot[]): Ship {
  const route = s.route!
  return { ...s, route: { ...route, cruise: { ...route.cruise!, samples } } }
}

export function pathSender() {
  let known = new Map<Knot[], number>()
  let next = 0
  return (all: Ships, reset: boolean) => {
    if (reset) known = new Map()
    const live: typeof known = new Map()
    const paths: FlightPaths = { ships: {}, fresh: [] }
    const ships: Ships = {}
    for (const id in all) {
      const ship = all[id]
      const s = ship.passengerCultures ? { ...ship, passengerTies: undefined, passengerCultures: undefined } : ship
      const samples = s.route?.cruise?.samples
      if (!samples) {
        ships[id] = s
        continue
      }
      let n = known.get(samples) ?? live.get(samples)
      if (n === undefined) {
        n = next++
        paths.fresh.push([n, samples])
      }
      live.set(samples, n)
      paths.ships[id] = n
      ships[id] = withSamples(s, [])
    }
    known = live
    return { ships, paths }
  }
}

export function pathReceiver() {
  let known = new Map<number, Knot[]>()
  return (ships: Ships, paths: FlightPaths, reset: boolean): Ships => {
    if (reset) known = new Map()
    for (const [n, samples] of paths.fresh) known.set(n, samples)
    const live: typeof known = new Map()
    const whole = { ...ships }
    for (const id in paths.ships) {
      const n = paths.ships[id]
      const samples = known.get(n)
      if (!samples) throw new Error('航路データが届いていません')
      live.set(n, samples)
      whole[id] = withSamples(ships[id], samples)
    }
    known = live
    return whole
  }
}
