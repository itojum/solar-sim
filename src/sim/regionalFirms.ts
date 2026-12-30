import type { Operating } from './monthlyBatch'
import { namedLedger } from './namedLedger'
import { engine } from '../wasm/engine'
import { poolFirms, postFirms, districtBills } from './regionalFirmWasm'
import {
  invalidateWorkplaces,
  indexRegionalWorkplaces,
  workplaceRow,
  workplaces as listWorkplaces,
} from './workplaces'
import { splitPayroll, alignCash } from './goodsPayroll'
import { isContractor } from './contractWork'
import { addedLines } from './pitLines'
import { openOfficeBook } from './businessOffice'
import { START_DAY } from './core'
import { settleBasics, reviewBasics } from './basicFacilities'
import { reinvest, reinvestRegion, reviewFactories } from './industrialPolicy'
import {
  expireInquiry,
  reviewSlips,
  reviewYard,
  type YardActivity,
} from './yardBusiness'
import { chargeHomes, materialBills } from './invoices'
import { forwardDividends, payFunds } from './equity'
import { installed } from './industry'
import { firstPlant } from './factories'
import { layOutBusiness } from './shapes'
import { postWageGap } from './monthlyBranches'
import { dome } from './habitat'
import { isService } from './services'
import {
  branchRegister,
  openBranches,
  regionalBranches,
  type Branch,
  type Branches,
  type Listing,
  type Register,
  type RegionalRow,
} from './firmBranches'
import type { Base, Business, RecoveryShare, World } from './types'

// The payout reads the same claim objects as the issuing branches.
// Reuse a settled register only while every entry is still in place.
// Additional subscriptions, replacements and withdrawals produce a new
// array, leaving the previous distribution's list intact.
function pooledClaims(list: Branch[], size: number, previous: Business['recoveryShares']) {
  let count = 0
  if (previous && previous.length === size) {
    let same = true
    for (let j = 0; j < list.length && same; j++) {
      const shares = list[j].shop.recoveryShares
      if (!shares) continue
      for (let k = 0; k < shares.length; k++) {
        if (previous[count++] !== shares[k]) {
          same = false
          break
        }
      }
    }
    if (same) return previous
    count = 0
  }
  const combined = new Array<RecoveryShare>(size)
  for (let j = 0; j < list.length; j++) {
    const shares = list[j].shop.recoveryShares
    if (shares)
      for (let k = 0; k < shares.length; k++) combined[count++] = shares[k]
  }
  return combined
}

