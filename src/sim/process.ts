import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { workplaceRange, workplaces, workplaceStateAt } from './workplaces'
import { investable } from './investmentCash'
import { methodAutomation } from './methods'
import { borrower, firmDecisions, payFromBranches } from './firmBranches'
import { efficiencyGrade } from '../data/efficiency'
import { bookRobots, replacement } from './capital'
import { borrowForProject, projectCredit } from './credit'
import { installRobots, robotOrder, robotWorth } from './robots'
import { plantSize } from './factories'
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
) {
  const gear = b.equipment?.[name]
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
  const old = jobFields.clusterStrength(gear)
  jobFields.setEquipment(gear, 'cluster', old + (target - old) * (target > old ? 0.035 : 0.015))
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
  // Robots wanted by firms that would buy once the price has come down.
  let interest = 0,
    offered = 0
  // Banks finance robots on the terms of any other equipment: up to 45% of the
  // price, repaid over the four years in which the robots earn it back.
  function order(b: Base, lines: number, reference = Infinity, f?: Faction, equipmentLimit?: number) {
    const p = b.plant
    let buyerCount = 0
    let ownerCount = 0
    interest = offered = 0
    budget.fill(0)
    delivered.fill(0)
    if (!p || !p.price[25]) {
      buyers.length = owners.length = 0
      firms.fill(0)
      return
    }
    const plans = firmDecisions(b)
    let total = 0
    const names = b.factories ?? []
    let size = 0
    for (const name of names) size += plantSize(name)
    for (let j = 0; j < names.length; j++) {
      const x = b.businesses?.[names[j]]
      const level = jobFields.automation(b.equipment?.[names[j]]?.levels) ?? 1
      const id = plans?.ids[names[j]]
      const spare = level > 1 && x
        ? investable(x, 'renewal', id === undefined ? jobFields.payroll(x) : plans!.columns.payroll[id])
        : 0
      firms[j] =
        level > 1
          ? Math.min(
              0.018 * spare,
              (0.08 *
                lines *
                (level - 1) *
                (id === undefined ? (x?.rate ?? 0) : plans!.columns.rate[id]) *
                plantSize(names[j])) /
                size,
            )
          : 0
      total += firms[j]
    }
    budget[25] = (0.35 * total) / p.price[25]
    budget[26] = (0.65 * total) / p.price[26]
    const net = b.businesses?.情報通信
    const automation = efficiencyGrade(
      jobFields.automation(b.equipment?.情報通信?.levels) ?? 1,
    )
    if (net && jobFields.stateCode(net) !== jobFields.closedState && !net.arrears && automation > 1) {
      const id = plans?.ids.情報通信
      const payroll = id === undefined ? jobFields.payroll(net) : plans!.columns.payroll[id]
      const rate = id === undefined ? net.rate : plans!.columns.rate[id]
      const data = Math.min(
        0.018 * investable(net, 'renewal', payroll),
        0.07 * lines * (automation - 1) * rate,
      )
      budget[21] = (0.5 * data) / p.price[21]
      budget[22] = (0.2 * data) / p.price[22]
      budget[24] = (0.3 * data) / p.price[24]
    }
    robotPrice = p.price[26]
    let renewal = 0
    const rows = workplaces(b.businesses)
    const range = workplaceRange(rows)
    for (let i = 0; i < rows.length; i++) {
      const { name, shop: x, employment: jobs } = rows[i]
      if (x.arrears || workplaceStateAt(rows, i, range) === jobFields.closedState) continue
      const id = plans?.ids[name]
      const payroll = id === undefined ? (jobFields.payroll(x) ?? 0) : plans!.columns.payroll[id]
      if (x.reserves > payroll) {
        const wanted = id === undefined
          ? robotOrder(b, name, x)
          : plans!.robotOrder(id, name, methodAutomation(b, name, 1))
        if (wanted > 0) {
          const worth = id === undefined ? robotWorth(x) : plans!.robotWorth(id)
          const cash = 0.1 * investable(x, 'renewal', payroll)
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
      const previousSales = x.openingSales ?? branchFacts.revenue(x)
      if (!previousSales || name === '研究所' || name === '大学') continue
      const workers = id !== undefined
        ? plans!.columns.workers[id]
        : range
          ? range.columns.workers[range.ids[i]]
          : jobs ? jobs.columns.workers[jobs.id] : x.workers
      if (!workers) continue
      const available = investable(x, 'renewal', payroll)
      if (available <= 0) continue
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
  function settle(
    b: Base,
    f?: Faction,
    bill?: { factory: number; network: number; routine: number },
  ) {
    const names = b.factories ?? []
    let paid = 0
    for (let j = 0; j < names.length; j++) {
      const x = b.businesses?.[names[j]]
      if (x && firms[j]) {
        const value =
          firms[j] *
          (bill?.factory ?? 0.35 * delivered[25] + 0.65 * delivered[26])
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
    for (let j = 0; j < owners.length; j++) {
      const units = robots[j] * delivered[26]
      const cost = units * robotPrice
      // Loans granted earlier today have used up part of the bank's room.
      let loan = 0
      if (f && loans[j] > 0 && cost > 0) {
        const site = borrower(b, trades[j])
        loan = Math.min(
          cost * loans[j],
          projectCredit(site, f, trades[j], false),
        )
        if (loan > 0) borrowForProject(site, f, trades[j], loan, 16)
      }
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
    b.plant!.privateOrders = (b.plant!.privateOrders ?? 0) + paid
  }
  return { order, settle, budget, delivered, waiting,
    needsBank() { return owners.some((_, i) => loans[i] > 0) },
  }
}
