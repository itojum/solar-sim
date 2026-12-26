import type { Ship, World } from './types'

// Enumerate the fleet once per synchronous step, after the yards have worked.
// Keep IDs in launch order. A ship can disappear or change into its return
// leg during arrivals, so readers must look up the live entry on each visit.
const daily = new WeakMap<World['ships'], string[]>()

export function withShipIds(w: World, run: () => void) {
  const ships = w.ships
  daily.set(ships, Object.keys(ships))
  try {
    run()
  } finally {
    daily.delete(ships)
  }
}

// Standalone calls (including UI queries) always see the current fleet.
export function shipIds(w: World): readonly string[] {
  return daily.get(w.ships) ?? Object.keys(w.ships)
}

// Both launches and ferry deliveries use fresh serial IDs. Turning around
// replaces an existing entry under the same ID and needs no new slot.
export function addShip(w: World, ship: Ship) {
  w.ships[ship.id] = ship
  daily.get(w.ships)?.push(ship.id)
  return ship
}
