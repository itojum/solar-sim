import type { Base, Business, World } from './types'
import { marketAccess } from './tradeAccess'
import { orderOfficeWork, remoteRate } from './businessOffice'
import { factoryItems, firstFactory } from './factories'

export const channels = ['情報通信', '金融・保険'] as const
type Channel = (typeof channels)[number]
export type ClientFlow = {
  budget: number
  bought: number
  sales: number
  supplied: number
  received: number
}
type Ticket = {
  shop: Business
  name: string
  need: number
  data: number
  finance: number
  office: number
}
type Book = { tickets: Ticket[]; office: number }
const blank = (): ClientFlow => ({
  budget: 0,
  bought: 0,
  sales: 0,
  supplied: 0,
  received: 0,
})

// Reserve the three budgets together. Only cash left after payroll, arrears
// and earmarked funds is available. No new credit is created here.
export function reserveClients(b: Base): Book | undefined {
  const market = b.serviceMarket
  if (!market || b.unmanned || !b.labor || !b.businesses) return
  const book: Book = { tickets: [], office: 0 }
  const data = (market.情報通信.clients = blank()),
    finance = (market['金融・保険'].clients = blank())
  for (const name in b.businesses) {
    const x = b.businesses[name]
    x.clientCost = 0

    if (
      x.newHire ||
      x.state === '閉鎖' ||
      x.state === '休止' ||
      !x.workers ||
      name === '大学' ||
      name === '研究所' ||
      name === '商社'
    )
      continue
    const scale = Math.max(0, x.payroll ?? 0)
    const level = b.equipment?.[name]?.levels.automation ?? 1
    const it = name === '情報通信' ? 0 : scale * (0.015 + 0.005 * level)
    const bank =
      name === '金融・保険'
        ? 0
        : Math.max(0, x.turnoverTrend ?? x.revenue ?? 0) * 0.003
    const office =
      name === 'オフィス' || factoryItems(name)[0] >= firstFactory
        ? 0
        : (x.workers * b.labor.reference * 0.012) /
          (1 + 0.1 * (b.institutions?.ai ?? 0))
    const need = it + bank + office
    if (!(need > 0)) {
      x.serviceCoverage = undefined
      continue
    }
    const free = Math.max(
      0,
      x.reserves -
        scale -
        (x.arrears ?? 0) -
        (x.customerFunds ?? 0) -
        (x.merchantDue ?? 0) -
        Math.max(x.advanced ?? 0, x.float ?? 0),
    )
    const share = Math.min(1, free / need)
    const t = {
      shop: x,
      name,
      need,
      data: it * share,
      finance: bank * share,
      office: office * share,
    }
    x.reserves -= need * share
    book.tickets.push(t)
    data.budget += t.data
    finance.budget += t.finance
    book.office += t.office
  }
  if (book.office) {
    orderOfficeWork(b, book.office)
    b.businessOffice!.extra = book.office
  }
  return book
}

function post(
  source: Base,
  target: Base,
  k: Channel,
  units: number,
  rate: number,
) {
  const seller = source.serviceMarket![k],
    buyer = target.serviceMarket![k]
  const amount = units * seller.price
  const volume = units * (seller.quality ?? 1)
  seller.clients!.sales += amount
  seller.clients!.supplied += volume
  seller.capacity = Math.max(0, seller.capacity - units / rate)
  buyer.clients!.bought += amount
  buyer.clients!.received += volume
  if (source.ownerId !== target.ownerId) {
    seller.exports = (seller.exports ?? 0) + amount
    buyer.imports = (buyer.imports ?? 0) + amount
  }
}

// Reserve household basics before dividing the remaining shifts pro rata.
export function localClients(b: Base, k: Channel) {
  const m = b.serviceMarket![k],
    flow = m.clients
  if (!flow?.budget || !(m.price > 0) || b.stock.energy <= 0) return
  const basic = Math.min(m.orders, m.basic ?? m.orders)
  const extra = Math.max(0, m.orders - basic)
  const requested = flow.budget / m.price
  const share = Math.min(
    1,
    Math.max(0, m.capacity - basic) / (extra + requested),
  )
  post(b, b, k, requested * share, 1)
}

export function remoteClients(w: World, bases: Base[], k: Channel) {
  const hosts: Base[] = []
  const clients: Base[] = []
  for (const b of bases) {
    const m = b.serviceMarket?.[k]
    if (!m?.clients || b.blockade || b.stock.energy <= 0 || !(m.price > 0))
      continue
    if (m.capacity - m.served - m.remoteOut > 1e-6) hosts.push(b)
    if (m.clients.budget - m.clients.bought > 1e-6) clients.push(b)
  }
  if (!hosts.length) return
  for (const foreign of [false, true])
    for (const b of clients) {
      const m = b.serviceMarket![k],
        flow = m.clients!
      const net = b.serviceMarket!.情報通信
      let budget =
        (flow.budget - flow.bought) *
        Math.min(1, net.served / Math.max(1, net.need))
      for (const h of hosts) {
        if (budget <= 1e-6) break
        if (h === b || foreign !== (h.ownerId !== b.ownerId)) continue
        const seller = h.serviceMarket![k]
        if (seller.price > m.price) continue
        if (foreign) {
          const access = marketAccess(w, h.ownerId, b.ownerId)
          if (access === '全面禁輸' || access === '経済制裁') continue
        }
        const rate = remoteRate(h, b, w.day)
        const free = seller.capacity - seller.served - seller.remoteOut
        if (free <= 0) continue
        const n = Math.min(free * rate, budget / seller.price)
        post(h, b, k, n, rate)
        budget -= n * seller.price
      }
    }
}

export function settleClients(b: Base, book: Book) {
  const market = b.serviceMarket!
  const ratio = (k: Channel) => {
    const c = market[k].clients!
    return c.budget ? Math.min(1, c.bought / c.budget) : 0
  }
  const data = ratio('情報通信'),
    bank = ratio('金融・保険')
  const o = b.businessOffice
  const office = o?.demand ? Math.min(1, o.purchases / o.demand) : 0
  for (const t of book.tickets) {
    const paid = data * t.data + bank * t.finance + office * t.office
    const x = t.shop
    x.reserves += Math.max(0, t.data + t.finance + t.office - paid)
    x.clientCost = paid
    x.serviceCoverage = Math.min(1, paid / t.need)
    x.cost = (x.cost ?? 0) + paid
    x.profit -= paid
  }
}
export function inputs(b: Base) {
  const m = b.serviceMarket
  return (
    (m?.情報通信.clients?.bought ?? 0) +
    (m?.['金融・保険'].clients?.bought ?? 0)
  )
}
