import { createWorld, step } from '../src/sim/index'
import { layOutWorld } from '../src/sim/shapes'
import type { World } from '../src/sim/types'

export function trial(seed: number, mode: string) {
  const w = createWorld(seed)
  w.aidStudy = { active: mode === 'aid', countries: {}, pacts: {} }
  w.autonomyStudy = { active: mode === 'autonomy', sites: {} }
  w.returnStudy = { active: mode === 'return', byRegion: {}, warnings: {} }
  return w
}
export function restore(w: World) {
  layOutWorld(w)
  return w
}
export function utilityMeter() {
  return {
    waterDays: 0,
    powerDays: 0,
    foodDays: 0,
    cancelled: 0,
    reentry: 0,
    evacuation: 0,
    spent: 0,
    allSupport: 0,
    contracts: 0,
  }
}
export function advance(
  w: World,
  days: number,
  monitor?: ReturnType<typeof utilityMeter>,
) {
  for (let day = 0; day < days; day++) {
    step(w)
    if (!monitor) continue
    for (const b of Object.values(w.bases)) {
      if (b.kind !== 'colony' || b.unmanned) continue
      if (b.lastAbandonment?.day === w.day) monitor.cancelled++
      if (b.status === 'abandoned') continue
      if (!b.stock.water) monitor.waterDays++
      if (!b.stock.energy) monitor.powerDays++
      if (!b.stock.food && !b.plant?.stock[31]) monitor.foodDays++
      if (w.accountsDay !== w.day) continue
      for (const i of [0, 2, 3]) {
        const x = b.businesses?.[b.facilities[i]?.type]
        if (!x) continue
        monitor.allSupport += x.subsidy ?? 0
        if (x.utility?.day === w.day) {
          monitor.spent += x.utility.paid
          monitor.contracts++
        }
        if (x.turnaround?.day === w.day && x.turnaround.kind === '新規参入')
          monitor.reentry++
      }
    }
    for (const ship of Object.values(w.ships))
      if (ship.evacuation && ship.route?.depart === w.day)
        monitor.evacuation += ship.passengers
  }
}
export function report(w: World) {
  let offEarth = 0
  for (const b of Object.values(w.bases))
    if (b.bodyId !== 'earth') offEarth += b.population
  return {
    offEarth,
    aid: w.aidStudy?.countries,
    sites: w.autonomyStudy?.sites,
    regions: w.returnStudy?.byRegion,
  }
}
