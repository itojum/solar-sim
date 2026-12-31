import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { engine } from '../wasm/engine'
import { matchOffices, settleOffices } from './businessOfficeWasm'
import { position } from '../orbit/kepler'
import { staffingRatio } from './automation'
import { settleCash } from './business'
import { consumerIndex } from './cpi'
import { payLocals } from './invoices'
import { methodAutomation, retrofitRate } from './methods'
import { marketAccess } from './tradeAccess'
import type { Base, World } from './types'

// Cr per 30-day settlement. Unlike a household purchase, an office job
// replaces an expense that is already part of the client's factory bill.
export type BusinessOffice = {
  demand: number
  capacity: number
  sales: number
  purchases: number
  remoteSales: number
  remotePurchases: number
  imports: number
  exports: number
  outputVolume: number
  inputVolume: number
  extra?: number
  pending?: number
  requests?: Record<string, number>
}

function blank(): BusinessOffice {
  const office = {
    demand: 0,
    capacity: NaN,
    sales: 0,
    purchases: NaN,
    remoteSales: NaN,
    remotePurchases: 0,
    imports: 0,
    exports: 0,
    outputVolume: 0,
    inputVolume: 0,
  }
  office.capacity = office.purchases = office.remoteSales = 0
  return office
}

// Start each local book after recruitment used last month's order volume.
// The regional pooling ledger never owns or settles these orders itself.
export function openOfficeBook(b: Base) {
  if (b.businessOffice) {
    b.businessOffice.extra = 0
    b.businessOffice.pending = 0
    b.businessOffice.requests = undefined
  }
}

export function orderOfficeWork(b: Base, amount: number, name?: string) {
  const x = (b.businessOffice ??= blank())
  x.pending = (x.pending ?? 0) + amount
  if (name) {
    const requests = (x.requests ??= {})
    requests[name] = (requests[name] ?? 0) + amount
  }
}

// A partially filled book serves all local manufacturers pro rata.
export function deductOfficeInputs(b: Base) {
  const o = b.businessOffice
  if (!o?.purchases || !o.demand) return
  const delivered = o.purchases / o.demand
  for (const name in o.requests) {
    const shop = b.businesses?.[name]
    if (shop)
      shop.valueAdded = (shop.valueAdded ?? 0) - delivered * o.requests[name]
  }
}

export function officeWork(b: Base, reference: number, hours: number) {
  const x = b.businesses?.オフィス,
    o = b.businessOffice
  // Last month's domestic requests and exports are separate customers.
  const demand = o ? o.demand + o.remoteSales : 0
  const output =
    (Math.max(1e-9, jobFields.wage(x) || reference) *
      1.29 *
      (hours / 40) *
      retrofitRate(b, 'オフィス') *
      (1 + (x?.expansion ?? 0))) /
    (staffingRatio('オフィス', methodAutomation(b, 'オフィス', 1)) *
      (1 - (x?.robots?.share ?? 0)))
  return { demand, output: Math.max(1e-9, output) }
}

// Assume an interactive task requires a reply after one hour of work.
// Positions are in AU. One AU of light travel takes about 499 seconds.
export function remoteRate(from: Base, to: Base, day: number) {
  if (from.bodyId === to.bodyId) return 1
  const a = position(from.bodyId, day),
    b = position(to.bodyId, day)
  const distance = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  return 3600 / (3600 + 2 * 499 * distance)
}

function bandwidth(b: Base) {
  const m = b.serviceMarket?.情報通信
  if (!m?.need || b.blockade || b.stock.energy <= 0) return 0
  return Math.min(1, m.served / m.need)
}

function post(provider: Base, client: Base, amount: number) {
  const sale = provider.businessOffice!,
    cost = client.businessOffice!
  const volume = (amount * 100) / consumerIndex(provider)
  sale.sales += amount
  cost.purchases += amount
  sale.outputVolume += volume
  cost.inputVolume += volume
  if (provider !== client) {
    sale.remoteSales += amount
    cost.remotePurchases += amount
    if (provider.ownerId !== client.ownerId) {
      sale.exports += amount
      cost.imports += amount
    }
  }
}

