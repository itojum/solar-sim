// Off-line experiment. No changes to World or the production dispatcher.
import { isLocal, type Route } from '../src/orbit'
import { baseline, empty } from '../src/sim/core'
import {
  hulls,
  loadRatio,
  productSize,
  servicePlan,
  wearForLeg,
} from '../src/sim/freighter'
import { transfer } from '../src/sim/logistics'
import { combine, costForLeg } from '../src/sim/shipCosts'

const carrier = { tech: { ...baseline(), propulsion: 5 } }
const hull = hulls[0]
const service = servicePlan(1, 0, 1, 1)
const origin = 'earth'
export type Order = { to: string; water: number }
export type Mode = 'direct' | 'nearby' | 'all'

function quote(stops: Order[], start: number) {
  let load = stops.reduce((n, s) => n + s.water, 0)
  if (loadRatio(productSize(0, load), hull) > 1) return
  const legs: { route: Route; load: number }[] = []
  let from = origin,
    day = start,
    wear = 0
  for (const stop of [...stops, { to: origin, water: 0 }]) {
    const route = transfer({ day }, from, stop.to, carrier)
    if (!route) return
    wear += wearForLeg(route, service.wearRate)
    if (wear >= 1) return
    legs.push({ route, load })
    load -= stop.water
    day = route.arrive + 1
    from = stop.to
  }
  // Carry the supplies for all later legs, including the empty return.
  let reserve = empty()
  for (let i = legs.length - 1; i >= 0; i--) {
    const { route, load } = legs[i]
    reserve = combine(
      reserve,
      costForLeg(carrier, route, 'cargo', {
        hullMass: hull.dry,
        payloadMass: productSize(0, load).mass,
        reserve,
        reused: true,
        returning: i === stops.length,
        orbit: true,
        upkeep: service.factor,
      }),
    )
  }
  return { stops, legs, fuel: reserve.fuel }
}

// One reserved order per destination. All ships are allocated at the same time.
// Test only appending a second stop. Never delay the first delivery.
export function dispatch(orders: Order[], start: number, mode: Mode) {
  const singles = orders.map((o) => {
    const q = quote([o], start)
    if (!q) throw new Error('単独往復不可 ' + o.to)
    return q
  })
  const voyages = []
  let candidates = 0
  const assigned = new Set<number>()
  for (let i = 0; i < orders.length; i++) {
    if (assigned.has(i)) continue
    const a = orders[i]
    let best = singles[i],
      partner = -1,
      saving = 0
    const end =
      mode === 'direct'
        ? i + 1
        : mode === 'nearby'
          ? Math.min(orders.length, i + 4)
          : orders.length
    for (let j = i + 1; j < end; j++) {
      const b = orders[j]
      if (assigned.has(j) || (mode === 'nearby' && !isLocal(a.to, b.to)))
        continue
      candidates++
      const pair = quote([a, b], start)
      if (
        !pair ||
        pair.legs[1].route.arrive > singles[j].legs[0].route.arrive + 30
      )
        continue
      const gain = singles[i].fuel + singles[j].fuel - pair.fuel
      if (gain > saving) {
        saving = gain
        best = pair
        partner = j
      }
    }
    if (partner >= 0) assigned.add(partner)
    voyages.push(best)
  }
  return { voyages, candidates }
}

export function deliver(plan: ReturnType<typeof dispatch>, start: number) {
  const inventory = new Map<string, number>()
  let days = 0,
    fuel = 0,
    shipDays = 0
  for (const ship of plan.voyages) {
    let remaining = ship.legs[0].load
    for (const [i, stop] of ship.stops.entries()) {
      const leg = ship.legs[i]
      if (
        leg.route.to !== stop.to ||
        remaining !== leg.load ||
        remaining < stop.water ||
        inventory.has(stop.to)
      )
        throw new Error('積荷と注文が一致しません')
      remaining -= stop.water
      inventory.set(stop.to, stop.water)
      days += leg.route.arrive - start
    }
    const back = ship.legs[ship.stops.length]
    if (remaining || back.load || back.route.to !== origin)
      throw new Error('帰路の積荷が不正です')
    fuel += ship.fuel
    shipDays += back.route.arrive - start
  }
  return {
    ships: plan.voyages.length,
    inventory,
    days,
    shipDays,
    fuel,
    candidates: plan.candidates,
  }
}
