import { baseIndex, onSurface } from './baseIndex'
import { products } from './products'
import type { World } from './types'

// Append only. Annualised accounts are already in the same units as gdpSnapshot.
// Never add raw counts of unlike goods. Use catalogue prices for the five
// physical flows so price inflation cannot look like a shortage of material.
export const marketFields = [
  'ordered',
  'unmet',
  'alternate',
  'exports',
  'curtailed',
] as const

export function regionalSnapshot(w: World) {
  const rows: Record<string, number[]> = {}
  for (const [region, sites] of baseIndex(w).byRegion) {
    for (const b of sites) {
      if (b.status === 'abandoned' || !b.accounts) continue
      const a = b.accounts
      const row = (rows[region] ??= [0, 0, 0, 0])
      row[0] += a.gdp
      row[1] += a.real
      row[2] += a.exports
      row[3] += a.imports
      if (!w.ground || !onSurface(b)) continue
      if (row.length === 4) row.push(0, 0, 0, 0, 0)
      const flow = w.ground.flows[b.id]
      if (!flow) continue
      // One catalogue pass. Sum each site before adding it to the region
      // so that both the item order and the rounding of site totals survive.
      const { ordered, unmet, alternate, exports, curtailed } = flow
      const size = Math.max(
        ordered.length,
        unmet.length,
        alternate.length,
        exports.length,
        curtailed.length,
      )
      let orders = 0,
        missing = 0,
        substitutes = 0,
        sold = 0,
        lost = 0
      for (let i = 0; i < size; i++) {
        const price = products[i].price
        if (ordered[i]) orders += ordered[i] * price
        if (unmet[i]) missing += unmet[i] * price
        if (alternate[i]) substitutes += alternate[i] * price
        if (exports[i]) sold += exports[i] * price
        if (curtailed[i]) lost += curtailed[i] * price
      }
      row[4] += orders
      row[5] += missing
      row[6] += substitutes
      row[7] += sold
      row[8] += lost
    }
  }
  return rows
}
