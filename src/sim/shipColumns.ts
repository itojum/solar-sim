import { defineTable } from '../storage/soa'
import type { Ship, World } from './types'

// Index only the manifest's numeric fields. Cargo details, contracts and
// routes are separate records and survive a change to the vessel's row.
const numbers = {
  dvLeft: Float64Array,
  strength: Float64Array,
  passengers: Float64Array,
  failureDay: Float64Array,
  waitingFuel: Float64Array,
  risk: Float64Array,
  readyDay: Float64Array,
  engine: Float64Array,
  freightCr: Float64Array,
  fare: Float64Array,
  berths: Float64Array,
  stayUntil: Float64Array,
  kit: Float64Array,
  core: Float64Array,
  nutrientCargo: Float64Array,
  repairCargo: Float64Array,
  colonyChance: Float64Array,
}
type Field = keyof typeof numbers
const fields = Object.keys(numbers) as Field[]
const bits = Object.fromEntries(
  fields.map((key, i) => [key, 1 << i]),
) as Record<Field, number>
export const berthMask = bits.berths
export const failureMask = bits.failureDay
export const waitingMask = bits.waitingFuel
const schema = defineTable({ ...numbers, present: Uint32Array })
type Fleet = {
  data: ReturnType<typeof schema.allocate>
  next: number
  free: number[]
}
type Row = { fleet: Fleet; id: number }
const position = Symbol('ship row')
type Manifest = Ship & { [position]?: Row }
type Ships = World['ships']
const fleets = new WeakMap<Ships, Fleet>()

export function shipRow(ship: Manifest) {
  return ship[position]
}

function bind(fleet: Fleet, ship: Manifest) {
  const id = fleet.free.pop() ?? fleet.next++
  if (id >= fleet.data.page.capacity)
    fleet.data = schema.grow(fleet.data, id * 2)
  const a = fleet.data.columns
  let mask = 0
  for (const key of fields) {
    const value = ship[key]
    if (value === undefined) continue
    a[key][id] = value
    mask |= bits[key]
    // Retain existing keys in insertion order for JSON saves.
    ;(ship as Partial<Ship>)[key] = undefined
  }
  a.present[id] = mask
  Object.defineProperty(ship, position, {
    value: { fleet, id },
    configurable: true,
  })
}

// Import existing manifests once per load. New launches and turnarounds
// enter through replaceShip and cost one row each.
export function openFleet(ships: Ships, ids: readonly string[]) {
  if (fleets.has(ships)) return
  const fleet: Fleet = {
    data: schema.allocate(Math.max(16, ids.length)),
    next: 0,
    free: [],
  }
  fleets.set(ships, fleet)
  for (const id of ids) if (ships[id]) bind(fleet, ships[id])
}

function restore(row: Row, target: Ship) {
  const { columns: a } = row.fleet.data
  const mask = a.present[row.id]
  for (const key of fields) if (mask & bits[key]) target[key] = a[key][row.id]
  return target
}

function release(ship: Manifest | undefined) {
  const row = ship?.[position]
  if (!ship || !row) return
  // A caller can still use the outbound manifest for the final settlement.
  restore(row, ship)
  delete ship[position]
  row.fleet.free.push(row.id)
}

export function replaceShip(ships: Ships, ship: Ship) {
  const fleet = fleets.get(ships)
  if (fleet) {
    release(ships[ship.id])
    bind(fleet, ship)
  }
  ships[ship.id] = ship
}

export function removeShip(ships: Ships, id: string) {
  release(ships[id])
  delete ships[id]
}

export function shipNumber<K extends Field>(
  ship: Pick<Ship, K> & { [position]?: Row },
  key: K,
): Ship[K] {
  const row = ship[position]
  if (!row) return (ship as Pick<Ship, K>)[key]
  const a = row.fleet.data.columns
  return (a.present[row.id] & bits[key] ? a[key][row.id] : undefined) as Ship[K]
}

export function setShipNumber<K extends Field, V extends Ship[K]>(
  ship: Manifest,
  key: K,
  value: V,
) {
  const row = ship[position]
  if (!row) ship[key] = value
  else {
    const a = row.fleet.data.columns
    if (!(key in ship)) (ship as Partial<Ship>)[key] = undefined
    if (value === undefined) a.present[row.id] &= ~bits[key]
    else {
      a[key][row.id] = value
      a.present[row.id] |= bits[key]
    }
  }
  return value
}

export function clearShipNumber(ship: Manifest, key: Field) {
  const row = ship[position]
  if (row) row.fleet.data.columns.present[row.id] &= ~bits[key]
  delete ship[key]
}

export function exportShip(ship: Manifest) {
  const row = ship[position]
  return row ? restore(row, { ...ship }) : ship
}

export function exportShips(ships: Ships) {
  if (!fleets.has(ships)) return ships
  const saved: Ships = {}
  for (const id in ships) saved[id] = exportShip(ships[id])
  return saved
}