// Only working cash, the production decision and the operating account
// are pooled. Buildings, employment contracts, equipment and loans retain
// their workplace identifiers. Closed estates must never finance entrants.
function combine(list: Branch[], previous?: Business) {
  const first = list[0].shop
  let cost = 0,
    capacity = 0,
    payroll = 0,
    earningsTrend = 0,
    openingSales = 0,
    turnoverTrend = 0,
    customerFunds = 0,
    merchantDue = 0,
    workers = 0,
    idle = 0,
    openings = 0,
    trainedLimit = 0,
    hours = 0,
    capitalBase = 0,
    originalBase = 0,
    expansion = 0,
    delinquent = 0,
    arrears = 0
  let profit = 0,
    rate = 0,
    losses = first.losses,
    reserves = 0,
    newHire = first.newHire
  let revenue: number | undefined,
    raised: number | undefined,
    float: number | undefined,
    advanced: number | undefined,
    pit: Business['pit'],
    outside: Business['outside']
  let units = 0, value = 0, share = 0, hasRobots = false
  let claims: number | undefined
  let firstFund: string | undefined, principal = 0
  let full = true
  for (let j = 0; j < list.length; j++) {
    const part = list[j],
      x = part.shop,
      weight = part.weight
    profit += x.profit
    rate += x.rate * weight
    if (x.rate !== 1) full = false
    losses = Math.min(losses, x.losses)
    reserves += x.reserves
    customerFunds += x.customerFunds ?? 0
    merchantDue += x.merchantDue ?? 0
    if (!x.newHire) newHire = undefined
    if (x.revenue !== undefined) revenue = (revenue ?? 0) + x.revenue
    cost += x.cost ?? 0
    capacity += x.capacity ?? 0
    payroll += x.payroll ?? 0
    earningsTrend += x.earningsTrend ?? x.profit
    openingSales += x.openingSales ?? 0
    turnoverTrend += x.turnoverTrend ?? x.revenue ?? 0
    workers += x.workers ?? 0
    idle += (x.workers ?? 0) * (x.strike ?? 0)
    openings += x.openings ?? 0
    trainedLimit += x.trainedLimit ?? x.openings ?? 0
    hours += (x.hours ?? 0) * weight
    capitalBase += x.capitalBase ?? 0
    originalBase += x.originalBase ?? 0
    expansion += (x.pit ? addedLines(part.site, x) : (x.expansion ?? 0)) * weight
    delinquent = Math.max(delinquent, x.delinquent ?? 0)
    arrears += x.arrears ?? 0
    if (x.raised) raised = (raised ?? 0) + x.raised
    if (x.float) float = (float ?? 0) + x.float
    if (x.advanced) advanced = (advanced ?? 0) + x.advanced
    if (x.pit) {
      pit ??= { units: 0, value: 0, pooled: true }
      pit.units += x.pit.units
      pit.value += x.pit.value
    }
    const robots = x.robots
    if (robots) {
      hasRobots = true
      units += robots.units
      value += robots.value
      share += robots.share * weight
    }
    // Pool the dividend calculation only. The issuing branch keeps the
    // actual register, so its liquidation cannot wipe out another's shares.
    if (x.recoveryShares) claims = (claims ?? 0) + x.recoveryShares.length
    // Most branches share one fund. Sum its stake directly, reserving
    // its position before recording other investors in encounter order.
    const funds = x.outside
    if (funds)
      for (const id in funds) {
        firstFund ??= id
        if (id === firstFund) principal += funds[id]
        else {
          const held = (outside ??= { [firstFund]: 0 })
          held[id] = (held[id] ?? 0) + funds[id]
        }
      }
  }
  if (firstFund !== undefined) (outside ??= {})[firstFund] = principal
  if (full) rate = 1
  // Retain only the record itself. Investors can still hold references
  // to a prior distribution, so never clear or refill its nested lists.
  const x = previous ?? layOutBusiness()
  if (previous) clearSettlement(x)
  x.state = rate === 1 ? '稼働' : rate > 0 ? '減産' : '休止'
  x.reason = first.reason
  x.investor = first.investor
  x.profit = profit
  x.rate = rate
  x.losses = losses
  x.reserves = reserves
  x.newHire = newHire
  x.revenue = revenue
  x.cost = cost
  x.capacity = capacity
  x.payroll = payroll
  x.earningsTrend = earningsTrend
  x.openingSales = openingSales || undefined
  x.turnoverTrend = turnoverTrend
  x.customerFunds = customerFunds || undefined
  x.merchantDue = merchantDue || undefined
  x.workers = workers
  x.strike = workers ? idle / workers : 0
  x.openings = openings
  x.trainedLimit = trainedLimit
  x.hours = hours
  x.capitalBase = capitalBase
  x.originalBase = originalBase
  x.expansion = expansion
  x.delinquent = delinquent
  x.arrears = arrears
  x.raised = raised
  x.float = float
  x.advanced = advanced
  x.pit = pit
  x.robots = hasRobots ? { units, value, share } : undefined
  x.recoveryShares = claims === undefined
    ? undefined
    : pooledClaims(list, claims, previous?.recoveryShares)
  x.outside = outside
  x.wage = workers ? payroll / workers : undefined
  return x
}

