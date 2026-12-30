import { operatingSites, type Workplace } from './workplaces'
import { orbitalCrew } from './orbitalService'
import type { Base, Business, World } from './types'
import { YEAR } from './core'
import { corporateTax } from './tax'
import { marketAccess } from './tradeAccess'
import { orderOfficeWork, remoteRate } from './businessOffice'
import { firstFactory } from './factories'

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
  telemetryBudget?: number
  telemetryPaid?: number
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
type Book = { tickets: Ticket[]; office: number; unfunded?: Workplace[] }
export const blankClientFlow = (): ClientFlow => ({
  budget: 0,
  bought: 0,
  sales: 0,
  supplied: 0,
  received: 0,
  telemetryBudget: undefined,
  softwareBudget: undefined,
  inquiries: undefined,
  foreignSales: undefined,
  telemetryPaid: undefined,
  softwarePaid: undefined,
})

// Monthly production settles every ticket before the next reservation.
// Direct callers may have several books open and get independent tickets.
const monthly = new WeakMap<Base, Book>()
export function reserveMonthlyClients(b: Base, debt?: Map<string, number>) {
  const book = reserveClients(
    b, debt, monthly.get(b) ?? { tickets: [], office: 0, unfunded: [] },
  )
  if (book) monthly.set(b, book)
  else monthly.delete(b)
  return book
}

