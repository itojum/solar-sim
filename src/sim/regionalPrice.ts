import type { Plant } from './accounts'

// The common scarcity quote still clears interplanetary shipments. Within
// a district, replace part of its cost component with actual local costs.
export function regionalPrice(
  p: Plant,
  i: number,
  spot: number,
  average: number,
  freight: number,
) {
  const last = p.lastBasicCost?.[i]
  if (!last || !(average > 0)) return spot
  const landed = p.stock[i] > 0 ? (p.unitCost?.[i] ?? last) : last
  // Acquisition cost already includes duty and upstream transport. Strip
  // the last leg before putting the district's own freight back once.
  const direct = Math.min(landed, p.stockFreight?.[i] ?? 0)
  const basis = (2 * last + landed - direct) / 3
  const relative = Math.min(2, Math.max(0.5, basis / average))
  return Math.max(0, spot - freight) * (0.65 + 0.35 * relative) + direct
}