// Every other field is overwritten by combine. A fresh account and a
// settled one must start with identical postings, including absent fields.
function clearSettlement(x: Business) {
  x.utility = x.serviceOffer = x.clientCost = x.serviceCoverage = undefined
  x.jobs = x.specialists = x.manualShift = x.method = undefined
  x.hired = x.departures = x.dismissed = x.mobilityFraction = undefined
  x.exitRemainder = x.quitRemainder = x.quits = x.disbursed = undefined
  x.badDebt = x.writtenOffWages = x.wageClaim = undefined
  x.recentOutput = x.liquidationDeferred = x.valueAdded = undefined
  x.inventory = x.soldCost = x.stockChange = undefined
  x.subsidy = x.grant = x.tax = x.reinvested = undefined
  x.capital = x.turnaround = x.closedDay = x.converted = undefined
}

// A closure reserves its original place in the book even when a live
// branch elsewhere supplies the figures. Only wholly closed firms use
// the first estate for forecasts.
function registerBranches(sites: Base[]): Register {
  const workplaces: Listing[] = []
  const sources: NonNullable<Register['index']>['sources'] = []
  const byName: Branches = Object.create(null)
  const estates = namedLedger<Business>()
  for (const site of sites) {
    const rows = listWorkplaces(site.businesses)
    sources.push({ site, rows, capacity: 0, share: 0 })
    for (const row of rows) {
      const { name, shop } = row
      const closed = shop.state === '閉鎖'
      const part = { site, name, shop, weight: 0, closed, workplace: row }
      workplaces.push(part)
      if (closed) estates[name] ??= shop
      else (byName[name] ??= []).push(part)
    }
  }
  const books = namedLedger(estates)
  for (const name in byName) books[name] = byName[name][0].shop
  const order = Object.keys(books)
  const { rows, active, factories } = regionalRows(books, byName, order)
  return {
    workplaces, byName, books, order, estates,
    index: { sources, rows, active, factories },
  }
}

function regionalRows(
  books: Record<string, Business>,
  byName: Branches,
  order: string[],
) {
  const rows: RegionalRow[] = []
  const active: RegionalRow[] = []
  const factories = Array<RegionalRow | undefined>(40).fill(undefined)
  for (const name of order) {
    const branches = byName[name]
    const row: RegionalRow = {
      ...workplaceRow(name, books[name]),
      branches,
      local: localOnly(name),
      scale: 0,
      split: false,
    }
    rows.push(row)
    if (branches) active.push(row)
    if (branches && row.items[0] >= firstPlant) factories[row.items[0]] = row
  }
  return { rows, active, factories }
}

// Membership, closure and enumeration order affect both the borrower
// and the order of payments. Capacity alone never changes that order.
function refreshBranches(register: Register, sites: Base[]) {
  const { workplaces, books, order, index } = register
  if (!index || index.sources.length !== sites.length) return false
  for (let j = 0; j < sites.length; j++) {
    const site = sites[j], source = index.sources[j]
    if (source.site !== site || listWorkplaces(site.businesses) !== source.rows)
      return false
  }
  for (let i = 0; i < workplaces.length; i++) {
    const part = workplaces[i]
    if (part.closed !== (part.shop.state === '閉鎖')) return false
  }
  // Basic facilities may have added or removed a ledger at settlement.
  let i = 0
  for (const name in books) if (order[i++] !== name) return false
  return i === order.length
}

// Only a settled monthly register has private, normalized opening weights.
// Check the individual capacities, not just the total: two cities can trade
// places while a smaller firm's set of participating sites stays unchanged.
function weightBranches(register: Register, reuse: boolean, live: boolean) {
  const { sources, active } = register.index!
  let total = 0, changed = !reuse || live
  for (let j = 0; j < sources.length; j++) {
    const source = sources[j], capacity = installed(source.site)
    if (!Object.is(capacity, source.capacity)) changed = true
    source.capacity = capacity
    total += capacity
  }
  if (!changed) return
  // The live ledger takes raw capacities and returns the weights itself.
  let at = 0
  for (let j = 0; j < sources.length; j++) {
    const source = sources[j]
    const end = at + source.rows.length
    while (at < end) register.workplaces[at++].weight = source.capacity
    source.share = total > 0 ? source.capacity / total : 1 / sources.length
  }
  if (live) return
  for (let j = 0; j < active.length; j++) {
    const list = active[j].branches!
    if (list.length === sources.length) {
      for (let k = 0; k < list.length; k++) list[k].weight = sources[k].share
    } else if (list.length === 1) list[0].weight = 1
    else {
      let size = 0
      for (let k = 0; k < list.length; k++) size += list[k].weight
      for (let k = 0; k < list.length; k++)
        list[k].weight = size > 0 ? list[k].weight / size : 1 / list.length
    }
  }
}