// Reserve all budgets together. Only cash left after payroll, arrears
// and earmarked funds is available. No new credit is created here.
export function reserveClients(
  b: Base,
  debt?: Map<string, number>,
  book: Book = { tickets: [], office: 0 },
): Book | undefined {
  const market = b.serviceMarket
  if (!market || b.unmanned || !b.labor || !b.businesses) return
  book.office = 0
  const { tickets, unfunded } = book
  let count = 0, skipped = 0
  const data = (market.情報通信.clients = blankClientFlow()),
    finance = (market['金融・保険'].clients = blankClientFlow()),
    research = (market['教育・職業訓練'].clients = blankClientFlow())
  const remote = b.bodyId !== 'earth' && b.stock.energy > 0 && !b.blockade
  const officeScale = 1 + 0.1 * (b.institutions?.ai ?? 0)
  const sites = operatingSites(b)
  for (let i = 0; i < sites.length; i++) {
    const { name, shop: x, gear, items } = sites[i]
    x.clientCost = 0

    if (
      x.newHire ||
      x.state === '閉鎖' ||
      x.state === '休止' ||
      !x.workers ||
      name === '大学' ||
      name === '研究所' ||
      name === '商社'
    ) {
      x.serviceCoverage = undefined
      continue
    }
    const scale = Math.max(0, x.payroll ?? 0)
    const committed = Math.max(x.advanced ?? 0, x.float ?? 0)
    const free = Math.max(
      0,
      x.reserves -
        scale -
        (x.arrears ?? 0) -
        (x.customerFunds ?? 0) -
        (x.merchantDue ?? 0) -
        committed,
    )
    const level = gear?.levels.automation ?? 1
    const capital = x.capital
    const tools = gear?.tools ?? 2
    // Subscription and technology transfer are distinct recurring services.
    // The research itself has already been paid for by the academy.
    const software =
      name === '情報通信'
        ? 0
        : scale * 0.003 * tools + (capital?.digital ?? 0) * 0.012 * (30 / YEAR)
    // Off-world machine operators need diagnostics. Group raw measurements
    // with corporate IT so scarce network capacity is consumed only once.
    const telemetry =
      remote &&
      (items.length || name === '造船所' || name === '貨物輸送')
        ? scale * 0.015 * Math.min(1, tools / 2)
        : 0
    const it =
      name === '情報通信'
        ? 0
        : scale * (0.015 + 0.005 * level) + software + telemetry
    // IT alone proves positive demand. If the buyer has no uncommitted
    // cash, no additional quote can change this month's reservation.
    // Defer coverage until settlement: providers still work at last
    // month's productivity while this market is clearing.
    if (unfunded && free === 0 && it > 0) {
      unfunded[skipped++] = sites[i]
      data.softwareBudget ??= 0
      if (telemetry) data.telemetryBudget ??= 0
      continue
    }
    const sales = Math.max(0, x.turnoverTrend ?? x.revenue ?? 0)
    const equipment = capital ? capital.machines + capital.digital : 0
    const assets =
      equipment + (capital?.structure ?? 0) + (capital?.transport ?? 0)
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
        : sales * (0.004 + 0.002 * tools) +
          (assets * 0.006 +
            (debt?.get(name) ?? 0) * 0.012 +
            committed * 0.03) *
            (30 / YEAR)
    const office =
      name === 'オフィス' || items[0] >= firstFactory
        ? 0
        : (x.workers * b.labor.reference * 0.012 + 0.0015 * sales) / officeScale
    const need = it + bank + office + license
    if (!(need > 0)) {
      x.serviceCoverage = undefined
      continue
    }
    const share = free >= need ? 1 : free / need
    const t = (tickets[count++] ??= {
      shop: x,
      name,
      need,
      data: NaN,
      research: NaN,
      finance: NaN,
      office: NaN,
    })
    t.shop = x
    t.name = name
    t.need = need
    t.data = it * share
    t.research = license * share
    t.finance = bank * share
    t.office = office * share
    x.reserves -= need * share
    data.budget += t.data
    if (telemetry)
      data.telemetryBudget = (data.telemetryBudget ?? 0) + telemetry * share
    data.softwareBudget = (data.softwareBudget ?? 0) + software * share
    research.budget += t.research
    finance.budget += t.finance
    book.office += t.office
  }
  tickets.length = count
  if (unfunded) unfunded.length = skipped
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
  if (!hosts.length || !clients.length) return
  hosts.sort(
    (a, b) =>
      a.cost - b.cost ||
      (a.base.id < b.base.id ? -1 : a.base.id > b.base.id ? 1 : 0),
  )
  const local = new Map<string, typeof hosts>()
  for (const host of hosts) {
    const owner = host.base.ownerId
    const list = local.get(owner)
    if (list) list.push(host)
    else local.set(owner, [host])
  }
  // Access cannot change during a clearing. Keep one cursor per importing
  // country: a licence may run out, but cannot become available again.
  type Importer = { first: number; access: Map<string, boolean> }
  const importers = new Map<string, Importer>()
  function eligible(row: Importer, from: string, to: string) {
    if (from === to) return false
    const cached = row.access.get(from)
    if (cached !== undefined) return cached
    const access = marketAccess(w, from, to)
    const allowed = access !== '全面禁輸' && access !== '経済制裁'
    row.access.set(from, allowed)
    return allowed
  }
  for (const foreign of [false, true]) {
    // Capacity only falls. Skip exhausted suppliers in the sale pass,
    // retaining their original price rank for unfilled inquiries.
    const open = foreign
      ? hosts.filter(({ base }) => {
          const m = base.serviceMarket![k]
          return m.capacity - m.served - m.remoteOut > 0
        })
      : []
    let firstOpen = 0
    for (const b of clients) {
      const m = b.serviceMarket![k],
        flow = m.clients!
      const net = b.serviceMarket!.情報通信
      let budget =
        (flow.budget - flow.bought) *
        Math.min(1, net.served / Math.max(1, net.need))
      if (budget <= 1e-6) continue
      const limit = m.price / (m.quality ?? 1)
      let prospect: ClientFlow | undefined
      let importer: Importer | undefined
      if (foreign) {
        importer = importers.get(b.ownerId)
        if (!importer) {
          importer = { first: 0, access: new Map() }
          importers.set(b.ownerId, importer)
        }
        while (importer.first < hosts.length) {
          const { base: h, cost } = hosts[importer.first]
          if (cost > limit) break
          if (licensable(h, k) > 0 && eligible(importer, h.ownerId, b.ownerId)) {
            prospect = h.serviceMarket![k].clients
            break
          }
          importer.first++
        }
      }
      const offers = foreign ? open : local.get(b.ownerId)
      if (!offers) continue
      for (let j = foreign ? firstOpen : 0; j < offers.length; j++) {
        const { base: h, cost } = offers[j]
        if (cost > limit || budget <= 1e-6) break
        if (h === b) continue
        const seller = h.serviceMarket![k]
        const free = seller.capacity - seller.served - seller.remoteOut
        if (free <= 0) {
          if (foreign && j === firstOpen) firstOpen++
          continue
        }
        if (importer && !eligible(importer, h.ownerId, b.ownerId)) continue
        const direct = remoteRate(h, b, w.day)
        const rate =
          k === '情報通信' && direct < 1 ? relayRate(h, b, direct) : direct
        const n = Math.min(free * rate, budget / seller.price, licensable(h, k))
        post(h, b, k, n, rate)
        budget -= n * seller.price
      }
      // Assign the unfilled balance once. No money or goods change hands.
      if (prospect && budget > 1e-6)
        prospect.inquiries = (prospect.inquiries ?? 0) + budget
    }
  }
}

