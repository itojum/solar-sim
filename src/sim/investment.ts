import * as jobFields from './workplaceColumns'
import { decisionRow } from './firmDecisions'
import * as branchFacts from './branchFacts'
import { invalidateWorkplaces } from './workplaces'
import { investable, investmentPlan } from './investmentCash'
import { borrower, firmDecisions } from './firmBranches'
import { install } from './capital'
import { extension } from './basicCatalog'
import { material } from './materialId'
import { jobUnits, takeMaterial } from './building'
import { subscribe } from './equity'
import { borrowForProject, projectCredit } from './credit'
import { record } from './core'
import { factoryItems } from './factories'
import { installed } from './industry'
import { layOutBusiness } from './shapes'
import type { Base, Business, Faction, World, FactoryProject } from './types'

// Finance is local to the site. Buyers cannot spend wage arrears, government
// subsidies or the cash buffer needed for their own working shifts.
export function investor(b: Base, needed: number, except: string) {
  let best = 0,
    name = ''
  const decisions = firmDecisions(b)
  for (const key in b.businesses) {
    if (key === except || key === '商社') continue
    const x = b.businesses[key]
    const id = decisions?.ids[key]
    if (
      jobFields.state(x) !== '稼働' ||
      (id === undefined ? branchFacts.profit(x) : decisions!.columns.profit[id]) <= 0 ||
      x.arrears ||
      x.subsidy
    )
      continue
    const free =
      x.reserves -
      (branchFacts.capacity(x) ?? 0) * 0.45 -
      (x.customerFunds ?? 0) -
      (x.merchantDue ?? 0) -
      (x.advanced ?? 0)
    if (free >= needed && free > best) {
      best = free
      name = key
    }
  }
  if (!name) return
  return { name, x: b.businesses![name] }
}

export function invest(x: Business, amount: number) {
  x.reserves -= amount
  x.reinvested = (x.reinvested ?? 0) + amount
}

// A plant with orders in hand but no cash cannot buy its first batch of
// materials. The bank lends to firms that have been earning; funds take the risk on
// the others, until its whole working capital has been raised once.
export function fundOrders(
  w: World,
  b: Base,
  f: Faction,
  name: string,
  x: Business,
  materials: number,
) {
  const own = Math.max(0, x.reserves)
  const cash = own + (branchFacts.revenue(x) ?? 0)
  const capacity = branchFacts.capacity(x) ?? 0
  // Only a firm that has earned its keep may turn to investors again.
  if (x.raised && own >= 0.65 * capacity) {
    const row = decisionRow(x)
    if ((row ? row.columns.profit[row.id] : branchFacts.profit(x)) > 0)
      x.raised = undefined
  }
  // Shares that paid for the building are not working capital.
  const wanted = Math.min(materials - cash, capacity - (x.raised ?? 0))
  if (!(wanted > 0.05 * materials)) return
  const site = borrower(b, name)
  const loan = Math.min(0.6 * wanted, projectCredit(site, f, name, false))
  if (loan > 0) borrowForProject(site, f, name, loan, 16)
  const sale = subscribe(w, f, wanted - loan, x.outside)
  if (sale.held) x.outside = sale.held
  x.reserves += loan + sale.paid
  x.raised = (x.raised ?? 0) + loan + sale.paid
}

// Distressed but viable operations may be bought out before liquidation.
// Existing labor liabilities and stock follow the site. No production is
// credited until the next actual shift.
export function acquire(w: World, b: Base, name: string, x: Business) {
  const firmCapacity = branchFacts.capacity(x)
  const plans = firmDecisions(b)
  const id = plans?.ids[name]
  if (
    x.arrears ||
    (x.turnaround &&
      x.turnaround.kind !== '新規参入' &&
      w.day - x.turnaround.day < 360) ||
    jobFields.state(x) !== '休止' ||
    (id === undefined ? branchFacts.losses(x) : plans!.columns.losses[id]) < 12 ||
    x.reserves > 0 ||
    !firmCapacity
  )
    return false
  const amount = firmCapacity * 0.36 + (x.arrears ?? 0)
  const bid = investor(b, amount, name)
  if (!bid) return false
  invest(bid.x, amount)
  x.reserves += amount
  x.investor = bid.name
  x.turnaround = { kind: '事業買収', day: w.day, amount }
  if (id !== undefined) plans!.acquire(id, 0.5)
  else {
    branchFacts.setLosses(x, 0)
    x.rate = 0.5
  }
  jobFields.setState(x, '減産')
  x.reason = bid.name + 'が買収し再建'
  record(
    w,
    'development',
    b.name + 'の' + bid.name + 'が' + name + 'を買収し再建を開始',
    [b.ownerId, b.id],
    b.bodyId,
  )
  return true
}

