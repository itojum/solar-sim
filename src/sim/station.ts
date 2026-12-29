import { engine } from '../wasm/engine'
import { residentsChanged } from './economy'
import { repairUnits } from './facilities'
import { transfer } from './logistics'
import { material, rations } from './materialId'
import { move } from './migration'
import { spendNational } from './national'
import { costForLeg } from './shipCosts'
import { basicDemand } from './planning'
import { products } from './products'
import type { Base, World } from './types'

// The founding complement, and the usual six-month tour of duty in orbit.
export const stationCrew = 12
const tour = 6
const food = 3
const oxygen = 5
// Same respiration per resident as the founding capsule's reserve.
const breath = 0.08 / 1000
const spareMonths = 3

// The city that runs the station: the owner's largest one below it.
function homePort(w: World, station: Base) {
  let best: Base | undefined
  for (const id in w.bases) {
    const b = w.bases[id]
    if (
      b.kind === 'city' &&
      b.ownerId === station.ownerId &&
      b.bodyId === station.bodyId &&
      b.status !== 'abandoned' &&
      !b.blockade &&
      b.population > 1000 &&
      (!best || b.population > best.population)
    )
      best = b
  }
  return best
}

type Ferry = { b: Base; home: Base }
function manifest(w: World, { b, home }: Ferry) {
  const f = w.factions[b.ownerId]
  const leaving = b.population / tour
  const joining = leaving + Math.max(0, stationCrew - b.population)
  const from = home.plant!,
    c = b.cycles!
  const wanted = (i: number, months: number, held: number) =>
    Math.min(from.stock[i], Math.max(0, spareMonths * months - held))
  const air = wanted(
    oxygen,
    Math.max(stationCrew, b.population) * breath,
    c.oxygenReserve,
  )
  const parts = wanted(material, repairUnits(b, f), b.plant!.stock[material])
  // Galley stores: a resident's meals until the ferry after next.
  const meals = wanted(
    rations,
    basicDemand(b, food, 0),
    b.stock.food + b.plant!.stock[rations],
  )
  const price = (i: number) => from.salePrice?.[i] || from.price[i]
  const bill =
    air * price(oxygen) + parts * price(material) + meals * price(rations)
  const payloadMass =
    air * products[oxygen].mass +
    parts * products[material].mass +
    meals * products[rations].mass
  return { leaving, joining, air, parts, meals, bill, payloadMass }
}

function deliver(
  w: World,
  { b, home }: Ferry,
  {
    leaving,
    joining,
    air,
    parts,
    meals,
    bill,
    payloadMass,
  }: ReturnType<typeof manifest>,
) {
  const f = w.factions[b.ownerId],
    from = home.plant!,
    c = b.cycles!
  const route = transfer(w, home.bodyId, b.bodyId, f)
  if (!route || f.budget!.reserves < bill) return
  const cost = costForLeg(f, route, 'cargo', {
    reused: true,
    passengers: joining,
    payloadMass,
    port: home,
  })
  if (!spendNational(w, f.id, cost, home)) return
  for (const [i, units] of [
    [rations, meals],
    [oxygen, air],
    [material, parts],
  ]) {
    from.stock[i] = Math.max(0, from.stock[i] - units)
    if (home.enterpriseStock) home.enterpriseStock.shipped[i] += units
  }
  c.oxygenReserve += air
  b.plant!.stock[material] += parts
  b.plant!.stock[rations] += meals
  f.budget!.reserves -= bill
  f.settlementBill = (f.settlementBill ?? 0) + bill
  move(w, b, home, leaving)
  move(w, home, b, joining)
  residentsChanged(b, f)
  residentsChanged(home, f)
}

// Nobody is born on a station and no merchant calls there. Once a month a
// ferry relieves part of the crew and brings food, oxygen and spare parts. The
// residents, goods and propellant all leave the city; the treasury pays the
// makers. Without a ferry the crew ages, dies and finally leaves the station
// empty.
export function serveStations(w: World) {
  const live = engine?.world
  const ferries: Ferry[] = []
  const owners = new Set<string>()
  function flush() {
    if (!ferries.length) return
    const data = live!.ledger(88, 25 * ferries.length, (rows) => {
      let i = 0
      for (const { b, home } of ferries) {
        const f = w.factions[b.ownerId],
          from = home.plant!
        const price = (key: number) => from.salePrice?.[key] || from.price[key]
        rows.set(
          [
            b.population,
            stationCrew,
            f.budget!.reserves,
            repairUnits(b, f),
            basicDemand(b, food, 0),
            from.stock[oxygen],
            from.stock[material],
            from.stock[rations],
            b.cycles!.oxygenReserve,
            b.plant!.stock[material],
            b.stock.food + b.plant!.stock[rations],
            price(oxygen),
            price(material),
            price(rations),
            products[oxygen].mass,
            products[material].mass,
            products[rations].mass,
          ],
          i,
        )
        i += 25
      }
    })
    for (let j = 0; j < ferries.length; j++) {
      const i = 25 * j + 17
      if (data[i + 7])
        deliver(w, ferries[j], {
          leaving: data[i],
          joining: data[i + 1],
          air: data[i + 2],
          parts: data[i + 3],
          meals: data[i + 4],
          bill: data[i + 5],
          payloadMass: data[i + 6],
        })
    }
    ferries.length = 0
    owners.clear()
  }
  for (const id in w.bases) {
    const b = w.bases[id]
    if (
      b.kind !== 'station' ||
      b.status === 'abandoned' ||
      b.blockade ||
      !b.cycles ||
      !b.plant
    )
      continue
    // A previous rotation can change this owner's largest city and budget.
    if (owners.has(b.ownerId)) flush()
    const f = w.factions[b.ownerId],
      home = homePort(w, b)
    if (!home?.plant || !f.budget) continue
    if (live) {
      ferries.push({ b, home })
      owners.add(b.ownerId)
    } else deliver(w, { b, home }, manifest(w, { b, home }))
  }
  flush()
}
