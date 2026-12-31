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
export function marginPoster<T>(
  w: World,
  prices: ReturnType<typeof realPrices>,
  deflators: Map<Base, number>,
  post: (row: T, output: number, inputs: number, real: number) => Accounts,
) {
  const chain = chainOf(w)
  // Prices and quality are fixed while this journal is posted. Never
  // carry the index across closings, including a repeat on the same day.
  return (
    b: Base,
    nation: T,
    body: T,
    output: number,
    inputs: number,
    price = NaN,
  ) => {
    const net = output - inputs
    if (!output && !inputs) return
    let index = Number.isNaN(price) ? deflators.get(b) : price
    if (index === undefined) {
      index = consumerIndex(b) || 100
      deflators.set(b, index)
    }
    const volume = (net * 100) / index
    chain.volume[tradeIndex] += volume
    chain.value[tradeIndex] += net
    const real = volume * prices.trade
    sector(record(b.accounts!, output, inputs, real), real)
    const f = post(nation, output, inputs, real)
    sector(f, real)
    sector(post(body, output, inputs, real), real)
    if (f.audit) {
      f.audit.operating += net * annual
      f.audit.surplus += net * annual
    }
  }
}

export function bookMargins(
  w: World,
  prices: ReturnType<typeof realPrices>,
  deflators = new Map<Base, number>(),
) {
  const post = marginPoster(w, prices, deflators, record)
  const receipts = w.unposted ?? []
  for (let i = 0; i < receipts.length; i++) {
    const d = receipts[i]
    const m = tradeMargins(d)
    const from = w.bases[d.from],
      to = w.bases[d.to]
    post(
      from,
      w.factions[d.seller].accounts!,
      w.bodyAccounts![from.bodyId],
      m.seller,
      m.inputs,
    )
    post(
      to,
      w.factions[d.buyer].accounts!,
      w.bodyAccounts![to.bodyId],
      m.importer,
      0,
    )
    if (d.haulage)
      post(
        to,
        w.factions[d.haulage.owner].accounts!,
        w.bodyAccounts![to.bodyId],
        m.carrier,
        0,
      )
  }
}

function record(a: Accounts, output: number, inputs: number, real: number) {
  a.gross += output * annual
  a.intermediate += inputs * annual
  a.gdp += (output - inputs) * annual
  a.services = (a.services ?? 0) + (output - inputs) * annual
  a.real += real * annual
  a.tradeOutput = (a.tradeOutput ?? 0) + output * annual
  a.tradeInputs = (a.tradeInputs ?? 0) + inputs * annual
  return a
}

function sector(a: Accounts, real: number) {
  const sectors = (a.sectors ??= Array<number>(12).fill(0))
  sectors[commerce] += real * annual
}