export function clearOffices(
  w: World,
  bases: Base[],
  supplies: number,
  beforeClosing?: () => void,
) {
  const live = engine?.world
  const pendingSites: Base[] = []
  const staffed: Base[] = []
  const hosts: { b: Base; spare: number }[] = []
  const clients: Base[] = []
  for (const b of bases) {
    const pending = b.businessOffice?.pending
    if (pending == null) continue
    const extra = b.businessOffice?.extra ?? 0
    const requests = b.businessOffice?.requests
    const o = (b.businessOffice = blank())
    o.extra = extra
    o.requests = requests
    o.demand = pending
    const x = b.businesses?.オフィス
    if (x && jobFields.state(x) !== '閉鎖') staffed.push(b)
    if (live) {
      pendingSites.push(b)
      continue
    }
    if (x && jobFields.state(x) !== '閉鎖' && b.labor && b.stock.energy > 0) {
      const staff = Math.min(jobFields.workers(x) ?? 0, jobFields.trainedLimit(x) ?? Infinity)
      o.capacity =
        staff *
        officeWork(b, b.labor.reference, jobFields.hours(x) ?? 40).output *
        (b.plots?.オフィス?.active ?? 1) *
        (1 - (jobFields.strike(x) ?? 0)) *
        (1 - b.damage)
    }
    if (o.demand && o.capacity) post(b, b, Math.min(o.demand, o.capacity))
    const spare = (o.capacity - o.sales) * bandwidth(b)
    if (spare > 0) hosts.push({ b, spare })
    if (o.demand > o.purchases) clients.push(b)
  }

  if (live) {
    matchOffices(live, w, pendingSites)
    // Client ledgers consume the delivered quantities and can reuse all
    // the scratch space above. Read each updated cost only after this.
    beforeClosing?.()
    settleOffices(live, staffed, supplies, !!beforeClosing)
    return
  }
  for (const b of clients) {
    const o = b.businessOffice!
    let need = (o.demand - o.purchases) * bandwidth(b)
    for (const h of hosts) {
      if (need <= 0) break
      if (h.spare <= 0) continue
      const access = marketAccess(w, h.b.ownerId, b.ownerId)
      if (access === '全面禁輸' || access === '経済制裁') continue
      const rate = remoteRate(h.b, b, w.day)
      const used = Math.min(h.spare, need / rate)
      const delivered = Math.min(need, used * rate)
      h.spare -= used
      need -= delivered
      post(h.b, b, delivered)
    }
    // The unused allowance still goes to local contractors/rents as before.
    payLocals(b, (o.demand - o.purchases) * (1 - (o.extra ?? 0) / o.demand))
  }
  beforeClosing?.()
  for (const b of staffed) {
    const x = b.businesses!.オフィス,
      o = b.businessOffice!
    const expenses = supplies * o.sales
    const orders = o.demand + o.remoteSales
    x.newHire = undefined
    branchFacts.setRevenue(x, o.sales)
    const totalCost = branchFacts.setCost(
      x,
      (jobFields.payroll(x) ?? 0) + expenses + (beforeClosing ? (x.clientCost ?? 0) : 0),
    )
    branchFacts.setCapacity(
      x,
      Math.max(0.00001, Math.max(orders, totalCost) * 5),
    )
    branchFacts.setProfit(x, o.sales - totalCost)
    payLocals(b, expenses)
    settleCash(b, x)
    branchFacts.setLosses(
      x,
      branchFacts.profit(x) < 0 ? branchFacts.losses(x) + 1 : 0,
    )
    x.rate = orders ? (branchFacts.losses(x) >= 3 ? 0.8 : 1) : 0
    jobFields.setState(x, !orders ? '休止' : x.rate < 1 ? '減産' : '稼働')
    x.reason = !orders
      ? '企業の発注待ち'
      : x.rate < 1
        ? '赤字でシフト縮小'
        : o.sales < orders
          ? '受注が対応力を超過'
          : '企業の業務を受託'
  }
}
