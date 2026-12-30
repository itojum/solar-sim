import type { engine } from '../wasm/engine'
import { extension } from './basicCatalog'
import { capitalLedger } from './capital'
import { regionalBranches, payFromBranches, type Branches } from './firmBranches'
import type { replacementDesk } from './process'
import type { Base, Business, Faction } from './types'

type Monthly = NonNullable<typeof engine>['production']
type Desk = ReturnType<typeof replacementDesk>
const header = 6
const siteWords = 4
const branchWords = 17
const balanceColumn = 2, expansionColumn = 9

// Both columns are in the same renewal record for this workplace.
export function balanceLink(expansion: number) {
  return expansion < 0 ? -1 : expansion - expansionColumn + balanceColumn
}

const ticketWords = 4
const robotWords = 7
const cellWords = 3
type Grant = (
  b: Base,
  f: Faction | undefined,
  order: number,
  requested: number,
) => number

// At most one factory or communications order plus one routine order
// and one robot order per workplace. Pooled buyers always represent at
// least one branch. Only robot buyers need cell and loan records.
export function renewalWords(areas: number, sites: number, shops: number) {
  return (
    areas * header +
    sites * siteWords +
    shops * (branchWords + 2 * ticketWords + robotWords + cellWords)
  )
}

// One reusable order book per desk. Both purchases of the same firm must
// draw from the same balances and restore the same original equipment.
export class Renewal {
  private readonly sites: Base[] = []
  private readonly shops: Business[] = []
  private readonly pooled: (Business | undefined)[] = []
  private readonly weights: number[] = []
  private readonly owners: number[] = []
  private readonly tickets: number[] = []
  private readonly locations = new Map<Base, number>()
  private readonly positions = new Map<Business, number>()
  private start = 0
  private robotStart = 0
  private trades: string[] = []
  private data?: Float64Array

  reset() {
    this.data = undefined
    this.sites.length = this.shops.length = 0
    this.pooled.length = this.tickets.length = 0
    this.locations.clear()
    this.positions.clear()
  }

  private branch(
    site: Base,
    shop: Business,
    weight: number,
    pooled?: Business,
  ) {
    let owner = this.locations.get(site)
    if (owner === undefined) {
      owner = this.sites.length
      this.locations.set(site, owner)
      this.sites.push(site)
    }
    const id = this.shops.length
    this.positions.set(shop, id)
    this.shops.push(shop)
    this.owners[id] = owner
    this.weights[id] = weight
    this.pooled.push(pooled)
  }

  private order(
    b: Base,
    register: Branches | undefined,
    name: string,
    buyer: Business,
    kind: 0 | 1 | 2 | 'robot',
    bid: number,
    ratio = 0,
  ) {
    const group = register?.[name]
    let first = this.positions.get(group ? group[0].shop : buyer)
    if (first === undefined) {
      first = this.shops.length
      if (group) {
        for (let i = 0; i < group.length; i++) {
          const { site, shop, weight } = group[i]
          this.branch(site, shop, weight, i ? undefined : buyer)
        }
      } else this.branch(b, buyer, 1)
    }
    // A zero count identifies a direct purchase. Even a pooled company
    // with a single branch pays by the pro-rata rule.
    this.tickets.push(first, group?.length ?? 0)
    if (kind === 'robot') {
      // Units and original loan ratio, then cost, loan request, opening cash.
      this.tickets.push(bid, ratio, 0, 0, 0)
      const end = first + (group?.length ?? 1)
      for (let i = first; i < end; i++) {
        const r = this.shops[i].robots
        this.tickets.push(0, r?.units ?? 0, r?.value ?? 0)
      }
    } else this.tickets.push(kind, bid)
  }

  private index(shop: Business, field: number) {
    const id = this.positions.get(shop)
    return id === undefined ? -1 : this.start + id * branchWords + field
  }

  readonly cash = (shop: Business) => this.index(shop, balanceColumn)
  readonly expansion = (shop: Business) => this.index(shop, expansionColumn)

