import type { Base } from './types'
import { resources } from './core'

// Stock carries the weighted freight paid to bring it here. The posted price
// stays unchanged until the next market clearing. Delivery is recorded AFTER
// acceptance so partial loads cannot dilute freight across rejected goods.
export function recordFreight(
  b: Base,
  i: number,
  received: number,
  total: number,
) {
  const p = b.plant
  if (!p || !(received > 0) || !(total >= 0) || !Number.isFinite(total)) return
  const inventory = i < 5 ? b.stock[resources[i]] : p.stock[i]
  const previous = Math.max(0, inventory - received)
  const pool = (p.stockFreight ??= Array(p.price.length).fill(0))
  pool[i] = (previous * pool[i] + total) / (previous + received)
}

// Mixing locally made units into inventory reduces the imported cost share.
// Consumption and outbound shipments leave the average unit cost unchanged.
export function diluteFreight(
  pool: number[] | Float64Array | undefined,
  i: number,
  stock: number,
  output: number,
  imported?: { share: number; net: number } | null,
) {
  // The same fraction of the old stock remains in all three averages.
  // Keep the original division: 1 - output / volume rounds differently.
  const remaining = stock > 0 ? stock / (stock + output) : 0
  if (imported) {
    imported.share *= remaining
    imported.net *= remaining
  }
  if (!pool?.[i]) return
  if (stock <= 0) pool[i] = 0
  else if (output > 0) pool[i] *= remaining
}
