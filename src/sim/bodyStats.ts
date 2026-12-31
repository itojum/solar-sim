import { shipNumber } from './shipColumns'
import { empty, resources } from './core'
import type { World } from './types'

export function orbitResidents(w: World, bodyId?: string, ownerId?: string) {
  let count = 0
  for (const id in w.orbitalDepots) {
    const d = w.orbitalDepots[id]
    if ((!bodyId || d.bodyId === bodyId) && (!ownerId || d.ownerId === ownerId))
      count += d.habitat?.people ?? 0
  }
  return count
}

// Sparse records keep monthly polling independent of how many celestial
// bodies exist. In a recorded sample a missing key means zero residents.
export function bodyPopulation(world: World) {
  const residents: Record<string, number> = {}
  for (const id in world.bases) {
    const b = world.bases[id]
    if (b.population > 0 && b.status !== 'abandoned')
      residents[b.bodyId] = (residents[b.bodyId] || 0) + b.population
  }
  for (const id in world.orbitalDepots) {
    const d = world.orbitalDepots[id]
    if (d.habitat?.people)
      residents[d.bodyId] = (residents[d.bodyId] ?? 0) + d.habitat.people
  }
  for (const id in residents) residents[id] = Math.round(residents[id])
  return residents
}

export function bodySummary(w: World, id: string) {
  const bases = Object.values(w.bases).filter(
    (b) => b.bodyId === id && b.status !== 'abandoned',
  )
  const facilities = new Map<string, { count: number; levels: number }>()
  const stock = empty(),
    capacity = empty(),
    balance = empty()
  let residents = orbitResidents(w, id),
    visitors = 0,
    production = 0,
    units = 0
  for (const b of bases) {
    residents += b.population
    visitors += b.visitors ?? 0
    production += b.production
    for (const r of resources) {
      stock[r] += b.stock[r]
      capacity[r] += b.reserves[r]
      balance[r] += b.balance[r]
    }
    // Mining losses are already reflected in actual daily production.
    if (b.unmanned)
      balance.metal -= Math.max(
        0,
        b.normalProduction + b.energyDelta + b.foodDelta - b.production,
      )
    balance.energy += b.energyDelta ?? 0
    balance.food += b.foodDelta ?? 0
    const sites = b.habitat ? b.facilities.concat(b.habitat) : b.facilities
    for (const f of sites) {
      const current = facilities.get(f.type) ?? { count: 0, levels: 0 }
      current.count++
      current.levels += f.level
      facilities.set(f.type, current)
      units++
    }
  }
  const traffic = {
    incoming: 0,
    outgoing: 0,
    waiting: 0,
    building: 0,
    docked: 0,
    local: 0,
    inboundPeople: 0,
  }
  for (const key in w.ships) {
    const s = w.ships[key],
      r = s.route
    const ready = shipNumber(s, 'readyDay')
    if (ready != null && w.day < ready) {
      if (s.bodyId === id) traffic.building++
    } else if (!r || w.day >= r.arrive) {
      if (s.bodyId === id) traffic.docked++
    } else if (w.day < r.depart) {
      if (r.from === id) traffic.waiting++
    } else if (r.from === id && r.to === id) traffic.local++
    else if (r.from === id) traffic.outgoing++
    else if (r.to === id) {
      traffic.incoming++
      traffic.inboundPeople += shipNumber(s, 'passengers') ?? 0
    }
  }
  return {
    bases,
    facilities,
    units,
    stock,
    capacity,
    balance,
    production,
    residents: Math.round(residents),
    visitors,
    traffic,
  }
}

// Shares use the same aggregate game units as the production/flow views.
// Only completed inter-body deliveries contribute to freight.
export function systemShares(w: World, id: string) {
  let people = orbitResidents(w),
    production = 0,
    departures = 0,
    arrivals = 0,
    total = 0,
    local = orbitResidents(w, id),
    output = 0
  for (const b of Object.values(w.bases)) {
    if (b.status === 'abandoned') continue
    people += b.population
    production += b.production
    if (b.bodyId === id) {
      local += b.population
      output += b.production
    }
  }
  for (const [key, goods] of Object.entries(w.flows)) {
    const [from, to] = key.split('|')
    if (from === to) continue
    const shipment = resources.reduce((n, r) => n + goods[r], 0)
    total += shipment
    if (from === id) departures += shipment
    if (to === id) arrivals += shipment
  }
  const fraction = (n: number, d: number) => (d > 0 ? n / d : null)
  return {
    population: fraction(local, people),
    production: fraction(output, production),
    out: fraction(departures, total),
    inbound: fraction(arrivals, total),
  }
}
