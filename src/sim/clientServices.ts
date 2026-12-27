import type { Base, Business, World } from './types'
import { marketAccess } from './tradeAccess'
import { orderOfficeWork, remoteRate } from './businessOffice'
import { factoryItems, firstFactory } from './factories'

export const channels = ['情報通信', '金融・保険', '教育・職業訓練'] as const
type Channel = (typeof channels)[number]
export type ClientFlow = {
  budget: number
  bought: number
  sales: number
  supplied: number
  received: number
  foreignSales?: number
  inquiries?: number
  softwareBudget?: number
  softwarePaid?: number
}
type Ticket = {
  shop: Business
  name: string
  need: number
  data: number
  research: number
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

// Reserve all budgets together. Only cash left after payroll, arrears
// and earmarked funds is available. No new credit is created here.
export function reserveClients(
  b: Base,
  debt?: Map<string, number>,
): Book | undefined {
  const market = b.serviceMarket
  if (!market || b.unmanned || !b.labor || !b.businesses) return
  const book: Book = { tickets: [], office: 0 }
  const data = (market.情報通信.clients = blank()),
    finance = (market['金融・保険'].clients = blank()),
    research = (market['教育・職業訓練'].clients = blank())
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
    const sales = Math.max(0, x.turnoverTrend ?? x.revenue ?? 0)
    const capital = x.capital
    const equipment = capital ? capital.machines + capital.digital : 0
    const assets =
      equipment + (capital?.structure ?? 0) + (capital?.transport ?? 0)
    const tools = b.equipment?.[name]?.tools ?? 2
    // Subscription and technology transfer are distinct recurring services.
    // The research itself has already been paid for by the academy.
    const software =
      name === '情報通信'
        ? 0
        : scale * 0.004 * tools + (capital?.digital ?? 0) * 0.002
    const it =
      name === '情報通信' ? 0 : scale * (0.015 + 0.005 * level) + software
    const license =
      name === '教育・職業訓練'
        ? 0
        : Math.min(
            sales * 0.01,
            (scale * 0.003 + equipment * 0.0005) * Math.max(0, tools - 1),
          )
    // Payment processing, risk cover and loan servicing, excluding interest.
    const bank =
      name === '金融・保険'
        ? 0
        : sales * (0.006 + 0.004 * tools) +
          assets * 0.0008 +
          (debt?.get(name) ?? 0) * 0.001 +
          Math.max(x.advanced ?? 0, x.float ?? 0) * 0.005
    const office =
      name === 'オフィス' || factoryItems(name)[0] >= firstFactory
        ? 0
        : (x.workers * b.labor.reference * 0.012 + 0.003 * sales) /
          (1 + 0.1 * (b.institutions?.ai ?? 0))
    const need = it + bank + office + license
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
      research: license * share,
      finance: bank * share,
      office: office * share,
    }
    x.reserves -= need * share
    book.tickets.push(t)
    data.budget += t.data
    data.softwareBudget = (data.softwareBudget ?? 0) + software * share
    research.budget += t.research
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
    seller.clients!.foreignSales = (seller.clients!.foreignSales ?? 0) + amount
    seller.exports = (seller.exports ?? 0) + amount
    buyer.imports = (buyer.imports ?? 0) + amount
  }
}

// Licensing uses trained staff and a local stock of current research.
// A licence is not a second posting of the academy's expenditure.
function licensable(b: Base, k: Channel) {
  if (k !== '教育・職業訓練') return Infinity
  const a = b.academy
  if (!a?.researchers || !(a.spent > 0)) return 0
  const m = b.serviceMarket![k]
  return Math.max(0, a.spent - m.clients!.sales) / m.price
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
  post(b, b, k, Math.min(requested * share, licensable(b, k)), 1)
}

export function remoteClients(w: World, bases: Base[], k: Channel) {
  const hosts: { base: Base; cost: number }[] = []
  const clients: Base[] = []
  for (const b of bases) {
    const m = b.serviceMarket?.[k]
    if (!m?.clients || b.blockade || b.stock.energy <= 0 || !(m.price > 0))
      continue
    if (licensable(b, k) > 0 && (m.capacity > 0 || m.clients.sales > 0))
      hosts.push({ base: b, cost: m.price / (m.quality ?? 1) })
    if (m.clients.budget - m.clients.bought > 1e-6) clients.push(b)
  }
  if (!hosts.length) return
  hosts.sort(
    (a, b) =>
      a.cost - b.cost ||
      (a.base.id < b.base.id ? -1 : a.base.id > b.base.id ? 1 : 0),
  )
  for (const foreign of [false, true])
    for (const b of clients) {
      const m = b.serviceMarket![k],
        flow = m.clients!
      const net = b.serviceMarket!.情報通信
      let budget =
        (flow.budget - flow.bought) *
        Math.min(1, net.served / Math.max(1, net.need))
      let prospect: ClientFlow | undefined
      for (const { base: h, cost } of hosts) {
        if (cost > m.price / (m.quality ?? 1)) break
        if (budget <= 1e-6) break
        if (h === b || foreign !== (h.ownerId !== b.ownerId)) continue
        const seller = h.serviceMarket![k]

        if (foreign) {
          const access = marketAccess(w, h.ownerId, b.ownerId)
          if (access === '全面禁輸' || access === '経済制裁') continue
        }
        if (foreign && !prospect && licensable(h, k) > 0)
          prospect = seller.clients
        const rate = remoteRate(h, b, w.day)
        const free = seller.capacity - seller.served - seller.remoteOut
        if (free <= 0) continue
        const n = Math.min(free * rate, budget / seller.price, licensable(h, k))
        post(h, b, k, n, rate)
        budget -= n * seller.price
      }
      // Assign the unfilled balance once. No money or goods change hands.
      if (prospect && budget > 1e-6)
        prospect.inquiries = (prospect.inquiries ?? 0) + budget
    }
}

export function settleClients(b: Base, book: Book) {
  const market = b.serviceMarket!
  const ratio = (k: Channel) => {
    const c = market[k].clients!
    return c.budget ? Math.min(1, c.bought / c.budget) : 0
  }
  const research = ratio('教育・職業訓練'),
    data = ratio('情報通信'),
    bank = ratio('金融・保険')
  const it = market.情報通信.clients!
  it.softwarePaid = (it.softwareBudget ?? 0) * data
  const o = b.businessOffice
  const office = o?.demand ? Math.min(1, o.purchases / o.demand) : 0
  for (const t of book.tickets) {
    const paid =
      research * t.research +
      data * t.data +
      bank * t.finance +
      office * t.office
    const x = t.shop
    x.reserves += Math.max(0, t.data + t.finance + t.research + t.office - paid)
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
    (m?.['金融・保険'].clients?.bought ?? 0) +
    (m?.['教育・職業訓練'].clients?.bought ?? 0)
  )
}
