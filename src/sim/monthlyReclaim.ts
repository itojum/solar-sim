import type { engine } from '../wasm/engine'
import { products } from './products'
import { postReclaim } from './reclaimMonth'
import type { Base } from './types'

// The opening meters and lots precede reclaimMonth's receipt. A site without
// retired goods still passes its actual post-project power balance to school.
const receipt = 9
const width = receipt + 60
export function reclaimWords(sites: number) {
  return width * sites
}

export function prepareReclaim(
  sites: Base[],
  eligible: (b: Base) => boolean,
  monthly: NonNullable<typeof engine>['production'],
) {
  let batch: Float64Array | undefined
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j], p = b.plant
    if (!p || b.status === 'abandoned' || !eligible(b)) continue
    // Partial old ledgers need initializeCosts on the first actual receipt.
    // The standalone path knows which fields are still missing at that time.
    if (!p.unitCost || !p.embeddedFreight || !p.stockFreight) continue
    const row = j * width, at = row + receipt
    const d = (batch ??= monthly.allocate(reclaimWords(sites.length)).fill(0))
    // No grid means develop() consumes nothing. Its opening is the
    // post-production warehouse, with no project row in the batch.
    d[row] = b.grid ? 1 : 3
    const retired = b.households?.retiredGoods
    if (!retired) continue
    const x = b.businesses?.電子部品工場
    d[at] = retired
    d[at + 1] = +(!!b.population && !b.unmanned)
    d[at + 2] = +(b.kind === 'colony')
    d[at + 3] = b.reserves.metal
    d[at + 4] = b.reserves.energy
    d[at + 9] = x?.workers ?? 0
    d[at + 10] = x?.rate ?? 0
    d[at + 11] = x?.trainedLimit ?? Infinity
    d[at + 12] = x?.strike ?? 0
    d[at + 13] = x?.wage ?? 0
    d[at + 14] = +(x?.state === '閉鎖' || x?.state === '休止' || !!x?.arrears)
    d[at + 15] = b.equipment?.電子部品工場?.levels.navigation ?? 1
    d[at + 18] = p.unitCost[2]
    d[at + 19] = products[2].price
    d[at + 20] = d[at + 21] = 1
    d[at + 22] = p.quality?.[18] ?? 1
    d[at + 23] = p.deliveries?.[1]?.share ?? 0
    d[at + 24] = p.deliveries?.[1]?.net ?? 0
    // Basic prices and freight belong to the actual local warehouse.
    d[at + 54] = p.unitCost[1]
    d[at + 55] = p.embeddedFreight[1]
    d[at + 56] = p.stockFreight[1]
  }
  if (!batch) return
  const data = batch
  return {
    data,
    post(b: Base): boolean {
      const j = sites.indexOf(b)
      const row = j * width, at = row + receipt
      const p = b.plant
      if (!p || j < 0 || data[row] !== 2) return false
      // Never overwrite a new debit, even after a successful project.
      if (b.stock.energy !== data[row + 1] || p.stock[2] !== data[row + 2] ||
          p.used[2] !== data[row + 3] || p.inputs[2] !== data[row + 4] ||
          (b.households?.retiredGoods ?? 0) !== data[at]) return false
      if (!data[at]) return true
      if (b.stock.metal !== data[row + 5] || p.stock[9] !== data[row + 6] ||
          p.stock[18] !== data[row + 7] ||
          (data[at + 47] && (p.quality?.[18] ?? 1) !== data[row + 8]))
        return false
      postReclaim(b, data, at)
      return true
    },
  }
}
