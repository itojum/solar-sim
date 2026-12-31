import {
  closedState,
  hasTrainingLimit,
  pausedState,
  reducedState,
  runningState,
  setState,
  setPay,
  workplaceStates,
} from './workplaceColumns'
import { Action, FirmDecisions, decisionReason } from './firmDecisions'
import { factoryItems, firstPlant } from './factories'
import { branchRow, present } from './branchLedger'
import { regionalBooks } from './regionalBooks'
import { engine } from '../wasm/engine'
import { poolFirms, postFirms, districtBills } from './regionalFirmWasm'
import {
  invalidateWorkplaces,
  workplaceRange,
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
import { layOutBusiness } from './shapes'
import { incomeRate } from './tax'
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
} from './firmBranches'
import type { Base, Business, World } from './types'

// Only working cash, the production decision and the operating account
// are pooled. Buildings, employment contracts, equipment and loans retain
// their workplace identifiers. Closed estates must never finance entrants.
function combine(
  register: Register,
  firm: number,
  list: Branch[],
  commonWeights?: Branch[],
) {
  const { offset, member } = register.index
  const start = offset[firm],
    end = offset[firm + 1]
  const first = list[0].shop
  const books = regionalBooks
  const group = books?.ledger.previous(list)
  const cursor = group ? books!.start(list, group) : -1
  const columns = group && books!.ledger.table.columns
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
    losses = Infinity,
    reserves = 0,
    newHire = first.newHire
  let revenue: number | undefined,
    raised: number | undefined,
    float: number | undefined,
    advanced: number | undefined,
    pit: Business['pit'],
    robots: Business['robots'],
    poolRobots: boolean | undefined,
    recoveryShares: Business['recoveryShares'],
    outside: Business['outside']
  let robotUnits = 0,
    robotShare = 0
  let size = 0,
    full = true
  if (cursor >= 0) {
    const a = books!.prior.statements.columns
    profit = a.totalProfit[cursor]
    cost = a.totalCost[cursor]
    capacity = a.totalCapacity[cursor]
    earningsTrend = a.totalEarnings[cursor]
    turnoverTrend = a.totalTurnover[cursor]
    revenue = a.anyRevenue[cursor] ? a.totalRevenue[cursor] : undefined
    losses = a.minLosses[cursor]
  }
  if (!commonWeights)
    for (let i = start; i < end; i++)
      size += register.workplaces[member[i]].weight
  for (let i = start; i < end; i++) {
    const part = register.workplaces[member[i]]
    const x = part.shop
    const weight = commonWeights
      ? commonWeights[i - start].weight
      : size > 0
        ? part.weight / size
        : 1 / list.length
    part.weight = weight
    if (cursor < 0) {
      // An edited group still has a valid ordered ID range. Only a
      // changed membership can mix unbound and already migrated shops.
      const row = group ? undefined : branchRow(x)
      const a = columns ?? row?.columns
      if (a) {
        const j = group ? group.ids[i - start] : row!.id
        const flags = a.present[j]
        profit += a.profit[j]
        losses = Math.min(losses, a.losses[j])
        const sales = flags & present.revenue ? a.revenue[j] : 0
        if (flags & present.revenue) revenue = (revenue ?? 0) + sales
        cost += flags & present.cost ? a.cost[j] : 0
        capacity += flags & present.capacity ? a.capacity[j] : 0
        earningsTrend +=
          flags & present.earningsTrend ? a.earningsTrend[j] : a.profit[j]
        turnoverTrend +=
          flags & present.turnoverTrend ? a.turnoverTrend[j] : sales
      } else {
        profit += x.profit
        losses = Math.min(losses, x.losses)
        if (x.revenue !== undefined) revenue = (revenue ?? 0) + x.revenue
        cost += x.cost ?? 0
        capacity += x.capacity ?? 0
        earningsTrend += x.earningsTrend ?? x.profit
        turnoverTrend += x.turnoverTrend ?? x.revenue ?? 0
      }
    }
    rate += x.rate * weight
    if (x.rate !== 1) full = false
    reserves += x.reserves
    customerFunds += x.customerFunds ?? 0
    merchantDue += x.merchantDue ?? 0
    if (!x.newHire) newHire = undefined
    openingSales += x.openingSales ?? 0
    const employment = part.workplace?.employment
    if (employment) {
      const { columns: jobs, id } = employment
      const count = jobs.workers[id]
      const posts = jobs.openings[id]
      workers += count
      payroll += jobs.payroll[id]
      hours += jobs.hours[id] * weight
      idle += count * jobs.strike[id]
      openings += posts
      // Unlimited training contributes the number of posts to the pool.
      trainedLimit += jobs.present[id] & hasTrainingLimit
        ? jobs.trainedLimit[id]
        : posts
    } else {
      const count = x.workers ?? 0
      const posts = x.openings ?? 0
      workers += count
      payroll += x.payroll ?? 0
      hours += (x.hours ?? 0) * weight
      idle += count * (x.strike ?? 0)
      openings += posts
      trainedLimit += x.trainedLimit ?? posts
    }
    capitalBase += x.capitalBase ?? 0
    originalBase += x.originalBase ?? 0
    expansion +=
      (x.pit ? addedLines(part.site, x) : (x.expansion ?? 0)) * weight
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
    if (x.robots) {
      robotUnits += x.robots.units
      robotShare += x.robots.share * weight
      // Factory capacity is computed at the physical sites. Only other
      // employers still need a joint robot account for pooled operation.
      poolRobots ??= !register.decisions ||
        (factoryItems(register.order[firm])[0] ?? -1) < firstPlant
      if (poolRobots) {
        robots ??= { units: 0, value: 0, share: 0 }
        robots.value += x.robots.value
      }
    }
    // Pool the dividend calculation only. The issuing branch keeps the
    // actual register, so its liquidation cannot wipe out another's shares.
    if (x.recoveryShares) {
      const claims = x.recoveryShares
      if (!recoveryShares) recoveryShares = claims.slice()
      else
        for (let i = 0; i < claims.length; i++) recoveryShares.push(claims[i])
    }
    for (const id in x.outside) {
      const held = (outside ??= {})
      held[id] = (held[id] ?? 0) + x.outside[id]
    }
  }
  if (robots) {
    robots.units = robotUnits
    robots.share = robotShare
  }
  if (full) rate = 1
  // Write once in membership order, before constructing the cash account.
  const a = register.decisions?.columns
  if (a) {
    a.strike[firm] = workers ? idle / workers : 0
    a.trainedLimit[firm] = trainedLimit
    a.capitalBase[firm] = capitalBase
    a.originalBase[firm] = originalBase
    a.action[firm] = Action.none
    a.profit[firm] = profit
    a.rate[firm] = rate
    a.losses[firm] = losses
    a.expansion[firm] = expansion
    a.workers[firm] = workers
    a.openings[firm] = openings
    a.hours[firm] = hours
    a.payroll[firm] = payroll
    a.robotUnits[firm] = robotUnits
    a.robotShare[firm] = robotShare
  }
  // Keep the immediately preceding closing intact. The two sets of
  // working accounts belong to this register, never to individual sites.
  const pool = books && register.pooled
  let x = pool?.[firm]
  if (!x) {
    x = register.decisions?.account(firm) ?? layOutBusiness()
    if (pool) pool[firm] = x
  } else {
    register.decisions!.rebind(x)
    // Clear every field not assigned by aggregation below.
    x.utility = undefined
    x.serviceOffer = undefined
    x.clientCost = undefined
    x.serviceCoverage = undefined
    x.jobs = undefined
    x.specialists = undefined
    x.manualShift = undefined
    x.method = undefined
    x.hired = undefined
    x.departures = undefined
    x.dismissed = undefined
    x.mobilityFraction = undefined
    x.exitRemainder = undefined
    x.quitRemainder = undefined
    x.quits = undefined
    x.disbursed = undefined
    x.badDebt = undefined
    x.writtenOffWages = undefined
    x.recentOutput = undefined
    x.liquidationDeferred = undefined
    x.valueAdded = undefined
    x.inventory = undefined
    x.soldCost = undefined
    x.stockChange = undefined
    x.subsidy = undefined
    x.grant = undefined
    x.tax = undefined
    x.reinvested = undefined
    x.capital = undefined
    x.turnaround = undefined
    x.wageClaim = undefined
    x.closedDay = undefined
    x.converted = undefined
  }
  // A pooled cash account is never a physical workplace.
  x.state = rate === 1 ? '稼働' : rate > 0 ? '減産' : '休止'
  x.reason = first.reason
  x.investor = first.investor
  if (!register.decisions) {
    x.strike = workers ? idle / workers : 0
    x.trainedLimit = trainedLimit
    x.capitalBase = capitalBase
    x.originalBase = originalBase
    x.profit = profit
    x.rate = rate
    x.losses = losses
    x.payroll = payroll
    x.workers = workers
    x.openings = openings
    x.hours = hours
    x.expansion = expansion
    x.wage = workers ? payroll / workers : undefined
  }
  x.reserves = reserves
  x.newHire = newHire
  x.revenue = revenue
  x.cost = cost
  x.capacity = capacity
  x.earningsTrend = earningsTrend
  x.openingSales = openingSales || undefined
  x.turnoverTrend = turnoverTrend
  x.customerFunds = customerFunds || undefined
  x.merchantDue = merchantDue || undefined
  x.delinquent = delinquent
  x.arrears = arrears
  x.raised = raised
  x.float = float
  x.advanced = advanced
  x.pit = pit
  x.robots = robots
  x.recoveryShares = recoveryShares
  x.outside = outside
  return x
}