type Project = FactoryProject
export function fundEntry(b: Base, project: Project) {
  // A construction project is paid in real material installments. A private
  // sponsor can also capitalize the entrant with cash from retained earnings.
  const capital = jobUnits(project) * b.plant!.price[material] * 0.025
  const bid = investor(b, capital, project.name)
  if (!bid) return
  invest(bid.x, capital)
  project.investor = bid.name
  project.investment = capital
}

// Funds that own part of the building also supply the first working capital.
export function commission(w: World, b: Base, f: Faction, project: Project) {
  const books = (b.businesses ??= {})
  const seed = subscribe(
    w,
    f,
    0.25 * jobUnits(project) * b.plant!.price[material],
    project.outside,
  )
  const capital = (project.investment ?? 0) + seed.paid
  const old = books[project.name]
  // New entrants receive only their committed cash. A public works project
  // without a private sponsor is financed in kind from the local stores.
  invalidateWorkplaces(books)
  books[project.name] = layOutBusiness({
    rate: 1,
    state: '稼働',
    reserves: capital,
    profit: 0,
    losses: 0,
    investor: project.investor,
    writtenOffWages: old?.writtenOffWages,
    turnaround: { kind: '新規参入', day: w.day, amount: capital },
    reason: project.investor
      ? project.investor + 'の出資で新規参入'
      : '現地の設備・資材で新規参入',
    // Whoever reopens a plant takes over its cargoes and what it owes on them.
    merchantDue: old?.merchantDue,
    arrears: (old?.arrears ?? 0) + (old?.wageClaim ?? 0),
    ...(seed.held && { outside: seed.held }),
  })
}

// At most one extension per site and quarter. Additional production lines
// require physical materials, operators and maintenance in subsequent months.
export function expandPlant(b: Base) {
  if (
    !b.plant ||
    !b.businesses ||
    b.blockade ||
    b.damage > 0.1 ||
    (b.maintenancePaid ?? 1) < 1 ||
    b.status === 'declining' ||
    b.status === 'evacuating'
  )
    return
  const p = b.plant,
    scale = installed(b)
  const units = scale * 0.019
  if (p.stock[material] < units) return
  let best = 0,
    target: Business | undefined,
    investment = 0
  for (const name of b.factories ?? []) {
    const x = b.businesses[name]
    if (
      !x ||
      branchFacts.profit(x) <= 0 ||
      x.arrears ||
      x.rate < 1 ||
      !branchFacts.capacity(x)
    )
      continue
    for (const i of factoryItems(name)) {
      const cost = investmentPlan(b, x, i)
      if (!cost || investable(x) < cost) continue
      const shortage = p.target[i] - p.stock[i]
      const score =
        shortage *
        (Math.max(p.price[i], p.inquiries?.[i] ? (p.netback?.[i] ?? 0) : 0) -
          (p.productionCost?.[i] ?? 0))
      if (shortage > 0 && score > best && p.made[i] > 0) {
        best = score
        investment = cost
        target = x
      }
    }
  }
  if (!target) return
  invest(target, investment)
  takeMaterial(b, units)
  install(b, target, investment, extension)
  target.reason = '受注に応じ内部留保で増設'
}

// A yard with an outstanding inquiry can raise equity locally for an engine
// retrofit. The investor pays for missed wages, conversion and a minimum
// operating buffer. Arrears stay payable through settleCash, never forgiven.
export function sponsorYard(b: Base, shop: Business, conversion: number) {
  const firmCapacity = branchFacts.capacity(shop)
  if (jobFields.state(shop) === '閉鎖' || !firmCapacity || !b.facilities[5]?.level)
    return false
  const required = Math.max(
    0,
    conversion + (shop.arrears ?? 0) + firmCapacity * 0.6 - shop.reserves,
  )
  if (!required) return true
  const bid = investor(b, required, '造船所')
  if (!bid) return false
  invest(bid.x, required)
  shop.reserves += required
  shop.investor = bid.name
  branchFacts.setLosses(shop, 0)
  shop.rate = Math.max(shop.rate, 0.5)
  if (jobFields.state(shop) === '休止') jobFields.setState(shop, '減産')
  shop.reason = bid.name + 'が機関更新に出資'
  return true
}
