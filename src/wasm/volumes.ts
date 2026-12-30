import { chainOf, type realPrices } from '../sim/chain'
import { consumerBasket } from '../sim/cpi'
import { services } from '../sim/services'
import type { Base, World } from '../sim/types'
import type { Accounts } from '../sim/accounts'
import type { liveWorld } from './live'

const header = 297,
  siteWords = 332,
  totalWords = 10
function amounts(a: Accounts, data: Float64Array, i: number) {
  a.exports = data[i]
  a.imports = data[i + 1]
  a.household = data[i + 2]
  a.real = data[i + 3]
  a.gross = data[i + 4]
  a.intermediate = data[i + 5]
  a.gdp = data[i + 6]
}

export function volumes(
  live: ReturnType<typeof liveWorld>,
  w: World,
  prices: ReturnType<typeof realPrices>,
  sites: Base[],
  indices: Map<Base, number>,
) {
  const c = chainOf(w)
  const totals = new Map<Accounts, number>()
  for (const b of sites) {
    const nation = w.factions[b.ownerId].accounts!,
      body = w.bodyAccounts![b.bodyId]
    if (!totals.has(nation)) totals.set(nation, totals.size)
    if (!totals.has(body)) totals.set(body, totals.size)
  }
  const first = header + totals.size * totalWords
  const data = live.ledger(120, first + sites.length * siteWords, (d) => {
    d.set([
      ...prices.output,
      ...prices.input,
      ...prices.service,
      prices.research,
      prices.trade,
      prices.infrastructure,
      prices.housing,
    ])
    d.set(c.volume, 92)
    d.set(c.value, 184)
    for (let i = 0; i < consumerBasket.length; i++) {
      d[276 + i] = consumerBasket[i][0]
      d[286 + i] = consumerBasket[i][1]
    }
    d[296] = totals.size
    for (let j = 0; j < sites.length; j++) {
      const b = sites[j],
        p = b.plant
      let i = first + siteWords * j
      d[i++] = totals.get(w.factions[b.ownerId].accounts!)!
      d[i++] = totals.get(w.bodyAccounts![b.bodyId])!
      d[i++] = b.accounts!.residents!
      d[i++] = p ? (p.consumerBase ?? 0) : -1
      if (!p) continue
      for (const [key] of consumerBasket) d[i++] = p.quality?.[key] ?? 1
      for (const name of ['情報通信', '教育・職業訓練', '金融・保険'] as const)
        d[i++] = b.serviceMarket?.[name]?.remoteExpense ?? NaN
      d[i++] = b.housing?.imputed ?? 0
      for (const column of [
        p.made,
        p.inputs,
        p.outputGrade,
        p.inputGrade,
        p.price,
      ]) {
        for (let k = 0; k < 40; k++) d[i + k] = column?.[k] ?? 1
        i += 40
      }
      for (const name of services) {
        const m = b.serviceMarket?.[name],
          buyers = m?.clients
        d.set(
          [
            m?.served ?? 0,
            m?.remoteIn ?? 0,
            m?.remoteOut ?? 0,
            m?.quality ?? 1,
            buyers?.supplied ?? 0,
            buyers?.received ?? 0,
            m?.price ?? 0,
            m?.remoteIncome ?? 0,
            buyers?.sales ?? 0,
            buyers?.bought ?? 0,
            m?.exports ?? 0,
            m?.imports ?? 0,
          ],
          i,
        )
        i += 12
      }
      const o = b.businessOffice,
        x = b.infrastructure
      d.set(
        [
          0,
          b.serviceSales ?? 0,
          b.academy?.spent ?? 0,
          b.housing?.cash ?? 0,
          b.housing?.units ?? 0,
          0,
          Number(!!b.unmanned),
          p.household ?? 0,
          b.occupations?.inKind ?? 0,
          o?.sales ?? 0,
          o?.purchases ?? 0,
          o?.outputVolume ?? 0,
          o?.inputVolume ?? 0,
          o?.exports ?? 0,
          o?.imports ?? 0,
          x?.publicCost ?? 0,
          x?.privateCost ?? 0,
          x?.publicUnits ?? 0,
        ],
        i,
      )
    }
  })
  for (let i = 0; i < 92; i++) {
    c.volume[i] = data[92 + i]
    c.value[i] = data[184 + i]
  }
  for (const [a, k] of totals) {
    const i = header + k * totalWords
    amounts(a, data, i)
    a.residents = data[i + 7]
    if (w.cpiBase && data[i + 9]) a.cpi = data[i + 8]
  }
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j]
    if (!b.plant) continue
    const i = first + j * siteWords + 18
    amounts(b.accounts!, data, i)
    const index = data[i + 296]
    indices.set(b, index)
    if (w.cpiBase && b.accounts!.residents) b.accounts!.cpi = index
  }
}
