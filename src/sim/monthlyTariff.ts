import { engine } from '../wasm/engine'
import { safeguard } from './safeguard'
import { tariffPartner, tariffPolicyRate } from './tariff'
import type { Faction, World } from './types'

type Monthly = NonNullable<typeof engine>['production']
// Common and Importer in monthlyTariff.zig. No port, order or country pair
// needs its own product table, even with hundreds of ground agreements.
const goods = 40
const header = 2 + 3 * goods
const width = 2 + 7 * goods

export function tariffWords(w: World) {
  let count = 0
  for (const id in w.factions) if (!w.factions[id].mergedInto) count++
  return header + count * width
}

export type TariffTables = {
  exempt: Float64Array
  embargo: Float64Array
  sanctions: Float64Array
  ordinary: Float64Array[]
  preferred: Float64Array
  free: Float64Array
}
export type TariffPlan = ReturnType<typeof prepareTariffs>

export function prepareTariffs(w: World, monthly: Monthly) {
  const offsets = new Map<Faction, number>()
  for (const id in w.factions) {
    const f = w.factions[id]
    if (!f.mergedInto) offsets.set(f, offsets.size)
  }
  const data = monthly.allocate(header + width * offsets.size)
  const day = w.day, run = monthly.runs + 1
  data[0] = offsets.size
  data[1] = 0
  for (const [f, index] of offsets) {
    const k = header + width * index
    const partner = tariffPartner(w, f)
    data[k] = tariffPolicyRate(f)
    data[k + 1] = partner ? offsets.get(partner)! : -1
    const adjustment = f.duties?.adjustment
    for (let i = 0; i < goods; i++) {
      data[k + 2 + i] = adjustment?.[i] ?? 0
      data[k + 2 + goods + i] = safeguard(w, f, i)?.rate ?? 0
    }
  }

  // The policy calendar runs before production. Check the actual duties
  // again when trade opens, including any simultaneous customs partner.
  function current(f: Faction, index: number) {
    const k = header + width * index
    if (f.mergedInto || data[k] !== tariffPolicyRate(f)) return false
    const adjustment = f.duties?.adjustment
    for (let i = 0; i < goods; i++)
      if (data[k + 2 + i] !== (adjustment?.[i] ?? 0) ||
          data[k + 2 + goods + i] !== (safeguard(w, f, i)?.rate ?? 0)) return false
    return true
  }
  function rates(at: number) {
    return data.subarray(at, at + goods)
  }
  let consumed = false
  function consume(world: World) {
    if (consumed) return
    consumed = true
    if (world !== w || day !== w.day || engine?.production !== monthly ||
        monthly.runs !== run || data.buffer !== engine.memory.buffer || data[1] !== 1) return
    const exempt = rates(2), embargo = rates(2 + goods), sanctions = rates(2 + 2 * goods)
    // Called just once per importing country, only when it actually trades.
    return (buyer: string): TariffTables | undefined => {
      const f = w.factions[buyer], index = offsets.get(f)
      if (index === undefined || !current(f, index)) return
      const k = header + width * index
      const partner = tariffPartner(w, f)
      if (partner) {
        const j = offsets.get(partner)
        if (j === undefined || data[k + 1] !== j || !current(partner, j)) return
      } else if (data[k + 1] !== -1) return
      const low = k + 2 + 2 * goods
      return {
        exempt, embargo, sanctions,
        ordinary: [rates(low), rates(low + goods), rates(low + 2 * goods)],
        preferred: rates(low + 3 * goods),
        free: rates(low + 4 * goods),
      }
    }
  }
  // Contract review reads the same permissions as open-market bidding.
  function controlOffset(buyer: string, band: number) {
    if (band < 3) return 2 + goods * band
    const index = offsets.get(w.factions[buyer])
    if (index === undefined) return -1
    return header + width * index + 2 + goods * (band - 1)
  }
  return { data, consume, controlOffset }
}
