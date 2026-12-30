import { operatingSites } from './workplaces'
import { investable } from './investmentCash'
import { borrower, payFromBranches } from './firmBranches'
import { efficiencyGrade } from '../data/efficiency'
import { bookRobots, replacement } from './capital'
import { borrowForProject, projectCredit } from './credit'
import { installRobots, robotOrder, robotWorth } from './robots'
import { factoryLayout, factorySites, firstFactory } from './factories'
import type { ProductionLine } from './products'
import type { Renewal } from './monthlyRenewal'
import type { Base, Business, Faction } from './types'

type Recipe = [number, number][]
// Better yields reduce scrap, while actuators, sensors and inference draw
// more electricity. These tables are compiled once, never per closing.
export function compileMethod(
  recipe: Recipe,
  level: number,
  item: number,
): Recipe {
  if (level <= 1 || item < 15) return recipe
  const grade = efficiencyGrade(level)
  const depth = (grade - 1) / 4
  const output = recipe.map(([id, units]): [number, number] => {
    if (id === 2) return [id, units * (1 + depth * 0.28)]
    if (id === 21 || id === 24) return [id, units * (1 + depth * 0.23)]
    return [id, units * (1 - depth * (id === 3 ? 0.02 : 0.09))]
  })
  // Automated diagnostics and sterile culture machinery for advanced drugs.
  if (item === 28 && grade > 2) output.push([25, 0.006 * (grade - 2)])
  return output
}

// A sustained local order book builds a trained supplier network. Base this
// on actual batches, local inputs and scale, not a permanent national bonus.
export function learnCluster(
  b: Base,
  name: string,
  i: number,
  rate: number,
  catalog: { recipe: Recipe }[],
  lines: number,
  gear = b.equipment?.[name],
) {
  const p = b.plant
  if (!gear || !p) return
  const output = p.made[i]
  let links = 0,
    local = 0
  if (output > 0)
    for (const [j, amount] of catalog[i].recipe) {
      if (j < 5) continue
      links++
      local += Math.min(1, p.made[j] / (output * amount))
    }
  const depth = Math.min(1, output / Math.max(1e-6, 1.25 * rate * lines))
  const supply = links ? local / links : 0
  const target =
    depth * (0.45 + 0.35 * supply + 0.2 * Math.min(1, lines / 1500))
  const old = gear.cluster ?? 0
  gear.cluster = old + (target - old) * (target > old ? 0.035 : 0.015)
}

type Snapshot = {
  active: ProductionLine[]
  suspended: number[]
  installed: Uint8Array
}

