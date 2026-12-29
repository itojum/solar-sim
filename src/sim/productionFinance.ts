import type { liveWorld } from '../wasm/live'
import { basicCosts } from './basicCosts'
import { cargoFunds } from './cargoFunds'
import { processingFunds } from './processingFunds'
import type { Base, World } from './types'

export function productionFinance(
  live: ReturnType<typeof liveWorld>,
  w: World,
  sites: Base[],
) {
  if (!sites.length) return
  const cargo = cargoFunds(w, sites)
  const suppliers = processingFunds(sites)
  const costs = basicCosts(w, sites)
  const links: number[] = []
  for (const [firm, src] of cargo.positions) {
    const dst = suppliers.positions.get(firm)
    if (dst) links.push(src.reserves, dst.reserves, src.advanced, dst.advanced)
  }
  const middle = 3 + cargo.rows.length
  const start = middle + suppliers.rows.length
  const end = start + costs.rows.length
  const data = live.ledger(245, end + links.length, (row) => {
    row.set([cargo.rows.length, suppliers.rows.length, costs.rows.length])
    row.set(cargo.rows, 3)
    row.set(suppliers.rows, middle)
    row.set(costs.rows, start)
    row.set(links, end)
  })
  cargo.post(data.subarray(3, middle))
  suppliers.post(data.subarray(middle, start))
  costs.post(data.subarray(start, end))
}
