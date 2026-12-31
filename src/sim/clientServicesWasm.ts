import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import type { Base, World } from './types'
import { channels, blankClientFlow } from './clientServices'
import { businessDebt } from './credit'
import { operatingSites } from './workplaces'
import { factoryItems, firstFactory } from './factories'
import { orderOfficeWork } from './businessOffice'
import { orbitalCrew } from './orbitalService'
import { corporateRate } from './tax'
import { serviceRoutes } from './serviceRoutes'

type Live = ReturnType<typeof liveWorld>
type Reservation = {
  b: Base
  shops: ReturnType<typeof operatingSites>
  offset: number
}
const reserveWidth = 22
const invoiceWidth = 11
// Reservations and final invoices bracket the service market. Copy only
// the five ticket fields that must survive its intervening Wasm calls.
export function reserveMarkets(live: Live, w: World, bases: Base[]) {
  const books: Reservation[] = []
  let words = 0,
    tickets = 0
  for (const b of bases) {
    if (!b.serviceMarket || b.unmanned || !b.labor || !b.businesses) continue
    const shops = operatingSites(b)
    books.push({ b, shops, offset: words })
    words += 12 + reserveWidth * shops.length
    tickets += shops.length
  }
  const result = live.ledger(154, words, (d) => {
    for (const { b, shops, offset } of books) {
      const debt = businessDebt(w.factions[b.ownerId].bank, b.id)
      d.set(
        [
          shops.length,
          b.labor!.reference,
          b.institutions?.ai ?? 0,
          +(b.bodyId !== 'earth' && b.stock.energy > 0 && !b.blockade),
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
        ],
        offset,
      )
      let k = offset + 12
      for (const { name, shop: x, gear } of shops) {
        const eligible =
          !x.newHire &&
          jobFields.state(x) !== '閉鎖' &&
          jobFields.state(x) !== '休止' &&
          !!jobFields.workers(x) &&
          name !== '大学' &&
          name !== '研究所' &&
          name !== '商社'
        if (!eligible) {
          d[k] = 0
          k += reserveWidth
          continue
        }
        const c = x.capital
        const items = factoryItems(name)
        d.set(
          [
            1,
            jobFields.workers(x) ?? 0,
            jobFields.payroll(x) ?? 0,
            jobFields.automation(gear?.levels) ?? 1,
            x.turnoverTrend ?? x.revenue ?? 0,
            c?.machines ?? 0,
            c?.digital ?? 0,
            c?.structure ?? 0,
            c?.transport ?? 0,
            jobFields.toolLevel(gear) ?? 2,
            x.advanced ?? 0,
            x.float ?? 0,
            debt?.get(name) ?? 0,
            x.reserves,
            x.arrears ?? 0,
            x.customerFunds ?? 0,
            x.merchantDue ?? 0,
            +(items.length > 0 || name === '造船所' || name === '貨物輸送'),
            +(name !== '情報通信'),
            +(name !== '教育・職業訓練'),
            +(name !== '金融・保険'),
            +!(name === 'オフィス' || items[0] >= firstFactory),
          ],
          k,
        )
        k += reserveWidth
      }
    }
  })
  const saved = new Float64Array(tickets * 5)
  let i = 0
  for (const { b, shops, offset } of books) {
    const m = b.serviceMarket!
    for (const [j, name] of channels.entries()) {
      const flow = blankClientFlow()
      flow.budget = result[offset + 4 + j]
      m[name].clients = flow
    }
    const it = m.情報通信.clients!
    if (result[offset + 10]) it.softwareBudget = result[offset + 8]
    if (result[offset + 11]) it.telemetryBudget = result[offset + 9]
    const office = result[offset + 7]
    if (office) {
      orderOfficeWork(b, office)
      b.businessOffice!.extra = office
    }
    let k = offset + 12
    for (const { shop: x } of shops) {
      x.clientCost = 0
      if (result[k] > 0) {
        x.reserves = result[k + 13]
        for (let j = 0; j < 5; j++) saved[i + j] = result[k + j]
      } else x.serviceCoverage = undefined
      k += reserveWidth
      i += 5
    }
  }
  return () => settleMarkets(live, books, saved)
}

