import type { Plant } from './accounts'
import { localQuote } from './planning'

// Local production competes with stock that has actually arrived. The
// invoice includes duty and shipping; only the final leg bypasses smoothing.
export function regionalPrice(p: Plant, i: number, reference: number) {
  const stock = p.stock[i]
  const direct = stock > 0 ? (p.stockFreight?.[i] ?? 0) : 0
  const imported = stock > 0 ? p.deliveries?.[i] : undefined
  const fill = p.target[i] > 0 ? stock / p.target[i] : 1
  const pressure = Math.max(0.75, 1 + (1 - fill) * (fill < 1 ? 1 : 0.25))
  const cost = Math.min(reference * 8, p.lastBasicCost?.[i] || reference)
  const local = (0.75 * reference + 0.25 * cost) * pressure
  const quote = imported
    ? local * (1 - imported.share) + imported.net * Math.max(1, pressure)
    : local
  return (
    localQuote(p.price[i] - (p.freight?.[i] ?? 0), quote, fill < 0.68) + direct
  )
}
