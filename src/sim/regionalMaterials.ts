import { engine } from '../wasm/engine'
import { homeRepairs } from './building'
import { repairUnits } from './facilities'
import { material } from './materialId'
import type { District } from './regionalProduction'
import type { Faction } from './types'

// Work orders see the same store that the market used to decide imports.
// Reserve upkeep first, then construction and finally private home repairs.
// A share is a spending limit. A cancelled or unfunded project takes nothing.
export function reserveMaterials(d: District, f: Faction) {
  const { sites, works, worksTotal } = d
  const { repairs, homes } = d
  const live = engine?.world
  if (live) {
    for (let i = 0; i < sites.length; i++) {
      repairs[i] = repairUnits(sites[i], f)
      homes[i] = homeRepairs(sites[i])
    }
    const data = live.ledger(143, 1 + 4 * sites.length, (rows) => {
      rows[0] = worksTotal
      for (let i = 0; i < sites.length; i++) {
        const at = 1 + i * 4
        rows[at] = sites[i].plant!.stock[material]
        rows[at + 1] = repairs[i]
        rows[at + 2] = works[i]
        rows[at + 3] = homes[i]
      }
    })
    if (!data[0]) return
    // Building can reuse Wasm scratch. Keep the three opening values in
    // the district's reusable material buffer until every project has settled.
    const lots = (d.materialLots ??= new Float64Array(4 * sites.length))
    for (let i = 0; i < sites.length; i++) {
      const p = sites[i].plant!
      lots[4 * i] = p.stock[material]
      lots[4 * i + 1] = p.used[material]
      p.stock[material] = lots[4 * i + 2] = data[4 * i + 2]
    }
    return () => {
      const draw = live.ledger(144, lots.length, (rows) => {
        rows.set(lots)
        for (let i = 0; i < sites.length; i++)
          rows[4 * i + 3] = sites[i].plant!.stock[material]
      })
      for (let i = 0; i < sites.length; i++) {
        const p = sites[i].plant!
        p.stock[material] = draw[i * 4]
        p.used[material] = draw[i * 4 + 1]
      }
    }
  }
  let stock = 0,
    due = 0,
    housing = 0,
    short = false
  for (let i = 0; i < sites.length; i++) {
    const held = sites[i].plant!.stock[material]
    repairs[i] = repairUnits(sites[i], f)
    homes[i] = homeRepairs(sites[i])
    stock += held
    due += repairs[i]
    housing += homes[i]
    if (held < repairs[i] + works[i] + homes[i]) short = true
  }
  if (!short || !stock) return
  const coverage = (amount: number) => {
    if (!amount) return 0
    const offered = Math.min(stock, amount)
    stock -= offered
    return offered / amount
  }
  const repairShare = coverage(due)
  const buildShare = coverage(worksTotal)
  const homeShare = coverage(housing)
  const lots = (d.materialLots ??= new Float64Array(4 * sites.length))
  for (let i = 0; i < sites.length; i++) {
    const p = sites[i].plant!
    lots[4 * i] = p.stock[material]
    lots[4 * i + 1] = p.used[material]
    p.stock[material] = lots[4 * i + 2] =
      repairs[i] * repairShare + works[i] * buildShare + homes[i] * homeShare
  }
  return settleMaterials(sites, lots)
}

export function settleMaterials(sites: District['sites'], lots: Float64Array) {
  // The project pays where the work happened. Record the sale only at
  // the warehouse releasing the goods. Prefer local lots, then divide the
  // remaining draw among warehouses in proportion to their real surplus.
  return (warehouses?: Float64Array) => {
    // A different winner can change several other suppliers. Check all
    // remaining allowances before posting even the first withdrawal.
    if (warehouses?.length === 4 * sites.length) {
      let i = 0
      while (i < sites.length && sites[i].plant!.stock[material] === warehouses[i * 4 + 3]) i++
      if (i === sites.length) {
        for (let j = 0; j < i; j++) {
          const p = sites[j].plant!
          p.stock[material] = warehouses[j * 4]
          p.used[material] = warehouses[j * 4 + 1]
        }
        return
      }
    }
    let missing = 0,
      spare = 0
    for (let i = 0; i < sites.length; i++) {
      const p = sites[i].plant!
      const held = lots[4 * i],
        used = lots[4 * i + 1],
        limit = lots[4 * i + 2]
      const spent = Math.max(0, limit - p.stock[material])
      const local = Math.min(held, spent)
      p.stock[material] = held - local
      p.used[material] = used + local
      missing += spent - local
      spare += held - local
    }
    if (missing > 0 && spare > 0) {
      const share = Math.min(1, missing / spare)
      for (const site of sites) {
        const p = site.plant!
        const drawn = p.stock[material] * share
        p.stock[material] -= drawn
        p.used[material] += drawn
      }
    }
  }
}
