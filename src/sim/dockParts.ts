import { numericRow } from './numericRows'
import { hullParts, shipParts } from './hull'
import { automatedYard, slipTonnes } from './industry'
import type { Plant } from './accounts'
import type { Base } from './types'

const unitParts = hullParts(1)
const slot = (i: number) => (shipParts as readonly number[]).indexOf(i)
// Smallest hull whose parts justify rebuilding a closed dock, in tonnes.
export const rebuildMass = 12

// The dock's own warehouse, in the order of shipParts. Parts are bought from
// the port's market and belong to the dock from then on, so no other workshop,
// laboratory or exporter can use them. Saves without it start empty.
export function dockHeld(b: Base, i: number) {
  return b.dockParts?.[slot(i)] ?? 0
}
// What the dock wants on its shelves: a complete set for each of its slips.
// A dismantled dock stocks one small hull, and only while someone inquires.
export function dockTarget(b: Base, i: number) {
  const j = slot(i),
    dock = b.facilities[5]
  if (
    j < 0 ||
    !dock ||
    dock.type !== (b.unmanned ? automatedYard : '造船所') ||
    b.status === 'abandoned'
  )
    return 0
  if (!dock.level) {
    if (b.yardActivity?.quoted === undefined) return 0
    // A real missed order reserves the port's full 24 t starter lot, so
    // transport and storage decay cannot strand the dock just below 12 t.
    return (b.yardActivity.prospect ? 2 : 1) * rebuildMass * unitParts[j]
  }
  return slipTonnes(b) * dock.level * unitParts[j]
}
export function dockShortage(b: Base, i: number) {
  return Math.max(0, dockTarget(b, i) - dockHeld(b, i))
}

// Buy what is still missing out of goods physically at the port. Suppliers
// count the delivery as a sale; the dock books the cost when a hull uses it.
// Without a dock or an inquiry the shelves are cleared back to the market.
export function supplyDock(b: Base, p: Plant, i: number, target = dockTarget(b, i)) {
  const j = slot(i)
  if (j < 0) return
  if (!target) {
    if (b.dockParts?.[j]) {
      p.stock[i] += b.dockParts[j]
      b.dockParts[j] = 0
    }
    return
  }
  const lot = Math.min(p.stock[i], Math.max(0, target - (b.dockParts?.[j] ?? 0)))
  if (!(lot > 0)) return
  const held = (b.dockParts ??= numericRow(shipParts.length))
  held[j] += lot
  p.stock[i] -= lot
  p.used[i] += lot
}

// Shelved parts age like the same goods in the port's warehouse.
export function spoilDock(b: Base, i: number, rate: number) {
  const j = slot(i)
  if (j < 0 || !b.dockParts) return 0
  const lost = b.dockParts[j] * Math.min(1, rate)
  b.dockParts[j] -= lost
  return lost
}

// A hull larger than the usual set buys the remainder from the open market.
export function partsAtHand(b: Base, i: number) {
  return dockHeld(b, i) + (b.plant?.stock[i] ?? 0)
}
export function hasParts(b: Base, mass: number) {
  const bill = hullParts(mass)
  return shipParts.every((i, j) => partsAtHand(b, i) >= bill[j])
}
export function takeParts(b: Base, mass: number) {
  const p = b.plant!,
    bill = hullParts(mass)
  for (let j = 0; j < shipParts.length; j++) {
    const i = shipParts[j]
    const own = Math.min(bill[j], dockHeld(b, i))
    if (own > 0) b.dockParts![j] -= own
    const bought = bill[j] - own
    p.stock[i] -= bought
    p.used[i] += bought
  }
}
