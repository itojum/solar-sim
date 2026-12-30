import type { Accounts, Deal, SalesJournal } from './accounts'
import { baseIndex } from './baseIndex'
import type { realPrices } from './chain'
import { chainOf, tradeIndex } from './chain'
import { YEAR } from './core'
import { consumerIndex } from './cpi'
import type { Base, Faction, World } from './types'

export type BilateralEntry = (w: World, seller: Faction, buyer: Faction, value: number) => void

// Value added by commerce and transport. Goods are valued at production where
// they were made and at the local price where they are used, so somebody earns
// the difference in between:
//   seller    invoice - goods sent at the port's price - materials - haulage
//   importer  goods received at the local price - invoice - duty
//   carrier   haulage fees on return legs, already charged to the seller
// Goods that never arrive reduce the seller's margin. Wages and insurance are
// value added; only goods burnt on the voyage are intermediate inputs.
const annual = YEAR / 30
const commerce = 5

function margins() {
  return { seller: NaN, inputs: NaN, importer: NaN, carrier: NaN }
}

export function tradeMargins(d: Deal, out = margins()) {
  const goods = d.goodsCr ?? d.value
  const fee = d.haulage?.amount ?? 0
  out.seller = d.value - goods
  out.inputs = (d.materialsCr ?? 0) + fee
  out.importer = (d.landedCr ?? d.value + d.tariff) - d.value - d.tariff
  out.carrier = fee
  return out
}

// Each margin is posted to a site, a nation and a body. Keep the numeric
// columns together through the closing, including the optional fields that
// would otherwise be rewritten on every sale. Initialize from the current
// ledger: adding a subtotal to GDP at the end rounds differently.
export class MarginRow {
  touched = false
  gross = NaN
  intermediate = NaN
  gdp = NaN
  services = NaN
  real = NaN
  output = NaN
  inputs = NaN
  sector = NaN
  operating = NaN
  surplus = NaN

  open(a: Accounts) {
    this.touched = false
    this.gross = a.gross
    this.intermediate = a.intermediate
    this.gdp = a.gdp
    this.services = a.services ?? 0
    this.real = a.real
    this.output = a.tradeOutput ?? 0
    this.inputs = a.tradeInputs ?? 0
    this.sector = a.sectors?.[commerce] ?? 0
    this.operating = a.audit?.operating ?? 0
    this.surplus = a.audit?.surplus ?? 0
  }

  post(output: number, inputs: number, margin: number, real: number) {
    this.touched = true
    this.gross += output
    this.intermediate += inputs
    this.gdp += margin
    this.services += margin
    this.real += real
    this.output += output
    this.inputs += inputs
    this.sector += real
  }

  close(a: Accounts) {
    if (!this.touched) return
    a.gross = this.gross
    a.intermediate = this.intermediate
    a.gdp = this.gdp
    a.services = this.services
    a.real = this.real
    a.tradeOutput = this.output
    a.tradeInputs = this.inputs
    const sectors = (a.sectors ??= Array<number>(12).fill(0))
    sectors[commerce] = this.sector
    if (a.audit) {
      a.audit.operating = this.operating
      a.audit.surplus = this.surplus
    }
  }
}

// Only detached numeric rows are reused. The account directory and all
// price/ownership bindings are local to a single posting.
const spare: MarginRow[] = []