// A closure reserves its original place in the book even when a live
// branch elsewhere supplies the figures. Only wholly closed firms use
// the first estate for forecasts.
function registerBranches(sites: Base[]): Omit<Register, 'index'> {
  const workplaces: Listing[] = []
  const sources: NonNullable<Register['sources']> = []
  const byName: Branches = Object.create(null)
  const estates: Record<string, Business> = {}
  for (const site of sites) {
    const weight = installed(site)
    const rows = listWorkplaces(site.businesses)
    sources.push({ site, rows })
    for (const workplace of rows) {
      const { name, shop, employment } = workplace
      const closed = employment
        ? employment.columns.state[employment.id] === closedState
        : shop.state === '閉鎖'
      const part = {
        site,
        workplace,
        name,
        shop,
        weight,
        closed,
        localId: workplaces.length,
      }
      workplaces.push(part)
      if (closed) estates[name] ??= shop
      else (byName[name] ??= []).push(part)
    }
  }
  const books = { ...estates }
  for (const name in byName) books[name] = byName[name][0].shop
  const order = Object.keys(books)
  return { workplaces, sources, byName, books, order, estates }
}

// Membership, closure and enumeration order affect both the borrower
// and the order of payments. The prior combined weights were normalized,
// so restore this month's real capacity even when the list is unchanged.
function refreshBranches(register: Register, sites: Base[]) {
  const { workplaces, sources, books, order } = register
  if (!sources || sources.length !== sites.length) return false
  let i = 0
  for (let j = 0; j < sites.length; j++) {
    const site = sites[j]
    const source = sources[j]
    if (source.site !== site || source.rows !== listWorkplaces(site.businesses))
      return false
    // Shop order and identity were checked once by listWorkplaces. Closures
    // and real capacity can change without any change to that array.
    const weight = installed(site)
    const end = i + source.rows.length
    const range = workplaceRange(source.rows)
    if (range) {
      const states = range.columns.state
      for (let k = 0; i < end; i++, k++) {
        const part = workplaces[i]
        if (part.closed !== (states[range.ids[k]] === closedState)) return false
        part.weight = weight
      }
    } else {
      for (; i < end; i++) {
        const part = workplaces[i]
        const row = part.workplace?.employment
        const closed = row
          ? row.columns.state[row.id] === closedState
          : part.shop.state === '閉鎖'
        if (part.closed !== closed) return false
        part.weight = weight
      }
    }
  }
  // Basic facilities may have added or removed a ledger at settlement.
  i = 0
  for (const name in books) if (order[i++] !== name) return false
  return i === order.length
}

