import type { Accounts, Deal } from './accounts'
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

// Volumes are the margins deflated by consumer prices, as for research. A
// quantity of "trade" has no unit that can be compared across goods.
export function bookMargins(
  w: World,
  prices: ReturnType<typeof realPrices>,
  deflators = new Map<Base, number>(),
  postReceipt?: (
    d: Deal, from: Base, to: Base, seller: Accounts, buyer: Accounts,
    origin: Accounts, destination: Accounts, carrier?: Accounts,
  ) => void,
  trace?: (d: Deal, from: Base, to: Base) => void,
  bilateral?: BilateralEntry,
) {
  const chain = chainOf(w)
  // Prices and quality are fixed while this journal is posted. Never
  // carry the index across closings, including a repeat on the same day.
  const post = (
    b: Base, f: Accounts, body: Accounts, output: number, inputs: number,
  ) => {
    const net = output - inputs
    if (!output && !inputs) return
    let index = deflators.get(b)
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
    record(b.accounts!, produced, consumed, margin, real)
    record(f, produced, consumed, margin, real)
    record(body, produced, consumed, margin, real)
    if (f.audit) {
      f.audit.operating += margin
      f.audit.surplus += margin
    }
  }
  const { byId } = baseIndex(w)
  const receipts = w.unposted ?? []
  const m = margins()
  for (let i = 0; i < receipts.length; i++) {
    const d = receipts[i]
    const from = byId.get(d.from)!, to = byId.get(d.to)!
    // A port can have changed hands on a long voyage. Use the contract
    // owner for the national entries and the port for the physical lot.
    const exporter = w.factions[d.seller]
    const foreign = d.seller !== d.buyer
    const importer = foreign ? w.factions[d.buyer] : exporter
    if (foreign && d.value > 0) bilateral?.(w, exporter, importer, d.value)
    const seller = exporter.accounts!, buyer = importer.accounts!
    const origin = w.bodyAccounts![from.bodyId]
    const destination = from.bodyId === to.bodyId ? origin : w.bodyAccounts![to.bodyId]
    const carrier = d.haulage && w.factions[d.haulage.owner].accounts!
    postReceipt?.(d, from, to, seller, buyer, origin, destination, carrier)
    tradeMargins(d, m)
    post(from, seller, origin, m.seller, m.inputs)
    post(to, buyer, destination, m.importer, 0)
    if (carrier) post(to, carrier, destination, m.carrier, 0)
    trace?.(d, from, to)
  }
}

function record(a: Accounts, output: number, inputs: number, margin: number, real: number) {
  a.gross += output
  a.intermediate += inputs
  a.gdp += margin
  a.services = (a.services ?? 0) + margin
  a.real += real
  a.tradeOutput = (a.tradeOutput ?? 0) + output
  a.tradeInputs = (a.tradeInputs ?? 0) + inputs
  const sectors = (a.sectors ??= Array<number>(12).fill(0))
  sectors[commerce] += real
}
