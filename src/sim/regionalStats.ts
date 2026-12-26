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
      for (let j = 0; j < marketFields.length; j++) {
        const quantities = flow[marketFields[j]]
        let value = 0
        for (let i = 0; i < quantities.length; i++)
          if (quantities[i]) value += quantities[i] * products[i].price
        row[4 + j] += value
      }
    }
  }
  return rows
}
