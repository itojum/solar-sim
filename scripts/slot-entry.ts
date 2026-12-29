import { step } from '../src/sim/index'
import { layOutWorld } from '../src/sim/shapes'
import { upgradeResearchSave } from '../src/sim/researchSave'
import { breakdown, freight } from '../src/sim/freight'
import { rations } from '../src/sim/materialId'
import type { Save } from '../src/worker/types'

export function audit(save: Save, days: number) {
  const w = save.world
  if (w.slots) throw Error('契約導入前の保存が必要です')
  layOutWorld(w)
  upgradeResearchSave(w, save.version)
  const start = freight(w)
  let built = 0,
    profit = 0,
    food = 0,
    fuel = 0,
    foodDays = 0,
    fuelDays = 0,
    sailings = 0,
    mass = 0,
    volume = 0
  Object.assign(globalThis, {
    completed: () => built++,
    income: (v: number, i: number, n: number) => {
      profit += v
      if (i === rations) food += n
    },
  })
  for (let d = 0; d < days; d++) {
    step(w)
    for (const id in w.bases) {
      const b = w.bases[id]
      if (
        b.kind !== 'colony' ||
        !(b.population > 0) ||
        b.status === 'abandoned'
      )
        continue
      if (b.stock.fuel <= 1e-9) fuelDays++
      if (b.stock.food + (b.plant?.stock[rations] ?? 0) <= 1e-9) foodDays++
    }
    for (const id in w.ships) {
      const s = w.ships[id],
        h = s.freighter
      if (
        !s.route ||
        !h ||
        s.route.from === s.route.to ||
        s.route.depart !== w.day ||
        h.leg === 'empty'
      )
        continue
      sailings++
      mass += h.mass / h.maxMass
      volume += h.volume / h.maxVolume
    }
  }
  for (const { r, total } of breakdown(freight(w), start)) {
    if (r === 'fuel') fuel += total
    if (r === 'food') food += total
  }
  const { routes, hulls, partners, ports, ...summary } = w.slots ?? {
    routes: {},
    hulls: {},
    partners: {},
    ports: {},
  }
  const issued = w.slots
  const closed = issued ? issued.arrived + issued.failed + issued.cancelled : 0
  const prepaid = Object.values(routes).reduce(
    (sum, t) => sum + t.count * t.fee,
    0,
  )
  if (
    issued &&
    Math.abs(
      issued.paid -
        issued.earned -
        issued.returned -
        issued.inTransit -
        prepaid,
    ) >
      1e-8 * Math.max(1, issued.paid)
  )
    throw Error('予約金の残高不一致')
  return {
    days,
    built,
    profit: profit + (w.slots?.earned ?? 0) - (w.slots?.penalties ?? 0),
    food,
    fuel,
    foodDays,
    fuelDays,
    sailings,
    meanMass: mass / Math.max(1, sailings),
    meanVolume: volume / Math.max(1, sailings),
    prepaid,
    fulfilment: issued && closed ? issued.arrived / closed : null,
    ports: Object.keys(ports).length,
    active: Object.keys(routes).length,
    reserved: Object.keys(hulls).length,
    groups: Object.keys(partners).length,
    ...summary,
  }
}
