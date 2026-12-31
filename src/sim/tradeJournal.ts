import { defineTable } from '../storage/soa'
import type { Accounts } from './accounts'
import type { realPrices } from './chain'
import { YEAR } from './core'
import { type beginTradePeriod, recordDelivery } from './dutyPolicy'
import { marginPoster, tradeMargins } from './tradeMargin'
import type { Base, World } from './types'

const annual = YEAR / 30
const totals = defineTable({
  profit: Float64Array,
  exports: Float64Array,
  imports: Float64Array,
  customs: Float64Array,
})
const pages = new WeakMap<World, ReturnType<typeof totals.allocate>>()

// The numeric page survives across closings, the IDs and account references
// do not. Services and offices may already have posted imports and exports.
function aggregateRows(w: World) {
  const accounts: Accounts[] = []
  const nations: Record<string, number> = Object.create(null)
  const bodies: Record<string, number> = Object.create(null)
  for (const key in w.factions) {
    const account = w.factions[key].accounts
    if (account) nations[key] = accounts.push(account) - 1
  }
  for (const key in w.bodyAccounts)
    bodies[key] = accounts.push(w.bodyAccounts[key]) - 1
  let table = pages.get(w)
  if (!table || table.page.capacity < accounts.length) {
    table = totals.allocate(Math.max(32, accounts.length * 2))
    pages.set(w, table)
  }
  const sums = table.columns
  for (let i = 0; i < accounts.length; i++) {
    const a = accounts[i]
    sums.profit[i] = a.profit
    sums.exports[i] = a.exports
    sums.imports[i] = a.imports
    sums.customs[i] = a.customs
  }
  return { accounts, nations, bodies, sums }
}

// Post in journal order, including domestic trades and third-party carriers.
// Site and product rows already have their own storage. Only aggregate
// scalars need to be published at the end of the batch.
export function postJournal(
  w: World,
  prices: ReturnType<typeof realPrices>,
  indices: Map<Base, number>,
  trade: ReturnType<typeof beginTradePeriod>,
) {
  const margin = marginPoster(w, prices, indices)
  const receipts = w.unposted
  if (!receipts?.length) return false
  const { accounts, nations, bodies, sums } = aggregateRows(w)
  let hasFreight = false
  for (let i = 0; i < receipts.length; i++) {
    const d = receipts[i]
    const from = w.bases[d.from],
      to = w.bases[d.to]
    const seller = nations[d.seller],
      buyer = nations[d.buyer]
    const origin = bodies[from.bodyId],
      target = bodies[to.bodyId]
    const source = from.accounts!,
      destination = to.accounts!
    const carrier = d.haulage ? nations[d.haulage.owner] : undefined
    if (d.haulage) {
      if (carrier === undefined) throw new Error('missing carrier account')
      const fee = d.haulage.amount * annual
      sums.profit[carrier] += fee
      destination.profit += fee
      sums.profit[target] += fee
    }
    const profit = d.profit * annual
    source.profit += profit
    sums.profit[seller] += profit
    sums.profit[origin] += profit
    if (d.seller !== d.buyer) {
      const value = d.value * annual
      const duty = d.tariff * annual
      source.exports += value
      sums.exports[seller] += value
      sums.exports[origin] += value
      source.outgoing[d.item] += value
      accounts[seller].outgoing[d.item] += value
      accounts[origin].outgoing[d.item] += value
      destination.imports += value
      sums.imports[buyer] += value
      sums.imports[target] += value
      destination.customs += duty
      sums.customs[buyer] += duty
      sums.customs[target] += duty
      destination.incoming[d.item] += value
      accounts[buyer].incoming[d.item] += value
      accounts[target].incoming[d.item] += value
      if (trade) recordDelivery(trade[d.buyer], d)
    } else if (d.freight && d.quantity && d.from !== d.to) hasFreight = true
    const m = tradeMargins(d)
    margin(from, accounts[seller], accounts[origin], m.seller, m.inputs)
    margin(to, accounts[buyer], accounts[target], m.importer, 0)
    if (carrier !== undefined)
      margin(to, accounts[carrier], accounts[target], m.carrier, 0)
  }
  for (let i = 0; i < accounts.length; i++) {
    const a = accounts[i]
    a.profit = sums.profit[i]
    a.exports = sums.exports[i]
    a.imports = sums.imports[i]
    a.customs = sums.customs[i]
  }
  return hasFreight
}
