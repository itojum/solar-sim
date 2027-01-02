import { defineTable } from '../storage/soa'
import type { Accounts } from './accounts'
import type { realPrices } from './chain'
import { YEAR } from './core'
import { type beginTradePeriod, recordDelivery } from './dutyPolicy'
import { recordRegionalTrade } from './interestRegions'
import { marginPoster, tradeMargins } from './tradeMargin'
import type { Base, World } from './types'

const annual = YEAR / 30
const totals = defineTable({
  profit: Float64Array,
  exports: Float64Array,
  imports: Float64Array,
  customs: Float64Array,
})
type Columns = ReturnType<typeof totals.allocate>['columns']
type Aggregate = Accounts & { [position]: { id: number; sums: Columns } }
const position = Symbol('journal row')

// The legacy account API and the journal refer to the same cells. Keep
// the descriptors enumerable for JSON and structuredClone. A previous
// statement can outlive this closing, so never recycle its page.
function field(key: keyof Columns) {
  return {
    enumerable: true,
    configurable: true,
    get(this: Aggregate) {
      const { id, sums } = this[position]
      return sums[key][id]
    },
    set(this: Aggregate, value: number) {
      const { id, sums } = this[position]
      sums[key][id] = value
    },
  }
}
const fields = {
  profit: field('profit'),
  exports: field('exports'),
  imports: field('imports'),
  customs: field('customs'),
}

export function openJournal(w: World, bodiesCount: number, line: () => number[]) {
  const accounts: Accounts[] = []
  const nations: Record<string, number> = Object.create(null)
  const bodies: Record<string, number> = Object.create(null)
  const { columns: sums } = totals.allocate(Object.keys(w.factions).length + bodiesCount)
  function add(index: Record<string, number>, key: string, previous?: Accounts) {
    const id = accounts.length
    index[key] = id
    if (previous) {
      const a = previous
      // A merged nation's last statement may still receive a delivery.
      sums.profit[id] = a.profit
      sums.exports[id] = a.exports
      sums.imports[id] = a.imports
      sums.customs[id] = a.customs
      const row = (a as Aggregate)[position]
      if (row) {
        row.sums = sums
        row.id = id
      } else {
        Object.defineProperty(a, position, { value: { id, sums } })
        Object.defineProperties(a, fields)
      }
      accounts.push(a)
      return a
    }
    // Add shared accessors in serialization order. Replacing existing
    // scalar properties would put every new statement in dictionary mode.
    const a = {
      residents: 0, services: 0, knowledge: 0, household: 0, real: 0,
    } as Accounts
    Object.defineProperty(a, position, { value: { id, sums } })
    Object.defineProperty(a, 'customs', fields.customs)
    a.gdp = 0
    a.gross = 0
    a.intermediate = 0
    Object.defineProperty(a, 'exports', fields.exports)
    Object.defineProperty(a, 'imports', fields.imports)
    Object.defineProperty(a, 'profit', fields.profit)
    a.outgoing = line()
    a.incoming = line()
    a.audit = undefined
    a.sectors = undefined
    a.tradeOutput = undefined
    a.tradeInputs = undefined
    a.cpi = undefined
    accounts.push(a)
    return a
  }
  return { accounts, nations, bodies, sums, add }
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
  const margin = marginPoster(w, prices, indices)
  const receipts = w.unposted
  if (!receipts?.length) return false
  const { accounts, nations, bodies, sums } = journal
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
      if (trade) {
        recordDelivery(trade[d.buyer], d)
        if (w.incidents && d.quantity > 0) {
          recordRegionalTrade(trade[d.buyer], from, d.value)
          recordRegionalTrade(trade[d.seller], to, d.value)
        }
      }
    } else if (d.freight && d.quantity && d.from !== d.to) hasFreight = true
    const m = tradeMargins(d)
    margin(from, accounts[seller], accounts[origin], m.seller, m.inputs)
    margin(to, accounts[buyer], accounts[target], m.importer, 0)
    if (carrier !== undefined)
      margin(to, accounts[carrier], accounts[target], m.carrier, 0)
  }
  return hasFreight
}
