import type { liveWorld } from '../wasm/live'
import { chainOf, tradeIndex } from './chain'
import { consumerIndex } from './cpi'
import { resources, YEAR } from './core'
import type { Accounts } from './accounts'
import type { Base, World } from './types'
import { products } from './products'
import { numericRow } from './numericRows'

type Live = ReturnType<typeof liveWorld>

export function postMargins(
  live: Live,
  w: World,
  trade: number,
  indices: Map<Base, number>,
) {
  const receipts = w.unposted
  if (!receipts?.length) return
  const chain = chainOf(w)
  const ids = new Map<Accounts, number>()
  function id(a: Accounts) {
    let i = ids.get(a)
    if (i == null) ids.set(a, (i = ids.size))
    return i
  }
  function index(b: Base) {
    const known = indices.get(b)
    if (known !== undefined) return known
    const value = consumerIndex(b) || 100
    indices.set(b, value)
    return value
  }
  for (const d of receipts) {
    for (const key of [d.from, d.to]) {
      const b = w.bases[key]
      id(b.accounts!)
      id(w.bodyAccounts![b.bodyId])
    }
    id(w.factions[d.seller].accounts!)
    id(w.factions[d.buyer].accounts!)
    if (d.haulage) id(w.factions[d.haulage.owner].accounts!)
  }
  const out = live.ledger(
    121,
    5 + 11 * ids.size + 15 * receipts.length,
    (data) => {
      data.set([
        ids.size,
        YEAR / 30,
        trade,
        chain.volume[tradeIndex],
        chain.value[tradeIndex],
      ])
      let i = 5
      for (const a of ids.keys()) {
        data.set(
          [
            a.gross,
            a.intermediate,
            a.gdp,
            a.services ?? 0,
            a.real,
            a.tradeOutput ?? 0,
            a.tradeInputs ?? 0,
            a.sectors?.[5] ?? 0,
            a.audit?.operating ?? 0,
            a.audit?.surplus ?? 0,
            0,
          ],
          i,
        )
        i += 11
      }
      for (const d of receipts) {
        const from = w.bases[d.from],
          to = w.bases[d.to]
        data.set(
          [
            id(from.accounts!),
            id(w.factions[d.seller].accounts!),
            id(w.bodyAccounts![from.bodyId]),
            id(to.accounts!),
            id(w.factions[d.buyer].accounts!),
            id(w.bodyAccounts![to.bodyId]),
            d.haulage ? id(w.factions[d.haulage.owner].accounts!) : -1,
            index(from),
            index(to),
            d.value,
            d.goodsCr ?? d.value,
            d.materialsCr ?? 0,
            d.landedCr ?? d.value + d.tariff,
            d.tariff,
            d.haulage?.amount ?? 0,
          ],
          i,
        )
        i += 15
      }
    },
  )
  chain.volume[tradeIndex] = out[3]
  chain.value[tradeIndex] = out[4]
  for (const [a, k] of ids) {
    const i = 5 + 11 * k
    if (!out[i + 10]) continue
    a.gross = out[i]
    a.intermediate = out[i + 1]
    a.gdp = out[i + 2]
    a.services = out[i + 3]
    a.real = out[i + 4]
    a.tradeOutput = out[i + 5]
    a.tradeInputs = out[i + 6]
    ;(a.sectors ??= Array<number>(12).fill(0))[5] = out[i + 7]
    if (a.audit) {
      a.audit.operating = out[i + 8]
      a.audit.surplus = out[i + 9]
    }
  }
}

export function basicPrices(live: Live, w: World, sites: Base[]) {
  if (!sites.length) return
  const data = live.ledger(122, sites.length * resources.length * 14, (row) => {
    let k = 0
    for (const b of sites) {
      const market = w.markets?.[b.bodyId],
        index = w.factions[b.ownerId]?.priceTerms?.index ?? 1,
        p = b.plant!
      for (let i = 0; i < resources.length; i++) {
        const r = resources[i],
          delivery = p.deliveries?.[i]
        row.set(
          [
            b.stock[r],
            b.reserves[r],
            market?.prices[r] ?? products[i].price,
            market?.freight?.[r] ?? 0,
            products[i].price,
            index,
            p.lastBasicCost?.[i] || 0,
            p.price[i],
            p.freight?.[i] ?? 0,
            p.stockFreight?.[i] ?? 0,
            delivery?.share ?? 0,
            delivery?.net ?? 0,
            Number(!!delivery),
            0,
          ],
          k,
        )
        k += 14
      }
    }
  })
  let k = 0
  for (const b of sites) {
    const market = w.markets?.[b.bodyId],
      p = b.plant!
    for (let i = 0; i < resources.length; i++) {
      p.stock[i] = data[k]
      p.target[i] = data[k + 1]
      p.price[i] = data[k + 7]
      if (data[k + 13] || market?.freight || p.freight)
        (p.freight ??= numericRow(products.length))[i] = data[k + 3]
      k += 14
    }
  }
}