export function prepareRegionalFirms(
  market: Base,
  sites: Base[],
  includeLabor = false,
) {
  prepare(market, sites, includeLabor, false)
}

// Only the production loop owns its market through the final payment.
// Standalone callers can keep their opening balances for comparison.
export function prepareMonthlyFirms(market: Base, sites: Base[]) {
  prepare(market, sites, true, true)
}

function prepare(market: Base, sites: Base[], includeLabor: boolean, monthly: boolean) {
  let register = branchRegister(market)
  if (!register || !refreshBranches(register, sites)) {
    register = registerBranches(sites)
    openBranches(market, register)
  }
  const { books, estates } = register
  const index = register.index!
  const reuse = monthly && !!index.monthly?.settled
  weightBranches(register, reuse, !!engine?.world)
  index.monthly = monthly && !engine?.world ? { settled: false } : undefined
  if (engine?.world) {
    invalidateWorkplaces(books)
    poolFirms(engine.world, market, sites, register, includeLabor)
  } else {
    const { rows } = index
    for (let j = 0; j < rows.length; j++) {
      const row = rows[j]
      const list = row.branches
      row.gear = row.plot = undefined
      row.shop = books[row.name] = list
        ? combine(list, reuse ? row.shop : undefined)
        : layOutBusiness(estates[row.name])
    }
    indexRegionalWorkplaces(books, rows)
  }
  market.businesses = books
}

function localOnly(name: string) {
  return (
    isContractor(name) ||
    name === 'オフィス' ||
    name === '商社' ||
    isService(name) ||
    name === '大学' ||
    name === '研究所'
  )
}

function postBranches(
  name: string,
  pooled: Business,
  sites: Branch[],
  local = splitPayroll(sites, name),
  posted = false,
) {
  // The regional firm pays its employees first. An unpaid wage or a
  // repayment belongs to the actual employee's workplace.
  if (local) alignCash(sites, pooled.reserves)
  const paid = pooled.disbursed ?? pooled.payroll ?? 0
  const due = pooled.payroll ?? 0
  const repaid = Math.max(0, paid - due)
  let prior = 0
  if (!local && !posted && (repaid || !due))
    for (let j = 0; j < sites.length; j++) prior += sites[j].shop.arrears ?? 0
  const extra = Math.max(0, due - paid)
  const investors = pooled.outside
  for (let j = 0; j < sites.length; j++) {
    const { site, shop, weight } = sites[j]
    if (!local && !posted) {
      const payroll = shop.payroll ?? 0
      const unpaid = due ? extra * (payroll / due) : 0
      const recovery = prior ? repaid * ((shop.arrears ?? 0) / prior) : 0
      postWageGap(site, shop, unpaid, recovery)
      shop.disbursed = payroll - unpaid + recovery
      const arrears = shop.arrears ?? 0
      shop.arrears = due
        ? Math.max(0, arrears - recovery + unpaid)
        : prior
          ? (arrears / prior) * (pooled.arrears ?? 0)
          : 0
      shop.delinquent = shop.arrears ? pooled.delinquent : 0
      shop.reserves = pooled.reserves * weight
      // Sales and cargo remain on the local books that earned them. Allocate
      // the pooled cost in the same proportions, so corporate tax on the sum
      // of branch profits equals the tax deducted from the joint cash balance.
      if (name === '造船所') shop.revenue = site.yardActivity?.sales ?? 0
      const share = pooled.revenue
        ? (shop.revenue ?? 0) / pooled.revenue
        : weight
      shop.cost = (pooled.cost ?? 0) * share
      shop.profit = (shop.revenue ?? 0) - shop.cost
    }
    if (!posted) {
      shop.capacity = (pooled.capacity ?? 0) * weight
      shop.earningsTrend = (pooled.earningsTrend ?? pooled.profit) * weight
      shop.turnoverTrend = (pooled.turnoverTrend ?? 0) * weight
      shop.raised = pooled.raised ? pooled.raised * weight : undefined
      shop.subsidy = (pooled.subsidy ?? 0) * weight
    }
    shop.losses = pooled.losses
    shop.newHire = pooled.newHire
    shop.state = pooled.state
    shop.reason = pooled.reason
    shop.rate = pooled.rate
    if (!shop.turnaround) shop.investor = pooled.investor
    site.subsidy = (site.subsidy ?? 0) + shop.subsidy!
    if (name === '造船所' && site.yardActivity) {
      site.yardActivity.sales = site.yardActivity.cost = 0
      delete site.yardActivity.recruiting
    }
  }
  // Each branch records funds in the pooled order. Enumerate that one
  // register once, even when a firm has a site in every city.
  for (const id in investors) {
    const principal = investors[id]
    for (let j = 0; j < sites.length; j++) {
      const { shop, weight } = sites[j]
      const held = (shop.outside ??= {})
      held[id] = principal * weight
    }
  }
}

