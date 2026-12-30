import type { Accounts, Deal } from './accounts'
import type { realPrices } from './chain'
import { chainOf, tradeIndex } from './chain'
import { YEAR } from './core'
import { consumerIndex } from './cpi'
import type { Base, World } from './types'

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

export function tradeMargins(d: Deal) {
  const goods = d.goodsCr ?? d.value
  const fee = d.haulage?.amount ?? 0
  return {
    seller: d.value - goods,
    inputs: (d.materialsCr ?? 0) + fee,
    importer: (d.landedCr ?? d.value + d.tariff) - d.value - d.tariff,
    carrier: fee,
  }
}

// Volumes are the margins deflated by consumer prices, as for research. A
// quantity of "trade" has no unit that can be compared across goods.
export function bookMargins(
  w: World,
  prices: ReturnType<typeof realPrices>,
  deflators = new Map<Base, number>(),
  postReceipt?: (w: World, d: Deal, from: Base, to: Base) => void,
) {
  const chain = chainOf(w)
  // Prices and quality are fixed while this journal is posted. Never
  // carry the index across closings, including a repeat on the same day.
  const post = (b: Base, nation: string, output: number, inputs: number) => {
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
    const f = w.factions[nation].accounts!
    // All three accounts post the same annualized amounts. Annualize
    // the margin itself to preserve the order of rounding.
    const real = volume * prices.trade * annual
    const margin = net * annual
    const produced = output * annual, consumed = inputs * annual
    record(b.accounts!, produced, consumed, margin, real)
    record(f, produced, consumed, margin, real)
    record(w.bodyAccounts![b.bodyId], produced, consumed, margin, real)
    if (f.audit) {
      f.audit.operating += margin
      f.audit.surplus += margin
    }
  }
  const receipts = w.unposted ?? []
  for (let i = 0; i < receipts.length; i++) {
    const d = receipts[i]
    const from = w.bases[d.from], to = w.bases[d.to]
    // Receipts and value added use disjoint accounts. Their entries can
    // share the same lookup, retaining journal order for both totals.
    postReceipt?.(w, d, from, to)
    const m = tradeMargins(d)
    post(from, d.seller, m.seller, m.inputs)
    post(to, d.buyer, m.importer, 0)
    if (d.haulage) post(to, d.haulage.owner, m.carrier, 0)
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
