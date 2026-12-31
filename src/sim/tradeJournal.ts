import { defineTable } from '../storage/soa'
import type { baseIndex } from './baseIndex'
import type { Accounts } from './accounts'
import type { realPrices } from './chain'
import { YEAR } from './core'
import { type beginTradePeriod, recordDelivery } from './dutyPolicy'
import { marginPoster, tradeMargins } from './tradeMargin'
import type { Base, World } from './types'

const annual = YEAR / 30
const totals = defineTable({
  residents: Float64Array,
  household: Float64Array,
  gross: Float64Array,
  intermediate: Float64Array,
  gdp: Float64Array,
  real: Float64Array,
  knowledge: Float64Array,
  services: Float64Array,
  tradeOutput: Float64Array,
  tradeInputs: Float64Array,
  margin: Uint8Array,
  profit: Float64Array,
  exports: Float64Array,
  imports: Float64Array,
  customs: Float64Array,
})
const locations = defineTable({
  nation: Uint32Array,
  region: Uint32Array,
  price: Float64Array,
})
type Pages = {
  amounts: ReturnType<typeof totals.allocate>
  reset: Uint8Array
  sites: ReturnType<typeof locations.allocate>
}
const available = new WeakMap<World, Pages>()

// Statements retain no views. Only a completed closing can recycle its
// pages. The site's nation, body and deflator are refreshed even on the
// same day, independently of membership order and earlier ownership.
function acquire(w: World, size: number, count: number) {
  const pages = available.get(w)
  if (pages) {
    available.delete(w)
    if (pages.amounts.page.capacity >= size && pages.sites.page.capacity >= count) {
      pages.reset.fill(0)
      return pages
    }
  }
  const amounts = totals.allocate(size)
  return { amounts, reset: new Uint8Array(amounts.page.buffer), sites: locations.allocate(count) }
}

export type Journal = ReturnType<typeof openJournal>
export function openJournal(w: World, index: ReturnType<typeof baseIndex>, blank: () => Accounts) {
  const accounts: Accounts[] = []
  const nations: Record<string, number> = Object.create(null)
  const bodies: Record<string, number> = Object.create(null)
  const pages = acquire(w, Object.keys(w.factions).length + index.byBody.size, index.all.length)
  const sums = pages.amounts.columns
  const sites = pages.sites.columns
  function add(index: Record<string, number>, key: string, previous?: Accounts) {
    const id = accounts.length
    index[key] = id
    const a = previous ?? blank()
    accounts.push(a)
    if (previous) {
      // A merged nation can still receive a delivery on an old contract.
      sums.profit[id] = a.profit
      sums.exports[id] = a.exports
      sums.imports[id] = a.imports
      sums.customs[id] = a.customs
      sums.residents[id] = a.residents ?? 0
      sums.household[id] = a.household ?? 0
      sums.gross[id] = a.gross
      sums.intermediate[id] = a.intermediate
      sums.gdp[id] = a.gdp
      sums.real[id] = a.real
      sums.services[id] = a.services ?? 0
      sums.knowledge[id] = a.knowledge ?? 0
      sums.tradeOutput[id] = a.tradeOutput ?? 0
      sums.tradeInputs[id] = a.tradeInputs ?? 0
    }
    return a
  }
  function production(id: number, a: Accounts) {
    sums.exports[id] += a.exports
    sums.imports[id] += a.imports
    sums.household[id] += a.household!
    sums.real[id] += a.real
    sums.gross[id] += a.gross
    sums.intermediate[id] += a.intermediate
    sums.gdp[id] += a.gdp
  }
  function record(id: number, output: number, inputs: number, real: number) {
    sums.gross[id] += output * annual
    sums.intermediate[id] += inputs * annual
    sums.gdp[id] += (output - inputs) * annual
    sums.services[id] += (output - inputs) * annual
    sums.real[id] += real * annual
    sums.tradeOutput[id] += output * annual
    sums.tradeInputs[id] += inputs * annual
    sums.margin[id] = 1
    return accounts[id]
  }
  // Publish once, before CPI, chaining and policy read the closed period.
  function close() {
    for (let i = 0; i < accounts.length; i++) {
      const a = accounts[i]
      a.profit = sums.profit[i]
      a.exports = sums.exports[i]
      a.imports = sums.imports[i]
      a.customs = sums.customs[i]
      if (a.residents !== undefined || sums.residents[i]) a.residents = sums.residents[i]
      if (a.household !== undefined || sums.household[i]) a.household = sums.household[i]
      a.gross = sums.gross[i]
      a.intermediate = sums.intermediate[i]
      a.gdp = sums.gdp[i]
      a.real = sums.real[i]
      if (a.services !== undefined || sums.margin[i] || sums.services[i])
        a.services = sums.services[i]
      if (a.knowledge !== undefined || sums.knowledge[i]) a.knowledge = sums.knowledge[i]
      if (sums.margin[i]) {
        a.tradeOutput = sums.tradeOutput[i]
        a.tradeInputs = sums.tradeInputs[i]
      }
    }
    available.set(w, pages)
  }
  return { accounts, nations, bodies, sums, sites, index, add, production, record, close }
}

// Post in journal order, including domestic trades and third-party carriers.
// Site and product rows already have their own storage.
export function postJournal(
  w: World,
  prices: ReturnType<typeof realPrices>,
  indices: Map<Base, number>,
  trade: ReturnType<typeof beginTradePeriod>,
  journal: ReturnType<typeof openJournal>,
) {
  const margin = marginPoster(w, prices, indices, journal.record)
  const receipts = w.unposted
  if (!receipts?.length) return false
  const { accounts, nations, sites, index, sums } = journal
  const { all, rowById } = index
  let hasFreight = false
  for (let i = 0; i < receipts.length; i++) {
    const d = receipts[i]
    const left = rowById[d.from], right = rowById[d.to]
    const from = all[left], to = all[right]
    const seller = nations[d.seller],
      buyer = nations[d.buyer]
    const origin = sites.region[left],
      target = sites.region[right]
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
    margin(from, seller, origin, m.seller, m.inputs, sites.price[left])
    margin(to, buyer, target, m.importer, 0, sites.price[right])
    if (carrier !== undefined)
      margin(to, carrier, target, m.carrier, 0, sites.price[right])
  }
  return hasFreight
}