function yardOrders(w: World, market: Base, sites: Base[]) {
  const orders: YardActivity = { sales: 0, cost: 0 }
  market.yardActivity = orders
  market.shipOrders = []
  market.buildUntil = 0
  const dock = market.facilities[5]
  if (!dock) return
  dock.level = 0
  for (const b of sites) {
    const a = b.yardActivity
    expireInquiry(a, w.day)
    if (!b.facilities[5]?.level) continue
    if (b.shipOrders) market.shipOrders.push(...b.shipOrders)
    market.buildUntil = Math.max(market.buildUntil, b.buildUntil ?? 0)
    if (a) {
      reviewSlips(b, a, w.day)
      orders.sales += a.sales
      orders.cost += a.cost
      for (const key of ['quoted', 'recruiting'] as const)
        if (a[key] !== undefined)
          orders[key] = Math.max(orders[key] ?? -Infinity, a[key])
    }
    dock.level += b.facilities[5].level
  }
}

// Finish one site's invoice before adding it to the district. Combining
// partial bills would change rounding on each company's material costs.
const localCharges = new Float64Array(40)
const districtCharges = new Float64Array(40)
export function reviewRegionalFirms(
  w: World,
  market: Base,
  sites: Base[],
  pending: Array<() => void>,
  review?: Operating['review'],
  prepared?: Operating['invoices'],
  changed?: Set<Base>,
  projection?: Operating['branches'],
  cargo = review?.accounts.cargo,
) {
  const owner = w.factions[market.ownerId]
  market.recoveryDividends = undefined
  market.fundDividends = undefined
  market.dividends = 0
  const invoices: Record<string, number>[] | undefined = engine?.world
    ? []
    : undefined
  const pooled = !invoices && !changed ? prepared?.district(sites, districtCharges) : undefined
  const bills: Record<string, number> = pooled?.bills ?? Object.create(null)
  market.repairs = { due: 0, used: pooled?.used ?? 0 }
  const byItem = invoices ? undefined : pooled ? districtCharges : districtCharges.fill(0)
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j]
    openOfficeBook(b)
    b.subsidy = 0
    if (pooled) {
      if (pooled.homes[j]) chargeHomes(b, { [dome]: pooled.homes[j] })
      continue
    }
    if (!invoices) market.repairs.used += b.repairs?.used ?? 0
    const local = (byItem && !changed?.has(b) ? prepared?.bills(b, localCharges) : undefined)
      ?? materialBills(b, byItem && localCharges)
    chargeHomes(b, local)
    if (invoices) invoices.push(local)
    else if (byItem) {
      for (let i = firstPlant; i < byItem.length; i++)
        byItem[i] += localCharges[i]
      for (const name in local)
        if (name !== dome) bills[name] = (bills[name] ?? 0) + local[name]
    }
  }
  yardOrders(w, market, sites)
  // A local project or a physical replacement may already have consumed
  // part of the month's cash since the production decision.
  const byName = regionalBranches(market)
  const register = branchRegister(market)
  const monthly = byName && register?.index?.monthly
  const factories = monthly && register?.index?.factories
  const names = register?.order ?? []
  const active = byName && register
    ? (register.index ?? regionalRows(register.books, byName, names)).active
    : []
  if (engine?.world && invoices)
    districtBills(
      engine.world,
      market,
      sites,
      invoices,
      bills,
      byName,
      names,
      dome,
    )
  else
    for (let j = 0; j < active.length; j++) {
      const row = active[j], list = row.branches!
      let remaining = 0
      // Projects may replace a plot since the opening. Read it here, after
      // construction. No operating rights change until after TS settlement.
      if (factories && row.items[0] >= firstPlant) {
        if (projection?.open(row, market.businesses![row.name])) continue
        let scale = 0,
          split = false
        for (let k = 0; k < list.length; k++) {
          const { site, shop } = list[k]
          remaining += shop.reserves
          scale += installed(site)
          if (!split) {
            const plot = site.plots?.[row.name]
            if (plot && plot.item >= 0 && plot.lots.length > 1) split = true
          }
        }
        row.scale = scale
        row.split = split
      } else
        for (let k = 0; k < list.length; k++) remaining += list[k].shop.reserves
      market.businesses![row.name].reserves = remaining
    }
  const deposits = market.households?.groups.map((g) => g.savings)
  const quarterly = (w.day - START_DAY) % 90 === 0
  reviewFactories(w, market, owner, pending, bills, byItem, factories, review, undefined, cargo)
  reviewYard(w, market, owner, pending, bills, true)
  reviewBasics(w, market, owner, true, bills, changed ? undefined : prepared?.basics)
  pending.push(() => {
    settleBasics(market, owner, false)
    // Wait for every regional firm's cash to be posted before crediting
    // any investor branch, or the subsequent posting can overwrite it.
    if (market.recoveryDividends) forwardDividends(market, sites[0])
    payFunds(w, market)
    if (engine?.world && byName) {
      postFirms(engine.world, market, sites, names, byName, localOnly, deposits)
      reinvestRegion(w, sites, owner)
      return
    }
    for (let j = 0; j < active.length; j++) {
      const row = active[j]
      const name = row.name, branches = row.branches!
      const x = market.businesses?.[name]
      if (!x) continue
      if (row.local) {
        // Local investors may have participated in a buyout.
        let previous = 0
        for (let k = 0; k < branches.length; k++)
          previous += branches[k].shop.reserves
        if (previous > 0 && previous !== x.reserves)
          for (let k = 0; k < branches.length; k++)
            branches[k].shop.reserves *= x.reserves / previous
        continue
      }
      const split = factories && row.items[0] >= firstPlant ? row.split : undefined
      const posted = split === false && projection?.post(row.items[0], x, branches)
      postBranches(name, x, branches, split, posted)
    }
    for (const b of sites) {
      const fraction = b.population / market.population
      b.dividends = (b.dividends ?? 0) + (market.dividends ?? 0) * fraction
      if (deposits && b.households)
        for (let j = 0; j < deposits.length; j++) {
          const recovered = market.households!.groups[j].savings - deposits[j]
          if (recovered > 0)
            b.households.groups[j].savings += recovered * fraction
        }
      if (quarterly) reinvest(w, b, owner)
    }
    // An interrupted or superseded settlement cannot release a later
    // opening. Each deferred payment captures only its own token.
    if (monthly) monthly.settled = true
  })
}
