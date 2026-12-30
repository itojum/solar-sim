import { environmentMonth } from './environmentMonth'
import { subsidyMonth } from './subsidyMonth'
import { inventoryPayroll } from './inventoryPayroll'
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
  const costs = basicCosts(w, sites, live)
  const links: number[] = []
  for (const [firm, src] of cargo.positions) {
    const dst = suppliers.positions.get(firm)
    if (dst) links.push(src.reserves, dst.reserves, src.advanced, dst.advanced)
  }
  run(live, 245, cargo, suppliers, costs, links)
  return cargo.limits
}

export function closeProductionFinance(
  live: ReturnType<typeof liveWorld>,
  w: World,
  employers: Base[],
) {
  const environment = environmentMonth(w)
  const grants = subsidyMonth(w, employers)
  const payroll = inventoryPayroll(w, employers)
  const links: number[] = []
  for (const [firm, dst] of payroll.positions) {
    const src = grants.positions.get(firm)
    if (src !== undefined) links.push(src, dst)
  }
  run(live, 246, environment, grants, payroll, links)
}

type Section = { rows: number[] | Float64Array; post(data: Float64Array): void }

// Each post consumes its output synchronously without starting a new ledger.
function run(
  live: ReturnType<typeof liveWorld>,
  kind: 245 | 246,
  first: Section,
  second: Section,
  third: Section,
  links: number[],
) {
  const middle = 3 + first.rows.length
  const start = middle + second.rows.length
  const end = start + third.rows.length
  const data = live.ledger(kind, end + links.length, (row) => {
    row.set([first.rows.length, second.rows.length, third.rows.length])
    row.set(first.rows, 3)
    row.set(second.rows, middle)
    row.set(third.rows, start)
    row.set(links, end)
  })
  first.post(data.subarray(3, middle))
  second.post(data.subarray(middle, start))
  third.post(data.subarray(start, end))
}
