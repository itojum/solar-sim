import * as jobFields from './workplaceColumns'
import { serviceIndustry, productIndustry } from '../data/industries'
import type { liveWorld } from '../wasm/live'
import type { Accounts } from './accounts'
import { START_DAY, YEAR, resources } from './core'
import { consumerIndex } from './cpi'
import { facilityName } from './factories'
import { services } from './services'
import { housingOutput } from './housing'
import { inputs } from './clientServices'
import { dockHeld } from './dockParts'
import { numericRow } from './numericRows'
import { workplaces } from './workplaces'
import type { Base, World } from './types'
import type { realPrices } from './chain'
import type { Audit } from './nationalAccounts'

const auditFields = [
  'operating',
  'commercial',
  'payroll',
  'cashPay',
  'inventory',
  'investment',
  'procurement',
  'wear',
  'loss',
  'receivables',
  'surplus',
] as const
const aggregateWidth = 25,
  siteWidth = 45,
  goodsWidth = 10

export function reconcileLedger(
  live: ReturnType<typeof liveWorld>,
  w: World,
  prices: ReturnType<typeof realPrices>,
  indices: Map<Base, number> | undefined,
  newAudit: () => Audit,
) {
  const positions = new Map<Accounts, number>()
  function aggregate(a: Accounts) {
    if (!positions.has(a)) positions.set(a, positions.size)
    a.sectors ??= numericRow(12)
  }
  const sites: { b: Base; offset: number }[] = []
  let words = 7 + 40 + 8 + 40 + 40 + 8
  for (const id in w.bases) {
    const b = w.bases[id]
    if (!b.plant || !b.accounts || b.status === 'abandoned') continue
    const nation = w.factions[b.ownerId].accounts!
    nation.audit ??= newAudit()
    aggregate(nation)
    aggregate(w.bodyAccounts![b.bodyId])
    sites.push({ b, offset: 0 })
    words +=
      siteWidth +
      workplaces(b.businesses).length * 4 +
      40 * goodsWidth +
      (b.plant.inputLots?.length ?? 0) +
      (b.serviceMarket ? services.length * 11 : 0)
  }
  if (!sites.length) return
  words += aggregateWidth * positions.size
  const header = 143
  const data = live.ledger(104, words, (row) => {
    row.set([
      YEAR / 30,
      Number((w.day - START_DAY) % 90 === 30),
      positions.size,
      prices.research,
      prices.trade,
      prices.infrastructure,
      prices.housing,
    ])
    row.set(productIndustry, 7)
    row.set(serviceIndustry, 47)
    row.set(prices.output, 55)
    row.set(prices.input, 95)
    row.set(prices.service, 135)
    let k = header
    for (const [a] of positions) {
      row[k++] = a.knowledge ?? 0
      row[k++] = a.services ?? 0
      row.set(a.sectors!, k)
      k += 12
      for (const key of auditFields) row[k++] = a.audit?.[key] ?? 0
    }
    const shopIds = new Map<string, number>()
    for (const site of sites) {
      const b = site.b,
        p = b.plant!,
        c = b.capital,
        office = b.businessOffice
      const shops = workplaces(b.businesses),
        books = b.businesses
      shopIds.clear()
      for (let j = 0; j < shops.length; j++) shopIds.set(shops[j].name, j)
      site.offset = k
      const lots = p.inputLots
      row[k] = positions.get(w.factions[b.ownerId].accounts!)!
      row[k + 1] = positions.get(w.bodyAccounts![b.bodyId])!
      row[k + 2] = shops.length
      row[k + 3] = (lots?.length ?? 0) / 3
      row[k + 4] = b.serviceMarket ? services.length : 0
      row[k + 5] = b.labor?.payroll ?? 0
      row[k + 6] = b.academy?.spent ?? 0
      row[k + 7] = (indices?.get(b) ?? consumerIndex(b)) || 100
      row[k + 8] = housingOutput(b)
      row[k + 9] = inputs(b)
      row[k + 10] = office?.sales ?? 0
      row[k + 11] = office?.purchases ?? 0
      row[k + 12] = office?.outputVolume ?? 0
      row[k + 13] = office?.inputVolume ?? 0
      row[k + 14] = b.infrastructure?.publicUnits ?? 0
      row[k + 15] = b.infrastructure?.publicCost ?? 0
      row[k + 16] = b.housing?.units ?? 0
      row[k + 17] = p.homeFood ?? 0
      row[k + 18] = p.publicOrders ?? 0
      row[k + 19] = p.privateOrders ?? 0
      row[k + 20] = c?.pending ?? 0
      row[k + 21] = c?.legacyWear ?? 0
      row[k + 22] = c?.depreciation ?? 0
      row[k + 23] = shopIds.get('研究所') ?? -1
      row[k + 24] = shopIds.get('共用設備') ?? -1
      row[k + 25] = shopIds.get('大学') ?? -1
      row[k + 26] = books?.大学?.revenue ?? 0
      row[k + 27] = shopIds.get('オフィス') ?? -1
      row[k + 28] = books?.オフィス?.clientCost ?? 0
      const price = live.state.address(p.price)
      const stock = live.state.address(p.stock)
      row[k + 43] = price
      row[k + 44] = stock
      k += siteWidth
      const delivered =
        office?.purchases && office.demand
          ? office.purchases / office.demand
          : 0
      for (const { name, shop: x } of shops) {
        row[k++] = 0 - (x.clientCost ?? 0)
        row[k++] = jobFields.state(x) === '閉鎖' ? 0 : (jobFields.payroll(x) ?? 0)
        row[k++] = jobFields.state(x) === '閉鎖' ? 0 : x.profit
        row[k++] = delivered * (office?.requests?.[name] ?? 0)
      }
      const stocks = (p.openingStock ??= Array.from(p.stock))
      for (let i = 0; i < 40; i++) {
        row[k++] = p.made[i]
        row[k++] = p.inputs[i]
        if (!price) row[k] = p.price[i]
        k++
        row[k++] = i < 5
          ? b.stock[resources[i]]
          : dockHeld(b, i) + (stock ? 0 : (p.stock[i] ?? 0))
        row[k++] = stocks[i]
        row[k++] = p.spoiled?.[i] ?? 0
        row[k++] = p.unpaid?.[i] ?? 0
        row[k++] = p.inputGrade?.[i] ?? 1
        row[k++] = p.outputGrade?.[i] ?? 1
        row[k++] = shopIds.get(facilityName(b, i)!) ?? -1
      }
      if (lots) {
        row.set(lots, k)
        k += lots.length
      }
      if (b.serviceMarket)
        for (const name of services) {
          const m = b.serviceMarket[name]
          row[k] = m.served
          row[k + 1] = m.remoteIn
          row[k + 2] = m.remoteOut
          row[k + 3] = m.price
          row[k + 4] = m.quality ?? 1
          row[k + 5] = m.remoteIncome
          row[k + 6] = m.clients?.sales ?? 0
          row[k + 7] = m.clients?.supplied ?? 0
          row[k + 8] = m.clients?.received ?? 0
          row[k + 9] = books?.[name]?.clientCost ?? 0
          row[k + 10] = shopIds.get(name) ?? -1
          k += 11
        }
    }
    if (k !== words) throw Error('産業別統計の列数が一致しません')
  })
  for (const [a, i] of positions) {
    let k = header + i * aggregateWidth
    a.knowledge = data[k++]
    a.services = data[k++]
    for (let j = 0; j < 12; j++) a.sectors![j] = data[k++]
    if (a.audit) for (const key of auditFields) a.audit[key] = data[k++]
  }
  for (const { b, offset } of sites) {
    const a = b.accounts!,
      p = b.plant!
    a.knowledge = data[offset + 29]
    a.services = data[offset + 30]
    const v = (a.sectors = numericRow(12))
    for (let j = 0; j < 12; j++) v[j] = data[offset + 31 + j]
    let k = offset + siteWidth
    for (const { shop } of workplaces(b.businesses)) {
      shop.valueAdded = data[k]
      k += 4
    }
    for (let i = 0; i < 40; i++)
      p.openingStock![i] = data[k + goodsWidth * i + 3]
    if (b.capital) {
      b.capital.lastInvestment = b.capital.pending
      b.capital.pending = 0
    }
  }
}
