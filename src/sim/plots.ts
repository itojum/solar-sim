import { branchRow } from './branchLedger'
import * as branchFacts from './branchFacts'
import { workingWeight } from './operatorMode'
import { newLot, cooperative, tradable } from './plotRecords'
export { cooperative } from './plotRecords'
import { trackEntry } from './entry'
import { factoryItems, firstPlant, facilityName } from './factories'
import type { Base, Business, World } from './types'

// Ten equal plots on an existing workshop, compressed by operator. An operator
// may hold a fraction of a plot.
// Empty owner denotes the local cooperative. No duplicate physical stock.
export type Lot = {
  operating?: { lender: string; balance: number; missed: number }
  // Subset of the workshop's equipment, never extra physical stock.
  equipment?: { lines: number; value: number }
  premium?: number
  method?: '標準' | '省電力'
  weight?: number
  employer?: import('./servicePlots').Employer
  owner: string
  units: number
  stopped?: boolean
  result: number
  made: number
  sales: number
}
export type Workshop = {
  sharedBridge?: number
  installed?: number
  track?: import('./entry').Track
  accounts?: Record<string, import('./ownerStock').StockAccount>
  ownerLoss?: number
  item: number
  lots: Lot[]
  active: number
  streak: number
  pledged: number
  book: number
  last?: number
}
export function splitLot(p: Workshop, from: string, to: string, units: number) {
  const seller = p.lots.find((x) => x.owner === from)
  if (
    !seller ||
    !tradable(units) ||
    units > seller.units ||
    from === to ||
    (!from && (p.pledged > 0 || seller.operating))
  )
    return false
  let buyer = p.lots.find((x) => x.owner === to)
  if (!buyer) {
    buyer = newLot(to, 0)
    p.lots.push(buyer)
  }
  seller.units -= units
  buyer.units += units
  if (!seller.units) p.lots.splice(p.lots.indexOf(seller), 1)
  refreshCapacity(p)
  return true
}
// Ten rights still sum to ten. Only the investor operates its additional lines.
export function refreshCapacity(p: Workshop, x?: Business) {
  let live = 0,
    extra = 0
  for (const l of p.lots) extra += l.equipment?.lines ?? 0
  if (extra && x) p.installed = 1 + (x.expansion ?? 0)
  const scale = Math.max(1 + extra, p.installed ?? 1)
  for (const l of p.lots) {
    if (extra)
      l.weight =
        ((scale - extra) * l.units + 10 * (l.equipment?.lines ?? 0)) / scale
    else if (l.weight !== undefined) l.weight = undefined
    if (!l.stopped) live += l.weight ?? l.units
  }
  p.active = live / 10
}
export function shareOf(p: Workshop, l: Lot) {
  return l.stopped || !p.active ? 0 : (l.weight ?? l.units) / (10 * p.active)
}
// Labor efficiency already reduced total output. Attribute the remaining
// output to staffed lines without reducing installed capacity a second time.
export function productionShare(p: Workshop, l: Lot) {
  if (p.item < 0 || p.lots.length < 2) return shareOf(p, l)
  let total = 0
  for (const branch of p.lots) total += workingWeight(branch)
  return total ? workingWeight(l) / total : 0
}
export function allocate(
  p: Workshop,
  b: Base,
  x: Business,
  sales = branchFacts.revenue(x) ?? 0,
  profit = branchFacts.profit(x),
) {
  allocateOutput(p, b, x, sales, profit)
  if (p.item < 0 || p.lots.length < 2 || !p.lots.every((l) => l.employer))
    return
  // Replace the payroll embedded in shared production costs with the
  // actual payroll of each employer. This reclassification sums to zero.
  for (const l of p.lots) {
    const share = p.active ? productionShare(p, l) : l.units / 10
    l.result += share * (x.payroll ?? 0) - (l.employer!.payroll ?? 0)
  }
}
function allocateOutput(
  p: Workshop,
  b: Base,
  x: Business,
  sales: number,
  profit: number,
) {
  const total = p.active * 10
  let made = b.plant?.made[p.item] ?? 0
  if (p.lots.length === 1 && total === 10) {
    const lot = p.lots[0]
    lot.made = made
    lot.sales = sales
    lot.result = profit
    return
  }
  if (p.accounts) {
    const common = profit - sales + (x.soldCost ?? 0) + (p.ownerLoss ?? 0)
    for (const l of p.lots) {
      if (!l.owner) continue
      const a = p.accounts[l.owner]
      const part = productionShare(p, l)
      l.made = made * part
      l.sales = a?.sales ?? 0
      l.result = (a?.margin ?? 0) + common * part
      sales -= l.sales
      profit -= l.result
    }
    const coop = p.lots[0].owner ? p.lots.find((l) => !l.owner)! : p.lots[0]
    coop.made = made * productionShare(p, coop)
    coop.sales = sales
    coop.result = profit
    return
  }
  let left = total || 10
  if (total && p.item >= 0 && p.lots.length > 1)
    left = p.lots.reduce((v, l) => v + workingWeight(l), 0)
  for (const l of p.lots) {
    const n = total
      ? p.item >= 0
        ? workingWeight(l)
        : l.stopped
          ? 0
          : (l.weight ?? l.units)
      : l.units
    const fraction = left ? n / left : 0
    l.made = made * fraction
    l.sales = sales * fraction
    l.result = profit * fraction
    made -= l.made
    sales -= l.sales
    profit -= l.result
    left -= n
  }
}
// The regular close supplies its own list of the previous month's liens.
// Restored worlds and independent calls must inspect all plots once.
export type Liens = { day: number; entries: Workshop[] }