// Per-closing scratch. Companies bid only for replacements they can pay
// for. A short delivery draws the same fraction of each customer's budget.
export function replacementDesk() {
  const budget = new Float64Array(40)
  // Routine replacement of structures, instruments and electrical plant.
  const shares = [
    [15, 0.12],
    [16, 0.05],
    [17, 0.08],
    [22, 0.14],
    [23, 0.09],
    [24, 0.19],
    [25, 0.12],
    [27, 0.06],
    [33, 0.15],
  ]
  const buyerNames: string[] = []
  const buyers: Business[] = []
  const bids: number[] = []
  const owners: Business[] = []
  const robots: number[] = []
  const loans: number[] = []
  const trades: string[] = []
  let robotPrice = 0
  const firms = new Float64Array(40)
  const delivered = new Float64Array(40)
  const offers = {
    firms, buyers, bids, buyerNames, owners, robots, loans, trades,
    get robotPrice() { return robotPrice },
    batch: undefined as Renewal | undefined,
  }
  // Robots wanted by firms that would buy once the price has come down.
  let interest = 0,
    offered = 0
  // Banks finance robots on the terms of any other equipment: up to 45% of the
  // price, repaid over the four years in which the robots earn it back.
  function order(
    b: Base,
    lines: number,
    reference = Infinity,
    f?: Faction,
    equipmentLimit?: number,
    snapshot?: Snapshot,
  ) {
    offers.batch?.reset()
    const p = b.plant
    let buyerCount = 0
    let ownerCount = 0
    interest = offered = 0
    budget.fill(0)
    delivered.fill(0)
    const names = b.factories ?? []
    const plants = factoryLayout(b)
    const sites = operatingSites(b)
    const producers = factorySites(sites)
    if (snapshot) {
      snapshot.installed.set(plants.installed)
      snapshot.suspended.length = 0
    }
    let total = 0
    const purchasing = p?.price[25]
    for (let j = 0; j < names.length; j++) {
      const name = names[j]
      const i = plants.items[j], site = i >= 5 ? producers[i] : undefined
      const x = site ? site.shop : b.businesses?.[name]
      const gear = site ? site.gear : b.equipment?.[name]
      if (snapshot && i >= 5) {
        const line = snapshot.active[i]
        line.shop = x
        line.gear = gear
        line.workplace = site
        if (i >= firstFactory && x?.state === '休止') snapshot.suspended.push(i)
      }
      if (!purchasing) continue
      const level = gear?.levels.automation ?? 1
      const spare = level > 1 && x ? investable(x, 'renewal') : 0
      firms[j] =
        level > 1
          ? Math.min(
              0.018 * spare,
              (0.08 *
                lines *
                (level - 1) *
                (x?.rate ?? 0) *
                plants.sizes[j]) /
                plants.total,
            )
          : 0
      total += firms[j]
    }
    if (!p || !purchasing) {
      buyers.length = owners.length = 0
      firms.fill(0)
      return producers
    }
    budget[25] = (0.35 * total) / p.price[25]
    budget[26] = (0.65 * total) / p.price[26]
    const net = b.businesses?.情報通信
    const automation = efficiencyGrade(
      b.equipment?.情報通信?.levels.automation ?? 1,
    )
    if (net && net.state !== '閉鎖' && !net.arrears && automation > 1) {
      const data = Math.min(
        0.018 * investable(net, 'renewal'),
        0.07 * lines * (automation - 1) * net.rate,
      )
      budget[21] = (0.5 * data) / p.price[21]
      budget[22] = (0.2 * data) / p.price[22]
      budget[24] = (0.3 * data) / p.price[24]
    }
    robotPrice = p.price[26]
    let renewal = 0
    for (let i = 0; i < sites.length; i++) {
      const { name, shop: x, gear } = sites[i]
      if (x.state === '閉鎖' || x.arrears) continue
      const previousSales = x.openingSales ?? x.revenue ?? 0
      const routine = previousSales && x.workers && name !== '研究所' && name !== '大学'
      const canAutomate = x.reserves > (x.payroll ?? 0)
      if (!routine && !canAutomate) continue
      // Both quotes use the same pre-purchase cash. An empty account
      // cannot secure a robot loan and does not submit a replacement bid.
      const available = investable(x, 'renewal')
      if (available <= 0) continue
      if (canAutomate) {
        const wanted = robotOrder(b, name, x, gear?.levels.automation ?? 1)
        if (wanted > 0) {
          const worth = robotWorth(x)
          const cash = 0.1 * available
          const loan =
            f && cash > 0 && (robotPrice <= worth || reference <= worth)
              ? Math.min(
                  (cash * 45) / 55,
                  projectCredit(borrower(b, name), f, name, false, equipmentLimit),
                )
              : 0
          const funds = cash + loan
          if (funds > 0 && robotPrice <= worth) {
            const units = Math.min(wanted, funds / robotPrice)
            owners[ownerCount] = x
            robots[ownerCount] = units
            loans[ownerCount] = loan / funds
            trades[ownerCount++] = name
            budget[26] += units
          } else if (funds > 0 && reference <= worth) {
            const units = Math.min(wanted, funds / worth)
            interest += units
            offered += units * worth
          }
        }
      }
      if (!routine) continue
      const bid = Math.min(0.09 * available, 0.13 * previousSales)
      buyerNames[buyerCount] = name
      buyers[buyerCount] = x
      bids[buyerCount++] = bid
      renewal += bid
    }
    // Only the object arrays determine the lengths of the settlement
    // loops. Overwrite their companion rows at the next order.
    buyers.length = buyerCount
    owners.length = ownerCount
    for (const [i, weight] of shares)
      if (p.price[i] > 0) budget[i] += (renewal * weight) / p.price[i]
    return producers
  }
  // How many robots wait for a lower price, and the mean price they are worth.
  function waiting() {
    return { units: interest, worth: interest ? offered / interest : 0 }
  }
  function renew(b: Base, name: string, x: Business, cost: number) {
    x.reserves -= cost
    const sites = payFromBranches(b, name, cost)
    if (!sites) return replacement(b, x, cost)
    for (const { site, shop, weight } of sites)
      replacement(site, shop, cost * weight)
  }
  type Bill = { factory: number; network: number; routine: number }
  function settleReplacements(b: Base, bill?: Bill) {
    const names = b.factories ?? []
    let paid = 0
    const share = bill?.factory ?? 0.35 * delivered[25] + 0.65 * delivered[26]
    for (let j = 0; j < names.length; j++) {
      if (!firms[j]) continue
      const x = b.businesses?.[names[j]]
      if (x) {
        const value = firms[j] * share
        paid += value
        renew(b, names[j], x, value)
      }
    }
    const net = b.businesses?.情報通信
    if (net && budget[21]) {
      let value = bill?.network ?? 0
      if (!bill)
        for (const i of [21, 22, 24])
          value +=
            delivered[i] *
            budget[21] *
            b.plant!.salePrice![21] *
            (i === 21 ? 1 : i === 22 ? 0.4 : 0.6)
      paid += value
      renew(b, '情報通信', net, value)
    }
    let filled = bill?.routine ?? 0
    if (!bill) for (const [i, weight] of shares) filled += weight * delivered[i]
    for (let j = 0; j < buyers.length; j++) {
      const x = buyers[j],
        cost = bids[j] * filled
      paid += cost
      renew(b, buyerNames[j], x, cost)
    }
    return paid
  }
  // The bank can lend less than the opening quote after earlier regions
  // have already borrowed. Commit loans in the same order in both engines.
  function grant(b: Base, f: Faction | undefined, j: number, requested: number) {
    if (!f || !(requested > 0)) return 0
    const site = borrower(b, trades[j])
    const loan = Math.min(requested, projectCredit(site, f, trades[j], false))
    if (loan > 0) borrowForProject(site, f, trades[j], loan, 16)
    return loan
  }
  function settleLocally(b: Base, f?: Faction, bill?: Bill) {
    let paid = settleReplacements(b, bill)
    for (let j = 0; j < owners.length; j++) {
      const units = robots[j] * delivered[26]
      const cost = units * robotPrice
      const loan = grant(b, f, j, cost * loans[j])
      owners[j].reserves += loan - cost
      paid += cost
      const sites = payFromBranches(b, trades[j], cost - loan)
      if (sites) {
        for (const { site, shop, weight } of sites) {
          installRobots(shop, units * weight, cost * weight)
          bookRobots(site, cost * weight)
        }
      } else {
        installRobots(owners[j], units, cost)
        bookRobots(b, cost)
      }
    }
    return paid
  }
  function settle(b: Base, f?: Faction, bill?: Bill) {
    const paid = offers.batch?.post(b, f, grant) ?? settleLocally(b, f, bill)
    b.plant!.privateOrders = (b.plant!.privateOrders ?? 0) + paid
  }
  return { order, settle, budget, delivered, waiting, offers,
    needsBank() { return owners.some((_, i) => loans[i] > 0) },
  }
}
