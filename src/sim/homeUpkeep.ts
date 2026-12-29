import { dwelling } from './building'
import { YEAR } from './core'
import { material } from './materialId'
import type { Base } from './types'

// Quotes reserve material before construction. Only the later purchase
// uses actual household savings and the stock left by the builders.
export function homeUpkeep(sites: Base[], quoteOnly = false) {
  const rows: number[] = []
  const positions = new Map<Base, { held: number; used: number; due: number }>()
  if (sites.length) rows.push(dwelling, YEAR)
  for (const b of sites) {
    const p = b.plant,
      vintage = b.vintage,
      housing = vintage?.housing
    const eligible = !!p && !!b.households && !b.blockade
    const groups =
      !quoteOnly && eligible && b.kind === 'city'
        ? b.households!.groups
        : undefined
    const at = rows.length
    positions.set(b, { held: at + 12, used: at + 13, due: at + 17 })
    rows.push(
      +(b.kind === 'city'),
      +eligible,
      b.population,
      b.capacity,
      vintage?.day ?? 0,
      housing?.built ?? 0,
      housing?.units ?? 0,
      +!!b.openingContracts,
      p?.productionCost?.[material] ?? 0,
      p?.price[material] ?? 0,
      p?.salePrice?.[material] ?? 0,
      b.housing?.condition ?? 0,
      p?.stock[material] ?? 0,
      p?.used[material] ?? 0,
      b.infrastructure?.worksPaid ?? 0,
      p?.privateOrders ?? 0,
      groups?.length ?? 0,
      0,
      0,
    )
    if (groups) for (const g of groups) rows.push(g.savings, g.spent)
  }
  function post(data: Float64Array) {
    if (quoteOnly) return
    let at = 2
    for (const b of sites) {
      const p = b.plant
      if (b.kind === 'city' && b.housing) b.housing.condition = data[at + 11]
      if (p) {
        // Regional settlement can debit a warehouse with no local purchase.
        p.stock[material] = data[at + 12]
        p.used[material] = data[at + 13]
        if (data[at + 18] > 0) {
          if (b.infrastructure) b.infrastructure.worksPaid = data[at + 14]
          p.privateOrders = data[at + 15]
          let k = at + 19
          for (const g of b.households!.groups) {
            g.savings = data[k]
            k += 2
          }
        }
      }
      at += 19 + 2 * data[at + 16]
    }
  }
  return { rows, positions, post }
}