export function closePlots(w: World, liens?: Liens) {
  const reuse = liens && liens.day + 30 === w.day
  if (liens) {
    liens.day = NaN
    const entries = liens.entries
    if (reuse) {
      for (let i = 0; i < entries.length; i++) {
        const p = entries[i]
        p.pledged = 0
        if (p.sharedBridge) p.sharedBridge = undefined
      }
    }
    entries.length = 0
  }
  for (const id in w.bases) {
    const b = w.bases[id]
    if (!reuse) for (const key in b.plots) {
      const plot = b.plots[key]
      plot.pledged = 0
      if (plot.sharedBridge) plot.sharedBridge = undefined
    }
    if (!b.businesses || !b.plant || b.status === 'abandoned') continue
    const lines = b.factories
    for (let k = -firstPlant; k < (lines?.length ?? 0); k++) {
      const name = k < 0 ? facilityName(b, k + firstPlant) : lines![k]
      if (!name) continue
      const item = factoryItems(name)[0],
        x = b.businesses[name]
      if (!(item >= 0) || !x) continue
      const row = branchRow(x)
      const firmCapacity = row ? branchFacts.capacityAt(row) : x.capacity
      if (!firmCapacity) continue
      const plots = (b.plots ??= {})
      const p = (plots[name] ??= cooperative(item))
      if (p.last === w.day) continue
      p.last = w.day
      const profit = row ? row.columns.profit[row.id] : x.profit
      const sales = (row ? branchFacts.revenueAt(row) : x.revenue) ?? 0
      p.book = x.capitalBase ?? firmCapacity
      p.streak =
        profit > 0 &&
        !x.subsidy &&
        !x.arrears &&
        x.state === '稼働' &&
        b.plant.made[item] > 0
          ? p.streak + 1
          : 0
      allocate(p, b, x, sales, profit)
      if (p.streak || p.track) trackEntry(p, w.day)
    }
  }
  for (const id in w.factions) {
    for (const loan of w.factions[id].bank?.book ?? []) {
      const p = w.bases[loan.base]?.plots?.[loan.name]
      if (p && loan.balance > 0) {
        if (liens && !p.pledged) liens.entries.push(p)
        p.pledged += loan.balance
        if (loan.bridge && p.item >= 0)
          p.sharedBridge = (p.sharedBridge ?? 0) + loan.balance
      }
    }
  }
}
