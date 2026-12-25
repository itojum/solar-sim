import { refresh } from './economy'
import { repairUnits } from './facilities'
import { transfer } from './logistics'
import { material } from './materialId'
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

// Nobody is born on a station and no merchant calls there. Once a month a
// ferry relieves part of the crew and brings food, oxygen and spare parts. The
// residents, goods and propellant all leave the city; the treasury pays the
// makers. Without a ferry the crew ages, dies and finally leaves the station
// empty.
export function serveStations(w: World) {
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
    const f = w.factions[b.ownerId],
      home = homePort(w, b)
    if (!home?.plant || !f.budget) continue
    const leaving = b.population / tour
    const joining = leaving + Math.max(0, stationCrew - b.population)
    const from = home.plant,
      c = b.cycles
    const wanted = (i: number, months: number, held: number) =>
      Math.min(from.stock[i], Math.max(0, spareMonths * months - held))
    const air = wanted(
      oxygen,
      Math.max(stationCrew, b.population) * breath,
      c.oxygenReserve,
    )
    const parts = wanted(material, repairUnits(b, f), b.plant.stock[material])
    // Galley stores: a resident's meals until the ferry after next.
    const larder = Math.min(
      b.reserves.food,
      spareMonths * basicDemand(b, food, 0),
    )
    const meals = Math.min(home.stock.food, Math.max(0, larder - b.stock.food))
    const price = (i: number) => from.salePrice?.[i] || from.price[i]
    const bill =
      air * price(oxygen) + parts * price(material) + meals * price(food)
    const route = transfer(w, home.bodyId, b.bodyId, f)
    if (!route || f.budget.reserves < bill) continue
    const cost = costForLeg(f, route, 'cargo', {
      reused: true,
      passengers: joining,
      payloadMass:
        air * products[oxygen].mass +
        parts * products[material].mass +
        meals * products[food].mass,
      port: home,
    })
    if (!spendNational(w, f.id, cost, home)) continue
    home.stock.food -= meals
    b.stock.food += meals
    for (const [i, units] of [
      [food, meals],
      [oxygen, air],
      [material, parts],
    ]) {
      from.stock[i] = Math.max(0, from.stock[i] - units)
      if (home.enterpriseStock) home.enterpriseStock.shipped[i] += units
    }
    c.oxygenReserve += air
    b.plant.stock[material] += parts
    f.budget.reserves -= bill
    f.settlementBill = (f.settlementBill ?? 0) + bill
    move(w, b, home, leaving)
    move(w, home, b, joining)
    refresh(b, f)
    refresh(home, f)
  }
}