function settleMarkets(live: Live, books: Reservation[], saved: Float64Array) {
  const words = 1 + books.length * 13 + (saved.length / 5) * invoiceWidth
  const data = live.ledger(156, words, (d) => {
    d[0] = corporateRate
    let k = 1,
      i = 0
    for (const { b, shops } of books) {
      const m = b.serviceMarket!,
        it = m.情報通信.clients!,
        o = b.businessOffice
      d[k++] = shops.length
      for (const name of channels) {
        const flow = m[name].clients!
        d[k++] = flow.budget
        d[k++] = flow.bought
      }
      d.set(
        [
          o?.demand ?? 0,
          o?.purchases ?? 0,
          it.telemetryBudget ?? 0,
          it.softwareBudget ?? 0,
        ],
        k,
      )
      k += 6
      for (const { shop: x, name } of shops) {
        if (!saved[i]) {
          d[k] = 0
          k += invoiceWidth
          i += 5
          continue
        }
        for (let j = 0; j < 5; j++) d[k + j] = saved[i + j]
        d.set(
          [
            x.reserves,
            x.profit,
            x.cost ?? 0,
            x.earningsTrend ?? NaN,
            +!!(Object.hasOwn(m, name) || (name === 'オフィス' && o)),
          ],
          k + 5,
        )
        i += 5
        k += invoiceWidth
      }
    }
  })
  let k = 1,
    i = 0
  for (const { b, shops } of books) {
    const it = b.serviceMarket!.情報通信.clients!
    if (it.telemetryBudget) it.telemetryPaid = data[k + 11]
    it.softwarePaid = data[k + 12]
    k += 13
    for (const { shop: x } of shops) {
      if (saved[i] > 0) {
        x.reserves = data[k + 5]
        x.clientCost = data[k]
        x.serviceCoverage = data[k + 10]
        if (!data[k + 9]) {
          x.profit = data[k + 6]
          x.cost = data[k + 7]
          if (x.earningsTrend != null) x.earningsTrend = data[k + 8]
        }
      }
      i += 5
      k += invoiceWidth
    }
  }
}

// Reuse body-pair propagation times and national access rules across all
// three channels. Preserve the host ID tie-break independently of city order.
export function remoteMarkets(live: Live, w: World, bases: Base[]) {
  const sites = bases.filter(
    (b) =>
      !b.blockade &&
      b.stock.energy > 0 &&
      channels.some((name) => b.serviceMarket?.[name]?.clients),
  )
  const { countries: owners, bodies, links } = serviceRoutes(sites, w)
  const rank = new Map(
    sites
      .map((b) => b.id)
      .sort()
      .map((id, i) => [id, i]),
  )
  const offset = 3 + links.length
  const data = live.ledger(155, offset + sites.length * 50, (d) => {
    d.set([sites.length, owners.size, bodies.size])
    d.set(links, 3)
    let k = offset
    for (const b of sites) {
      const m = b.serviceMarket!,
        a = b.academy
      d.set(
        [
          owners.get(b.ownerId)!,
          bodies.get(b.bodyId)!,
          rank.get(b.id)!,
          orbitalCrew(b),
          m.情報通信.served,
          m.情報通信.need,
          a?.researchers && a.spent > 0 ? a.spent : 0,
        ],
        k,
      )
      k += 7
      for (const name of channels) {
        const s = m[name],
          c = s?.clients
        if (c)
          d.set(
            [
              s.price,
              s.quality ?? 1,
              s.capacity,
              s.served,
              s.remoteOut,
              c.budget,
              c.bought,
              c.sales,
              c.supplied,
              c.received,
              c.foreignSales ?? NaN,
              s.exports ?? NaN,
              s.imports ?? NaN,
              c.inquiries ?? NaN,
            ],
            k,
          )
        else d.fill(0, k, k + 14)
        k += 14
      }
    }
  })
  let k = offset
  for (const b of sites) {
    k += 7
    for (const name of channels) {
      const s = b.serviceMarket![name],
        c = s?.clients
      if (c) {
        s.capacity = data[k + 2]
        c.bought = data[k + 6]
        c.sales = data[k + 7]
        c.supplied = data[k + 8]
        c.received = data[k + 9]
        if (!Number.isNaN(data[k + 10])) c.foreignSales = data[k + 10]
        if (!Number.isNaN(data[k + 11])) s.exports = data[k + 11]
        if (!Number.isNaN(data[k + 12])) s.imports = data[k + 12]
        if (!Number.isNaN(data[k + 13])) c.inquiries = data[k + 13]
      }
      k += 14
    }
  }
}