export function prepareRegionalFirms(
  market: Base,
  sites: Base[],
  includeLabor = false,
) {
  let register = branchRegister(market)
  const prior = register
  if (!register || !refreshBranches(register, sites)) {
    register = openBranches(market, registerBranches(sites))
  }
  const { books, order, byName, estates } = register
  invalidateWorkplaces(books)
  if (regionalBooks && !engine?.world) {
    if (register.decisions) register.decisions.begin()
    else register.decisions = new FirmDecisions(order, byName)
  } else register.decisions = undefined
  if (engine?.world)
    poolFirms(engine.world, market, sites, register, includeLabor)
  else {
    if (regionalBooks) {
      // The market can rebuild its membership while retaining the two
      // workspaces. They contain no membership IDs or worker results.
      const current = prior?.spare ?? []
      register.spare = prior?.pooled
      register.pooled = current
      if (current.length > order.length) current.length = order.length
    }
    // Each site contributes at most one branch per name, in site order.
    // The first firm covering every site normalizes this month's weights.
    // Only firms with exactly the same ordered sites can reuse those ratios.
    let commonWeights: Branch[] | undefined
    for (let i = 0; i < order.length; i++) {
      const name = order[i]
      const list = byName[name]
      if (!list) {
        books[name] = layOutBusiness(estates[name])
        continue
      }
      const complete = list.length === sites.length
      books[name] = combine(register, i, list, complete ? commonWeights : undefined)
      if (complete) commonWeights ??= list
    }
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
  firm: number,
  decisions?: FirmDecisions,
  ids?: Uint32Array,
) {
  // The regional firm pays its employees first. An unpaid wage or a
  // repayment belongs to the actual employee's workplace.
  const local = splitPayroll(sites, name)
  if (local) alignCash(sites, pooled.reserves)
  const plan = decisions?.columns
  const due = plan ? plan.payroll[firm] : (pooled.payroll ?? 0)
  const paid = pooled.disbursed ?? due
  const repaid = Math.max(0, paid - due)
  let prior = 0
  if (repaid || !due) for (const { shop } of sites) prior += shop.arrears ?? 0
  const extra = Math.max(0, due - paid)
  const investors = pooled.outside && Object.keys(pooled.outside)
  const action = plan?.action[firm] ?? Action.none
  const rate = plan ? plan.rate[firm] : pooled.rate
  const losses = plan ? plan.losses[firm] : pooled.losses
  const stateCode = rate === 0 ? pausedState : rate < 1 ? reducedState : runningState
  const reason = decisionReason(action, pooled.reason, pooled.grant?.reason)
  const columns = ids && regionalBooks!.ledger.table.columns
  const trend = pooled.earningsTrend ?? (plan ? plan.profit[firm] : pooled.profit)
  const yard = name === '造船所'
  // A local payroll has already posted its own cost and profit.
  const posted =
    present.capacity |
    present.losses |
    present.earningsTrend |
    present.turnoverTrend |
    (local ? 0 : present.cost | present.profit | (yard ? present.revenue : 0))
  for (let i = 0; i < sites.length; i++) {
    const { site, shop, weight, workplace } = sites[i]
    const employment = workplace?.employment
    const row = ids ? undefined : branchRow(shop)
    const a = columns ?? row?.columns
    const j = ids ? ids[i] : (row?.id ?? -1)
    if (!local) {
      const payroll = employment ? employment.columns.payroll[employment.id] : (shop.payroll ?? 0)
      const unpaid = due ? extra * (payroll / due) : 0
      const recovery = prior ? repaid * ((shop.arrears ?? 0) / prior) : 0
      const l = site.labor
      if (l && (unpaid || recovery)) {
        l.payroll = Math.max(0, l.payroll - unpaid + recovery)
        l.incomeTax = l.payroll * (site.incomeRate ?? incomeRate)
        if (payroll && unpaid === payroll) {
          const count = employment
            ? employment.columns.workers[employment.id]
            : (shop.workers ?? 0)
          l.paidWorkers = Math.max(0, (l.paidWorkers ?? l.employed) - count)
        }
      }
      setPay(shop, 'disbursed', payroll - unpaid + recovery, employment)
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
      const sales = yard
        ? (site.yardActivity?.sales ?? 0)
        : a
          ? a.present[j] & present.revenue
            ? a.revenue[j]
            : 0
          : (shop.revenue ?? 0)
      const share = pooled.revenue ? sales / pooled.revenue : weight
      const cost = (pooled.cost ?? 0) * share
      if (a) {
        if (yard) a.revenue[j] = sales
        a.cost[j] = cost
        a.profit[j] = sales - cost
      } else {
        if (yard) shop.revenue = sales
        shop.cost = cost
        shop.profit = sales - cost
      }
    }
    const capacity = (pooled.capacity ?? 0) * weight
    const earnings = trend * weight
    const turnover = (pooled.turnoverTrend ?? 0) * weight
    if (a) {
      a.capacity[j] = capacity
      a.losses[j] = losses
      a.earningsTrend[j] = earnings
      a.turnoverTrend[j] = turnover
      a.present[j] |= posted
    } else {
      shop.capacity = capacity
      shop.losses = losses
      shop.earningsTrend = earnings
      shop.turnoverTrend = turnover
    }
    shop.newHire = pooled.newHire
    if (plan && employment && 'state' in shop)
      employment.columns.state[employment.id] = stateCode
    else setState(shop, plan ? workplaceStates[stateCode]! : pooled.state, employment)
    shop.reason = reason
    shop.rate = rate
    shop.raised = pooled.raised ? pooled.raised * weight : undefined
    if (!shop.turnaround) shop.investor = pooled.investor
    const subsidy = (pooled.subsidy ?? 0) * weight
    shop.subsidy = subsidy
    site.subsidy = (site.subsidy ?? 0) + subsidy
    if (investors?.length) {
      const held = (shop.outside ??= {})
      for (const id of investors) held[id] = pooled.outside![id] * weight
    }
    if (yard && site.yardActivity) {
      site.yardActivity.sales = site.yardActivity.cost = 0
      delete site.yardActivity.recruiting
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

export function reviewRegionalFirms(
  w: World,
  market: Base,
  sites: Base[],
  pending: Array<() => void>,
) {
  const owner = w.factions[market.ownerId]
  const bills: Record<string, number> = Object.create(null)
  market.repairs = { due: 0, used: 0 }
  market.recoveryDividends = undefined
  market.fundDividends = undefined
  market.dividends = 0
  const invoices: Record<string, number>[] | undefined = engine?.world
    ? []
    : undefined
  for (const b of sites) {
    openOfficeBook(b)
    b.subsidy = 0
    if (!invoices) market.repairs.used += b.repairs?.used ?? 0
    const local = materialBills(b)
    chargeHomes(b, local)
    if (invoices) invoices.push(local)
    else
      for (const name in local)
        if (name !== dome) bills[name] = (bills[name] ?? 0) + local[name]
  }
  yardOrders(w, market, sites)
  // A local project or a physical replacement may already have consumed
  // part of the month's cash since the production decision.
  const byName = regionalBranches(market)
  const register = branchRegister(market)
  const names = register?.order ?? []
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
    for (const name of names) {
      const branches = byName?.[name]
      if (!branches) continue
      let remaining = 0
      for (const { shop } of branches) remaining += shop.reserves
      market.businesses![name].reserves = remaining
    }
  const deposits = market.households?.groups.map((g) => g.savings)
  const quarterly = (w.day - START_DAY) % 90 === 0
  reviewFactories(w, market, owner, pending, bills)
  reviewYard(w, market, owner, pending, bills, true)
  reviewBasics(w, market, owner, true, bills)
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
    for (let firm = 0; firm < names.length; firm++) {
      const name = names[firm]
      const branches = byName?.[name]
      const x = market.businesses?.[name]
      if (!branches || !x) continue
      const ids = regionalBooks?.record(branches)
      if (localOnly(name)) {
        // Local investors may have participated in a buyout.
        let previous = 0
        for (const { shop } of branches) previous += shop.reserves
        if (previous > 0 && previous !== x.reserves)
          for (const { shop } of branches)
            shop.reserves *= x.reserves / previous
        continue
      }
      postBranches(name, x, branches, firm, register?.decisions, ids)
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
  })
}