// Volumes are the margins deflated by consumer prices, as for research. A
// quantity of "trade" has no unit that can be compared across goods.
export function bookMargins(
  w: World,
  prices: ReturnType<typeof realPrices>,
  deflators = new Map<Base, number>(),
  postReceipt?: (
    d: Deal, from: Base, to: Base, seller: Accounts, buyer: Accounts,
    origin: Accounts, destination: Accounts, carrier: Accounts | undefined, foreign: boolean,
  ) => void,
  trace?: (d: Deal, from: Base, to: Base, foreign: boolean) => void,
  bilateral?: BilateralEntry,
  journal?: SalesJournal,
  postTrade?: (d: Deal, foreign: boolean) => void,
) {
  const chain = chainOf(w)
  const receipts = w.unposted ?? []
  if (!receipts.length) return
  const ledger = new Map<Accounts, MarginRow>()
  function row(a: Accounts) {
    let totals = ledger.get(a)
    if (!totals) {
      totals = spare.pop() ?? new MarginRow()
      totals.open(a)
      ledger.set(a, totals)
    }
    return totals
  }
  // Prices and quality are fixed while this journal is posted. Never
  // carry the index across closings, including a repeat on the same day.
  const post = (
    b: Base, f: Accounts, body: Accounts, output: number, inputs: number,
    port?: SalesJournal['ports'][number],
  ) => {
    const net = output - inputs
    if (!output && !inputs) return
    let index = port?.deflator ?? deflators.get(b)
    if (index === undefined) {
      index = consumerIndex(b) || 100
      deflators.set(b, index)
    }
    const volume = (net * 100) / index
    chain.volume[tradeIndex] += volume
    chain.value[tradeIndex] += net
    // All three accounts post the same annualized amounts. Annualize
    // the margin itself to preserve the order of rounding.
    const real = volume * prices.trade * annual
    const margin = net * annual
    const produced = output * annual, consumed = inputs * annual
    const site = port?.local ?? row(b.accounts!)
    const country = port?.country ?? row(f)
    const planet = port?.planet ?? row(body)
    site.post(produced, consumed, margin, real)
    country.post(produced, consumed, margin, real)
    planet.post(produced, consumed, margin, real)
    if (f.audit) {
      country.operating += margin
      country.surplus += margin
    }
  }
  const { byId } = baseIndex(w)
  const m = margins()
  // Accounts and prices are ready only after domestic entries have closed.
  // Opening receipts (e.g. ships) still carry their original contract IDs.
  if (journal) for (const site of journal.ports) {
    const b = site.row.port
    site.body = w.bodyAccounts![b.bodyId]
    site.deflator = deflators.get(b)
    site.local = b.accounts && row(b.accounts)
    site.country = site.owner.accounts && row(site.owner.accounts)
    site.planet = site.body && row(site.body)
  }
  for (let i = 0; i < receipts.length; i++) {
    const d = receipts[i]
    let source, target
    if (journal && i >= journal.first && journal.rows[i - journal.first] === d) {
      const index = 2 * (i - journal.first)
      const a = journal.pairs[index]
      if (a >= 0) {
        source = journal.ports[a]
        target = journal.ports[journal.pairs[index + 1]]
      }
    }
    const from = source?.row.port ?? byId.get(d.from)!
    const to = target?.row.port ?? byId.get(d.to)!
    // A port can have changed hands on a long voyage. Use the contract
    // owner for the national entries and the port for the physical lot.
    const exporter = source?.owner ?? w.factions[d.seller]
    const foreign = d.seller !== d.buyer
    const importer = target?.owner ?? (foreign ? w.factions[d.buyer] : exporter)
    if (foreign && d.value > 0) bilateral?.(w, exporter, importer, d.value)
    const seller = exporter.accounts!, buyer = importer.accounts!
    const origin = source?.body ?? w.bodyAccounts![from.bodyId]
    const destination = target?.body ?? (from.bodyId === to.bodyId ? origin : w.bodyAccounts![to.bodyId])
    const carrier = d.haulage && w.factions[d.haulage.owner].accounts!
    postReceipt?.(d, from, to, seller, buyer, origin, destination, carrier, foreign)
    tradeMargins(d, m)
    post(from, seller, origin, m.seller, m.inputs, source)
    post(to, buyer, destination, m.importer, 0, target)
    if (carrier) post(to, carrier, destination, m.carrier, 0)
    trace?.(d, from, to, foreign)
    postTrade?.(d, foreign)
  }
  for (const [a, totals] of ledger) {
    totals.close(a)
    spare.push(totals)
  }
}