  pack(b: Base, desk: Desk, monthly: Monthly) {
    const register = regionalBranches(b)
    const { firms, buyers, buyerNames, bids } = desk.offers
    const names = b.factories ?? []
    for (let i = 0; i < names.length; i++) {
      if (!firms[i]) continue
      const x = b.businesses?.[names[i]]
      if (x) this.order(b, register, names[i], x, 0, firms[i])
    }
    const net = b.businesses?.情報通信
    if (net && desk.budget[21]) this.order(b, register, '情報通信', net, 1, 1)
    for (let i = 0; i < buyers.length; i++)
      this.order(b, register, buyerNames[i], buyers[i], 2, bids[i])

    const { owners, trades, robots, loans, robotPrice } = desk.offers
    this.trades = trades
    const ordinary = this.tickets.length
    for (let i = 0; i < owners.length; i++)
      this.order(b, register, trades[i], owners[i], 'robot', robots[i], loans[i])

    this.start = header + this.sites.length * siteWords
    const end = this.start + this.shops.length * branchWords
    const data = (this.data = monthly.allocate(end + this.tickets.length))
    data[0] = this.sites.length
    data[1] = this.shops.length
    data[2] = extension
    data[3] = 0
    data[4] = robotPrice
    data[5] = ordinary / ticketWords
    this.robotStart = end + ordinary
    for (let i = 0, at = header; i < this.sites.length; i++, at += siteWords) {
      const site = this.sites[i]
      data[at] = site.capital?.stock ?? 0
      data[at + 1] = site.capital?.legacyStock ?? 0
      data[at + 2] =
        site.industry ?? (site.unmanned ? 100 : site.population / 1000)
      data[at + 3] = 0
    }
    for (
      let i = 0, at = this.start;
      i < this.shops.length;
      i++, at += branchWords
    ) {
      const x = this.shops[i]
      const pit = x.pit?.pooled ? undefined : x.pit
      data[at] = this.owners[i]
      data[at + 1] = this.weights[i]
      data[at + 2] = x.reserves
      data[at + 3] = this.pooled[i]?.reserves ?? 0
      data[at + 4] = x.originalBase ?? -1
      data[at + 5] = x.capitalBase ?? 0
      data[at + 6] = x.payroll ?? 0
      data[at + 7] = x.revenue ?? 0
      data[at + 8] = x.cost ?? 0
      data[at + 9] = x.expansion ?? 0
      data[at + 10] = pit?.units ?? 0
      data[at + 11] = pit?.value ?? 0
      data[at + 12] = x.capital?.structure ?? 0
      data[at + 13] = x.capital?.machines ?? 0
      data[at + 14] = x.capital?.digital ?? 0
      data[at + 15] = x.capital?.transport ?? 0
      data[at + 16] = x.state === '閉鎖' ? -1 : 0
    }
    data.set(this.tickets, end)
    return { data, expansion: this.expansion, cash: this.cash }
  }

  post(b: Base, f: Faction | undefined, grant: Grant) {
    const data = this.data
    if (!data) return
    this.data = undefined
    for (let i = 0, at = header; i < this.sites.length; i++, at += siteWords) {
      if (!data[at + 3]) continue
      const ledger = capitalLedger(this.sites[i])
      ledger.stock = data[at]
      ledger.legacyStock = data[at + 1]
    }
    for (
      let i = 0, at = this.start;
      i < this.shops.length;
      i++, at += branchWords
    ) {
      const x = this.shops[i]
      const pooled = this.pooled[i]
      if (pooled) pooled.reserves = data[at + 3]
      x.reserves = data[at + 2]
      const action = data[at + 16]
      if (action <= 0) continue
      x.capitalBase = data[at + 5]
      if (data[at + 4] >= 0) x.originalBase = data[at + 4]
      if (action < 2) continue
      const c = (x.capital ??= {
        structure: 0,
        machines: 0,
        digital: 0,
        transport: 0,
      })
      c.structure = data[at + 12]
      c.machines = data[at + 13]
      c.digital = data[at + 14]
      c.transport = data[at + 15]
      x.expansion = data[at + 9]
      if (x.pit) x.pit.pooled = true
    }
    // The full invoice, installed units and book value do not depend on
    // how much the bank ultimately finances. Only cash can need correction.
    for (let at = this.robotStart, i = 0; at < data.length; i++) {
      const first = data[at]
      const count = data[at + 1]
      const branches = count || 1
      const requested = data[at + 5]
      const loan = requested > 0 ? grant(b, f, i, requested) : 0
      const cells = at + robotWords
      if (loan !== requested) {
        // Reapply the exact debit to pre-robot balances. Adding just the
        // difference would change rounding and pro-rata branch payments.
        const cost = data[at + 4]
        const cash = data[at + 6] + (loan - cost)
        if (count) {
          this.pooled[first]!.reserves = cash
          for (let k = 0; k < count; k++)
            this.shops[first + k].reserves = data[cells + k * cellWords]
          payFromBranches(b, this.trades[i], cost - loan)
        } else this.shops[first].reserves = cash
      }
      for (let k = 0; k < branches; k++) {
        const x = this.shops[first + k]
        const cell = cells + k * cellWords
        if (loan !== requested)
          data[this.start + (first + k) * branchWords + 2] = x.reserves
        if (!(data[cell + 1] > 0)) continue
        const r = (x.robots ??= { units: 0, value: 0, share: 0 })
        r.units = data[cell + 1]
        r.value = data[cell + 2]
      }
      at = cells + branches * cellWords
    }
    return data[3]
  }
}

export function prepareRenewal(b: Base, desk: Desk, monthly: Monthly) {
  const batch = (desk.offers.batch ??= new Renewal())
  return batch.pack(b, desk, monthly)
}