export function settleClients(b: Base, book: Book, closing = false) {
  const market = b.serviceMarket!
  const ratio = (k: Channel) => {
    const c = market[k].clients!
    return c.budget ? Math.min(1, c.bought / c.budget) : 0
  }
  const research = ratio('教育・職業訓練'),
    data = ratio('情報通信'),
    bank = ratio('金融・保険')
  const it = market.情報通信.clients!
  if (it.telemetryBudget) it.telemetryPaid = it.telemetryBudget * data
  it.softwarePaid = (it.softwareBudget ?? 0) * data
  const o = b.businessOffice
  const office = o?.demand ? Math.min(1, o.purchases / o.demand) : 0
  const { tickets, unfunded } = book
  if (unfunded)
    for (let i = 0; i < unfunded.length; i++) {
      const { shop: x, name } = unfunded[i]
      x.serviceCoverage = 0
      // Older ledgers can lack a cost field. As with a zero invoice below,
      // leave upcoming service accounts for their own cash settlement.
      if (
        x.cost == null &&
        !(closing && (Object.hasOwn(market, name) ||
          (name === 'オフィス' && b.businessOffice)))
      ) x.cost = 0
    }
  for (let i = 0; i < tickets.length; i++) {
    const t = tickets[i]
    const paid =
      research * t.research +
      data * t.data +
      bank * t.finance +
      office * t.office
    const x = t.shop
    x.reserves += Math.max(0, t.data + t.finance + t.research + t.office - paid)
    x.clientCost = paid
    x.serviceCoverage = Math.min(1, paid / t.need)
    if (
      closing &&
      (Object.hasOwn(market, t.name) ||
        (t.name === 'オフィス' && b.businessOffice))
    ) {
      // Release the paid part too. The upcoming cash settlement deducts
      // the full invoice through net profit, including this expense.
      x.reserves += paid
      continue
    }
    if (closing && paid > 0) {
      // Production has closed. Reverse only the excess tax withheld on
      // gross profit. The invoice itself was paid from the reservation.
      if (x.profit > 0)
        x.reserves += corporateTax(x.profit) - corporateTax(x.profit - paid)
      if (x.earningsTrend != null) x.earningsTrend -= 0.15 * paid
    }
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

// Orbital operators batch asynchronous jobs. The signal still has to
// travel both ways, but fewer round trips interrupt the provider's work.
export function relayRate(from: Base, to: Base, direct: number) {
  const crew = orbitalCrew(from) + orbitalCrew(to)
  const batch = 1 + Math.min(1, crew / 50)
  return (direct * batch) / (1 + direct * (batch - 1))
}
