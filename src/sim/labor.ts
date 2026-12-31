import * as jobFields from './workplaceColumns'
import { plannedSkill } from './skillPlans'
import { currentSkills } from './skillSnapshot'
import { branchRow } from './branchLedger'
import { offerMargin, wageHeadroom } from './jobPlans'
import { regionalBooks } from './regionalBooks'
import * as branchFacts from './branchFacts'
import { engine } from '../wasm/engine'
import {
  quoteRow,
  reservation,
  retrainMarket,
  reconcileMarket,
  marketRows,
  renewMarket,
  settleMarket,
} from './laborWasm'
import { workplaceSignal } from './companyTrust'
import {
  workplaces,
  invalidateWorkplaces,
  operatingSites,
  workplaceRange,
  type Workplace,
} from './workplaces'
import { procedurePay, throughput } from './serviceMethods'
import { systemScope, operatorPremium, toolsAt } from './workstations'
import { officeWork } from './businessOffice'
import { releasePlots } from './subsistence'
import { operatorShare, desk } from './occupations'
import { efficiencyGrade, efficiencyLabel } from '../data/efficiency'
import { plantLines } from './pitLines'
import { consumerIndex } from './cpi'
import { automationRate, hiringRatio, productivityPremium } from './automation'
import { robotShare } from './robots'
import { specialistShare, employmentProtected } from './employment'
import { serviceDispute, serviceHiringDelay } from './servicePlots'
import { basicItems, siteScale } from './basicCatalog'
import {
  facultyShare,
  academic,
  academicVacancies,
  resizeAcademy,
  workforce,
} from './labs'
import { tightness } from './construction'
import { layOutBusiness } from './shapes'
import type { Base, Business, World } from './types'
import { enterprises, factoryItems } from './factories'
import { normal, products } from './products'
import { incomeRate } from './tax'
import { isService, serviceWork, prepareServices, supplies, type Service } from './services'

// Share realized surplus with scarce crews. Quote one more shift against
// existing earnings; the ordinary payroll and arrears checks still apply.
export function scarcityPay(
  b: Base,
  name: string,
  x: Business,
  shortage: number,
  target: number,
  profit = branchFacts.profit(x),
  earnings = branchFacts.earningsTrend(x) ?? profit,
  workers = jobFields.workers(x),
  openings = jobFields.openings(x),
  wage = jobFields.wage(x),
) {
  const l = b.labor
  if (
    !l?.employed ||
    !workers ||
    !openings ||
    !wage ||
    (x.arrears && x.arrears > 0.01) ||
    shortage <= 0 ||
    profit <= 0
  )
    return target
  const i =
    basicItems(name)[0] ??
    (name === '建材工場' ? 33 : name === '酸素プラント' ? 5 : -1)
  const p = b.plant
  if (i < 0 || !p || !(p.target[i] > p.stock[i])) return target
  const gap = 1 - p.stock[i] / p.target[i]
  const surplus = Math.min(profit, earnings)
  const affordable = wage + (0.5 * surplus) / workers
  const outside = (1.25 * l.payroll) / l.employed
  return (
    target +
    shortage * gap * Math.max(0, Math.min(affordable, outside) - target)
  )
}

// Technical jobs describe capacity. Only limit raises and additional
// offers, never dismiss incumbents or retroactively cut agreed pay here.
export function limitPayrollGrowth(
  x: Business,
  prior: number,
  oldWage: number,
  service = false,
  sales = branchFacts.turnoverTrend(x) ?? branchFacts.revenue(x),
) {
  const posts = jobFields.openings(x)
  if (!posts) return
  const offered = affordablePosts(x, prior, oldWage, service, sales, posts)
  if (offered !== posts) jobFields.setOpenings(x, offered)
}

function affordablePosts(
  x: Business,
  prior: number,
  oldWage: number,
  service: boolean,
  sales: number | undefined,
  postsOffered: number,
  row = jobFields.workplaceRow(x),
) {
  let wage = row ? row.columns.wage[row.id] : x.wage
  if (
    sales === undefined ||
    prior <= 0 ||
    oldWage <= 0 ||
    !wage ||
    x.newHire
  )
    return postsOffered
  const payroll = prior * oldWage
  const free = Math.max(
    0,
    x.reserves -
      (x.arrears ?? 0) -
      (x.customerFunds ?? 0) -
      (x.merchantDue ?? 0) -
      (x.advanced ?? 0),
  )
  // Service receipts already include supplies and purchased client work.
  // Quote raises from the amount available after these expenses. They are
  // actually charged only at settlement. Retain one payroll for the next
  // closing before committing the balance over a three-closing review.
  const available = service
    ? sales * (1 - supplies) - (x.clientCost ?? 0)
    : sales
  const cushion = service ? Math.max(0, free - payroll) : free
  const budget = Math.max(
    payroll,
    Math.max(0, available) + (x.subsidy ?? 0) + cushion / 3,
  )
  if (wage <= oldWage && postsOffered <= prior) return postsOffered
  if (wage > oldWage) {
    wage = Math.min(wage, budget / prior)
    // An existing nonzero wage was checked above.
    if (row) row.columns.wage[row.id] = wage
    else x.wage = wage
  }
  return postsOffered > prior
    ? Math.min(postsOffered, Math.max(prior, Math.floor(budget / wage)))
    : postsOffered
}

// Hours can be shared only at contract renewal. The technical jobs
// estimate already covers the order book, so do not apply the hiring freeze
// (openings), a strike or a loss-related staffing cut to it a second time.
export function shareServiceShifts(
  x: Business,
  hours: number,
  row = jobFields.workplaceRow(x),
) {
  const staff = row
    ? Math.min(row.columns.workers[row.id], row.columns.trainedLimit[row.id]) *
      (1 - row.columns.strike[row.id])
    : Math.min(x.workers ?? 0, x.trainedLimit ?? Infinity) * (1 - (x.strike ?? 0))
  const needed = row
    ? (row.columns.present[row.id] & jobFields.payFlags.jobs ? row.columns.jobs[row.id] : staff)
    : (x.jobs ?? staff)
  const wage = row ? row.columns.wage[row.id] : x.wage
  if (!staff || needed >= staff || !wage) return
  if (row ? row.columns.state[row.id] === jobFields.closedState : x.state === '閉鎖') return
  const share = Math.max(0.5, needed / staff)
  jobFields.setPay(x, 'serviceOffer', wage, row)
  jobFields.setPay(x, 'wage', wage * share, row)
  jobFields.setPay(x, 'hours', hours * share, row)
}

const baseWage = 0.15
// Separate local services now hire their own workers. These positions
// describe direct utility operation only, per thousand people served.
const utilityJobs = [31.6, 34.9, 37, 92, 15.1]
const limits = (x: number, min: number, max: number) =>
  Math.max(min, Math.min(max, x))
export { workforce }
// Consumer prices include the freight already paid on imported necessities.
function basket(b: Base) {
  const prices = b.plant?.price
  if (!prices) return 1
  // Replace unavailable processed food with staples in the household basket.
  const food = prices[3] / products[3].price
  const premium = prices[31] / products[31].price
  const coverage =
    b.plant!.target[31] > 0
      ? Math.min(1, b.plant!.stock[31] / b.plant!.target[31])
      : 0
  const processed = !coverage
    ? food
    : premium > food
      ? food + (premium - food) * coverage
      : premium
  return limits(
    (0.2 * prices[0]) / products[0].price +
      (0.2 * prices[2]) / products[2].price +
      (0.45 * prices[3]) / products[3].price +
      0.15 * processed,
    0.5,
    4,
  )
}
// A basic crew may bypass the automation layer, not material inputs.
// Compare attainable staffed fractions in equivalent full-manual jobs.
export function manualShift(
  b: Base,
  name: string,
  x: Business,
  level: number,
  row = jobFields.workplaceRow(x),
) {
  const l = b.labor,
    a = b.academy,
    p = b.plant
  const i = basicItems(name)[0]
  const postsOffered = row ? row.columns.openings[row.id] : x.openings
  if (
    !l ||
    !a ||
    !p ||
    i == null ||
    level <= 1 ||
    !postsOffered ||
    b.unmanned ||
    (row ? row.columns.state[row.id] !== jobFields.runningState : x.state !== '稼働')
  )
    return false
  const automatic =
    1 - automationRate(name, level, x.manualShift ? 0 : x.robots?.share)
  const posts = x.manualShift
    ? postsOffered
    : postsOffered / Math.max(0.01, automatic)
  const available = (row ? row.columns.workers[row.id] : (x.workers ?? 0)) + l.unemployed
  const manual =
    Math.min(posts, available, a.skilled / operatorShare(name, 1)) / posts
  const needed = posts * automatic
  const trained = Math.min(
    available,
    a.skilled / Math.max(operatorShare(name, level), (level - 1) / 20),
    (a.engineers * 160) / (level - 1),
  )
  const cap = x.manualShift
    ? trained
    : Math.min(trained, row ? row.columns.trainedLimit[row.id] : (x.trainedLimit ?? Infinity))
  const coverage = Math.min(1, cap / needed)
  const mechanized =
    coverage + Math.min(coverage, 1 - coverage) * (1 - automatic)
  if (x.manualShift) return manual > 0 && mechanized < Math.min(1, manual * 1.1)
  return p.stock[i] < p.target[i] && manual > mechanized * 1.1
}

// Catalogue recipes are immutable. Cache only this part, never staffing or demand.
const catalogWork: Record<string, number> = Object.create(null)
function vacancies(b: Base, name: string, slot: number | undefined) {
  if (name === '商社') return b.office?.posts ?? 0
  if (name === '造船所') {
    const backlog =
      (b.shipOrders?.length ?? 0) +
      (b.yardActivity?.sales || b.yardActivity?.recruiting != null ? 1 : 0)
    return 2 * (b.facilities[5]?.level ?? 1) + backlog * 8
  }
  const scale = b.industry ?? b.population / 1000
  if (slot !== undefined)
    return (
      scale *
      (slot === 1 ? 0.8 : 0.9) *
      (utilityJobs[slot] / (slot === 3 ? toolsAt(b, name) : 1)) *
      siteScale(b, slot)
    )
  let value = catalogWork[name]
  if (value === undefined) {
    value = 0
    for (const i of factoryItems(name)) value += normal[i] * products[i].price
    catalogWork[name] = value
  }
  return scale * value * 1.55
}
type Bid = {
  // Fixed for one matching round. Refresh both after every roster change
  // and on every review, including after an index slot has been recycled.
  row: ReturnType<typeof jobFields.workplaceRow>
  // Immutable auction key. Payroll can reduce actual wages after matching.
  quote: number
  offered: number
  reputation: number
  office: boolean
  shareService?: boolean
  shiftWage?: number
  shareRequired: number
  credential: number
  training: number
  retained: number
  school: boolean
  qualification: number
  shop: Business
  weight: number
  left: number
  share: number
}
// Keep most incumbents. The remainder and jobseekers choose among offers
// simultaneously. Cap each bid at its vacancies, then redistribute the excess.
function clearMarket(bids: Bid[], available: number, few: number) {
  // A workshop looking for a handful of people finds them in a big city.
  let demand = 0
  for (const bid of bids) {
    if (bid.left && bid.left <= few && bid.left <= available) {
      available -= bid.left
      jobFields.adjustWorkers(bid.shop, bid.left, bid.row)
      bid.left = 0
    }
    demand += bid.left
  }
  if (demand <= available) {
    for (const bid of bids) jobFields.adjustWorkers(bid.shop, bid.left, bid.row)
    return
  }
  while (available > 0) {
    let weight = 0
    for (const bid of bids) weight += bid.weight * bid.left
    if (!weight) break
    const price = available / weight
    let capped = false
    for (const bid of bids) {
      if (!bid.left || price * bid.weight < 1) continue
      available -= bid.left
      jobFields.adjustWorkers(bid.shop, bid.left, bid.row)
      bid.left = 0
      capped = true
    }
    if (capped) continue
    for (const bid of bids) {
      const raw = price * bid.weight * bid.left
      const count = Math.floor(raw)
      jobFields.adjustWorkers(bid.shop, count, bid.row)
      available -= count
      bid.share = raw - count
    }
    bids.sort((a, b) => b.share - a.share)
    for (const bid of bids) {
      if (available <= 0) break
      if (bid.share > 0) {
        jobFields.adjustWorkers(bid.shop, 1, bid.row)
        available--
      }
    }
    break
  }
}

// Divide scarce specialists among vacancies in proportion to the pay offered,
// as the general market does. Bids are cut to the posts they can staff.
function ration(bids: Bid[], rest: Bid[], pool: number, schools?: boolean) {
  rest.length = 0
  let total = 0
  for (const bid of bids) {
    if (schools !== undefined && bid.school !== schools) continue
    const required =
      bid.left * (schools === undefined ? bid.training : bid.credential)
    if (!(required > 0)) continue
    rest.push(bid)
    total += required
  }
  if (total <= pool) return
  while (rest.length) {
    let weight = 0
    for (const bid of rest)
      weight +=
        bid.weight *
        bid.left *
        (schools === undefined ? bid.training : bid.credential)
    const price = weight ? Math.max(0, pool) / weight : 0
    // Keep the original order when removing filled posts. Both the next
    // weight sum and tie-breaking on the last worker depend on that order.
    let count = 0
    for (const bid of rest) {
      if (price * bid.weight < 1) rest[count++] = bid
      else if (price * bid.weight >= 1)
        pool -=
          bid.left * (schools === undefined ? bid.training : bid.credential)
    }
    if (count === rest.length) {
      for (const bid of rest)
        bid.left = Math.ceil(bid.left * price * bid.weight)
      return
    }
    rest.length = count
  }
}

// Workers move only after accepting a higher offer. The credential pass has
// already reserved a maximum hire count per workplace. Transfers cannot use
// any posts beyond it. Grant-funded academic wages settle separately.
function matchOffers(bids: Bid[]) {
  let switches = 0,
    top = 0
  for (const bid of bids) {
    const row = bid.row
    const workers = row ? row.columns.workers[row.id] : bid.shop.workers!
    bid.left = Math.max(0, bid.left + bid.retained - workers)
    if (bid.left && !bid.school) top = Math.max(top, bid.quote)
  }
  if (!top) return 0
  bids.sort((a, b) => a.quote - b.quote)
  let destination = bids.length - 1
  for (let i = 0; i < destination; i++) {
    const bid = bids[i],
      x = bid.shop
    if (!bid.retained || bid.school) continue
    while (
      destination > i &&
      (bids[destination].school || !bids[destination].left)
    )
      destination--
    if (destination <= i) break
    const threshold = bid.quote * 1.08
    if (bids[destination].quote <= threshold) break
    // Workers in idle or overstaffed establishments are more willing to leave.
    const redundant = Math.max(0, bid.retained - bid.offered) / bid.retained
    const row = bid.row
    const carry = row ? row.columns.mobilityFraction[row.id] : (x.mobilityFraction ?? 0)
    const mobile =
      bid.retained * (0.008 + 0.032 * redundant) * (1 - 0.03 * bid.reputation) + carry
    let seekers = Math.floor(mobile)
    jobFields.setPay(x, 'mobilityFraction', mobile - seekers, row)
    while (seekers && destination > i) {
      const to = bids[destination]
      if (to.school || !to.left) {
        destination--
        continue
      }
      if (to.quote <= threshold) return switches
      const moved = Math.min(seekers, to.left)
      jobFields.adjustWorkers(x, -moved, bid.row)
      if (bid.row) bid.row.columns.departures[bid.row.id] += moved
      else x.departures! += moved
      bid.retained -= moved
      jobFields.adjustWorkers(to.shop, moved, to.row)
      to.left -= moved
      switches += moved
      seekers -= moved
    }
  }
  return switches
}

// Completed courses from the previous close only. Reclassify rather than
// creating labour. One credential needs repeated education service units.
function courseSeats(b: Base) {
  const m = b.serviceMarket?.['教育・職業訓練']
  if (!m?.served || !b.labor?.unemployed) return 0
  const courses =
    (m.served - m.remoteIn) * (m.quality ?? 1) +
    (m.importedTraining ?? m.remoteIn)
  return Math.min(b.labor.unemployed * 0.025, courses * 0.00055)
}
export function accumulateTraining(b: Base, due: boolean) {
  const o = b.occupations
  if (!o) return
  o.graduates = 0
  o.coursePlaces += courseSeats(b)
  if (due) {
    retrain(b, o.coursePlaces)
    o.coursePlaces = 0
  }
}
export function retrain(b: Base, places = courseSeats(b)) {
  const l = b.labor,
    a = b.academy
  if (!l?.unemployed || !a || !(places > 0) || !b.businesses) return
  if (engine?.world) return retrainMarket(engine.world, b, places)
  let need = plannedSkill(b.id, 1)
  let technical = plannedSkill(b.id, 2)
  if (need === undefined || technical === undefined) {
    const current = currentSkills(b, 'training')
    need = current[1]
    technical = current[2]
  }
  if (!need && !technical) return
  const seats = Math.min(l.unemployed, places + (a.retraining ?? 0))
  a.retraining = seats - Math.floor(seats)
  const graduate = Math.min(a.skilled, Math.ceil(need), Math.floor(seats))
  const general = Math.min(
    a.force - a.engineers - a.skilled - a.scientists,
    Math.ceil(technical),
    Math.floor(seats) - graduate,
  )
  a.skilled += general - graduate
  a.engineers += graduate
  if (b.occupations) b.occupations.graduates = general + graduate
}
// A plant without hands makes nothing, so its books show a loss and it could
// never offer the wage that would bring them back. With money to pay the first
// month and orders waiting it bids on the margin those orders promise.
function prospects(
  b: Base,
  name: string,
  x: Business,
  revenue: number | undefined,
  profit: number,
  workers: number,
  postsOffered: number,
) {
  const p = b.plant
  if (
    !p?.productionCost ||
    !(x.reserves > 0) ||
    !postsOffered ||
    workers > 0.5 * postsOffered ||
    revenue ||
    !(profit < 0)
  )
    return
  let best: number | undefined
  for (const i of factoryItems(name))
    if (p.target[i] > p.stock[i] && p.price[i] > p.productionCost[i])
      best = Math.max(best ?? 0, 1 - p.productionCost[i] / p.price[i])
  return best
}

// Hold the last negotiated rates between reviews. Headcount and payroll
// are current flows, never copy last month's disbursements or transfers.
export function renewShifts(b: Base, automation: number, companies?: World['companies']) {
  const l = b.labor,
    books = b.businesses
  const force = workforce(b)
  if (
    !l ||
    !books ||
    l.automation !== automation ||
    (!!b.office?.posts && !jobFields.jobs(books.商社)) ||
    (b.academy?.active && (!books.研究所 || !books.大学)) ||
    b.yardActivity?.recruiting != null ||
    Math.abs(force - l.force) > l.force * 0.05
  )
    return recruit(b, automation, companies)
  releasePlots(b)
  reconcileWorkforce(b, force)
  prepareServices(b)
  if (engine?.world) return renewMarket(engine.world, b)
  let payroll = 0
  const sites = operatingSites(b)
  const range = workplaceRange(sites)
  for (let i = 0; i < sites.length; i++) {
    const { name, shop: x, plot, employment: row } = sites[i]
    const columns = range ? range.columns : row?.columns
    const id = range ? range.ids[i] : (row?.id ?? -1)
    x.reinvested = 0
    // A continuing contract already owns these cells. Preserve the closure
    // count and the original key order on a first or sparse renewal.
    const reset = flags.departures | flags.hired | flags.dismissed
    const continuing = columns && (columns.present[id] & reset) === reset
    if (continuing) {
      columns.hired[id] = 0
      if (columns.state[id] !== jobFields.closedState) columns.dismissed[id] = 0
    } else {
      jobFields.setPay(x, 'departures', 0, row)
      jobFields.setPay(x, 'hired', 0, row)
      if (columns ? columns.state[id] !== jobFields.closedState : x.state !== '閉鎖')
        jobFields.setPay(x, 'dismissed', 0, row)
    }
    const prior = columns ? columns.workers[id] : (x.workers ?? 0)
    const departures = serviceDispute(x, prior, plot, row)
    if (columns) columns.departures[id] = departures
    else x.departures = departures
    const n = prior - departures
    if (departures) {
      jobFields.setWorkers(x, n, row)
      const specialists = columns ? columns.specialists[id] : (x.specialists ?? 0)
      jobFields.setPay(x, 'specialists', Math.ceil((specialists * n) / prior), row)
      l.employed -= departures
    }
    let wage = columns ? columns.wage[id] : (x.wage ?? 0)
    if (n && academic(name) && b.academy) {
      const share = facultyShare(b.academy)
      const cap =
        b.academy.allowance * (name === '研究所' ? 1 - share : share) * 0.87
      if (n * wage > cap) {
        const hours = columns ? columns.hours[id] : x.hours!
        jobFields.setPay(x, 'hours', hours * (cap / (n * wage)), row)
        wage = jobFields.setPay(x, 'wage', cap / n, row)
      }
    }
    const due = n * wage
    jobFields.postPayroll(x, due, row)
    payroll += due
  }
  l.searching = l.force - l.employed - l.unemployed
  l.unemployed = l.force - l.employed
  l.unemployment = l.force ? l.unemployed / l.force : 0
  l.switches = 0
  l.contractedWorkers = l.paidWorkers = l.employed
  l.payroll = payroll
  l.incomeTax = payroll * (b.incomeRate ?? incomeRate)
}

export function recruit(b: Base, automation: number, companies?: World['companies']) {
  releasePlots(b)
  const force = workforce(b),
    books = (b.businesses ??= {})
  resizeAcademy(b, force)
  retrain(b)
  const prev = b.labor
  // Only equipment already used by the local workforce raises the common
  // reservation wage. No spillover from an uninstalled national blueprint.
  let logTools = 0,
    trained = 0,
    occupied = 0
  const sites = operatingSites(b)
  const range = workplaceRange(sites)
  for (let i = 0; i < sites.length; i++) {
    const { name, shop, gear, employment } = sites[i]
    const n = range
      ? range.columns.workers[range.ids[i]]
      : employment ? employment.columns.workers[employment.id] : (shop.workers ?? 0)
    if (!n) continue
    const machine = jobFields.machineFor(gear, employment)
    trained += n * (efficiencyGrade(jobFields.automationAt(gear, machine) ?? 1) - 1)
    const tools = jobFields.toolLevelAt(gear, machine)
    if (tools != null)
      logTools +=
        n * Math.log(toolsAt(b, name, tools) * throughput(b, name))
    occupied += n
  }
  // Index reservation pay to both essentials and the broad consumer basket.
  // A local glut of food should not erase the purchasing power of productivity gains.
  // When processed food sells out, its posted price is no longer a
  // purchasable wage benchmark. Keep the fixed statistical CPI unchanged.
  const essentials = basket(b)
  const benchmark = b.plant?.stock[31]
    ? limits(consumerIndex(b) / 100, 0.5, 4)
    : essentials
  // When workers have alternatives, employers must share more of the
  // productivity gains from equipment in local use to retain trained staff.
  // Pay in alternative local jobs reflects equipment in use. Pass half
  // the log productivity gap through to reservation pay, keeping the
  // individual operator premium for the actual job offer below.
  const alternatives = Math.exp((0.5 * logTools) / Math.max(1, occupied))
  if (engine?.world) {
    const { hours, reference, premium, manual } = reservation(
      engine.world, b, automation, trained, occupied, alternatives, essentials, benchmark,
    )
    prepareOffers(
      b, books, automation, force, hours, reference, premium, companies, manual,
    )
    return
  }
  const tight = tightness(prev)
  const premium = 0.09 * tight
  const adoption = trained / Math.max(1, occupied)
  const reference =
    baseWage *
    alternatives *
    (0.55 * essentials + 0.45 * benchmark) *
    (1 + (0.1 + 0.45 * tight) * adoption + 0.2 * (b.households?.spillover ?? 0))
  // Reducing shifts when employers cannot fill vacancies compounds the
  // mismatch. Use the portion of slack not covered by open positions.
  // Offers cannot all be matched this month. Use a saturating transition
  // rate so that a severe recession still triggers broad work sharing.
  const vacanciesNow = prev?.vacancyRate ?? 0
  const matchable = (0.03 * vacanciesNow) / (0.05 + vacanciesNow)
  const slack = limits(
    ((prev?.unemployment ?? 0) - 0.04 - matchable) / 0.18,
    0,
    1,
  )
  const safety = b.institutions?.safety
  // Shorter shifts share the gains from equipment already in operation.
  // At the technological frontier this allows a three-day working week.
  const sharing = Math.min(10, 4.5 * adoption) * slack
  const hours = Math.round(
    limits(
      40 +
        (safety ? 2 : 4) * tight -
        (1 - tight) * (0.5 * adoption + (b.institutions?.autonomy ? 1 : 0)) -
        slack * (7 + 0.25 * (efficiencyGrade(automation) - 1)) -
        sharing,
      32 - sharing,
      44,
    ),
  )
  const offers = prepareOffers(
    b,
    books,
    automation,
    force,
    hours,
    reference,
    premium,
    companies,
  )
  if (!offers) return
  const { bids, credentialed, retained } = offers
  settleOffers(
    b,
    bids,
    credentialed,
    retained,
    force,
    hours,
    reference,
    automation,
  )
}

// The factory list changes on construction and closure. Reuse membership
// only while the current names in their original order still match.
type Roster = {
  names: string[]
  factories: string[]
  facilities: string[]
  active: Set<string>
  posts: {
    name: string
    factory: boolean
    slot?: number
    serviceName?: Service
    school: boolean
    office: boolean
    basic: boolean
    site?: Workplace
  }[]
  rows?: ReturnType<typeof workplaces>
  inactive: Workplace[]
}
const rosters = new WeakMap<Base, Roster>()
function roster(b: Base): Roster {
  const names = enterprises(b)
  const previous = rosters.get(b)
  if (
    previous &&
    previous.names.length === names.length &&
    previous.factories.length === (b.factories?.length ?? 0) &&
    previous.facilities.length === b.facilities.length &&
    names.every((name, i) => name === previous.names[i]) &&
    !b.factories?.some((name, i) => name !== previous.factories[i]) &&
    previous.facilities.every((type, i) => b.facilities[i]?.type === type)
  )
    return previous
  // Only catalogue membership and the first matching slot are stable.
  // Read staffing, levels, wages and prices afresh on each review.
  const active = new Set(names)
  const factories = b.factories?.slice() ?? []
  const facilities = Array.from(b.facilities, (site) => site?.type)
  const factory = new Set(factories)
  const posts = Array.from(active, (name) => {
    const slot = facilities.indexOf(name)
    const school = academic(name)
    const serviceName = isService(name) ? name : undefined
    return {
      name,
      factory: factory.has(name),
      slot: slot < 0 ? undefined : slot,
      school,
      serviceName,
      office: desk.has(name),
      basic: !school && !serviceName && basicItems(name).length > 0,
    }
  })
  const current: Roster = { names, factories, facilities, active, posts, inactive: [] }
  rosters.set(b, current)
  return current
}

// Matching sorts the bids twice. The next review overwrites every field
// in enterprise order before any worker can see the new offers.
const offerRows = new WeakMap<Base, Bid[]>()
// Existing contracts have all of these numeric slots. Sparse and first
// contracts use normal posting to establish their keys in original order.
const flags = jobFields.payFlags
const contractFields = flags.hours | flags.wage | flags.jobs | flags.exitRemainder |
  flags.dismissed | flags.departures | jobFields.hasWorkers | jobFields.hasOpenings
const hiringFields = flags.hired | flags.specialists
const inactiveFields = hiringFields | flags.departures | flags.disbursed |
  flags.payroll | flags.jobs | jobFields.hasWorkers | jobFields.hasOpenings

function prepareOffers(
  b: Base,
  books: NonNullable<Base['businesses']>,
  automation: number,
  force: number,
  hours: number,
  reference: number,
  premium: number,
  companies?: World['companies'],
  manual?: Set<Business>,
) {
  const prev = b.labor
  const method = (automation: number) =>
    (b.unmanned ? '無人・' : '') + efficiencyLabel(automation)
  let bids = offerRows.get(b)
  if (!bids) offerRows.set(b, (bids = []))
  let count = 0
  const credentialed: Bid[] = []
  let kept = 0
  const protectedJobs = employmentProtected(b)
  const scale = prev?.force ? Math.min(1, force / prev.force) : 1
  prepareServices(b)
  const list = roster(b)
  const { active, posts, inactive } = list
  const live = engine?.world
  const rows = live && marketRows(b, force, hours, scale, reference, premium)
  // A different roster starts with no rows. Even with the same roster,
  // workplaces replaces its array on a rename, reorder or shop replacement.
  const current = workplaces(books)
  if (list.rows !== current) {
    list.rows = current
    inactive.length = 0
    // Keep the listing, not the row ID: the same business can be rebound
    // after a machine replacement without any change to the roster.
    const byName = new Map<string, Workplace>()
    for (const site of current) {
      if (active.has(site.name)) byName.set(site.name, site)
      else inactive.push(site)
    }
    for (const post of posts) post.site = byName.get(post.name)
  }
  for (const { shop: x, employment: row } of inactive) {
    if (row && (row.columns.present[row.id] & inactiveFields) === inactiveFields) {
      const { columns: a, id } = row
      a.departures[id] = a.workers[id]
      a.disbursed[id] = a.hired[id] = a.specialists[id] = a.payroll[id] = 0
      a.openings[id] = a.jobs[id] = a.workers[id] = 0
      continue
    }
    jobFields.setPay(x, 'departures', row ? row.columns.workers[row.id] : (x.workers ?? 0), row)
    jobFields.setPay(x, 'disbursed', 0, row)
    jobFields.setPay(x, 'hired', 0, row)
    jobFields.setPay(x, 'specialists', 0, row)
    jobFields.setPay(x, 'payroll', 0, row)
    jobFields.setOpenings(x, 0, row)
    jobFields.setPay(x, 'jobs', 0, row)
    jobFields.setWorkers(x, 0, row)
  }
  for (const { name, factory, slot, serviceName, school, office, basic, site } of posts) {
    if (!books[name]) invalidateWorkplaces(books)
    const x: Business = (books[name] ??= layOutBusiness({
      state: '稼働',
      rate: 1,
      profit: 0,
      reserves: 0,
      losses: 0,
      newHire: true,
      reason: '初回決算待ち',
    }))
    const service = serviceName !== undefined
    const gear = b.equipment?.[name]
    const job = site?.employment
    const machine = jobFields.machineFor(gear, job)
    const equipmentLevel = jobFields.automationAt(gear, machine)
    let level = school
      ? 1
      : service
        ? name === '医療' || name === '情報通信' || name === '教育・職業訓練'
          ? 2
          : 1
        : (equipmentLevel ?? automation)
    if (basic) {
      x.manualShift = manual ? manual.has(x) : manualShift(b, name, x, level, job)
      if (x.manualShift) level = 1
    }
    const contract = job && (job.columns.present[job.id] & contractFields) === contractFields
      ? job : undefined
    if (contract) contract.columns.hours[contract.id] = force ? hours : 0
    else jobFields.setPay(x, 'hours', force ? hours : 0, job)
    x.reinvested = 0
    const prior = prev ? (job ? job.columns.workers[job.id] : (x.workers ?? 0)) : 0
    const lastOpenings = prev ? (job ? job.columns.openings[job.id] : (x.openings ?? 0)) : 0
    const closed = job ? job.columns.state[job.id] === jobFields.closedState : x.state === '閉鎖'
    const row = branchRow(x)
    const profit = row ? row.columns.profit[row.id] : x.profit
    const revenue = row ? branchFacts.revenueAt(row) : x.revenue
    const promise =
      factory && prev
        ? prospects(b, name, x, revenue, profit, prior, lastOpenings)
        : undefined
    const skill = school
      ? 1.65
      : name === '造船所'
        ? 1.25
        : factory
          ? 1.12
          : 1
    const installed = school
      ? 1
      : service
        ? (equipmentLevel ?? 1)
        : level
    const improvement =
      installed > 1 ? productivityPremium(name, installed) - 1 : 0
    // Operators compete on what the installed machines can deliver.
    // Offices can bid for premium work only if households ordered it.
    // Farm wage offers absorb one third of the log change in area per worker.
    const output = toolsAt(b, name, jobFields.toolLevelAt(gear, machine) ?? null)
    const tools = name === '農場' ? Math.cbrt(output) : output
    const scope =
      service && tools > 1
        ? Math.min(systemScope(tools), b.serviceMarket?.[serviceName]?.quality ?? 1)
        : tools
    x.method =
      name === 'オフィス'
        ? '企業向けサービス'
        : school
          ? name === '研究所'
            ? '専門研究'
            : '職業教育'
          : service
            ? '対人サービス'
            : x.manualShift
              ? '手動運転'
              : method(level)
    const operator = operatorPremium(b, name, scope, equipmentLevel ?? 1)
    const procedure = service ? procedurePay(b, name) : 1
    if (rows) {
      quoteRow(
        rows, b, name, x, level, prior, promise, skill, improvement,
        operator, procedure, tools,
        service || school || name === 'オフィス' || !force || closed
          ? 0
          : vacancies(b, name, slot),
        protectedJobs, companies,
      )
      continue
    }
    const shortage = lastOpenings ? Math.max(0, 1 - prior / lastOpenings) : 0
    const plan =
      promise === undefined && regionalBooks
        ? regionalBooks.offerRow(b, row)
        : -1
    const factors =
      plan >= 0 ? regionalBooks!.prior.jobs.result!.columns : undefined
    let earnings: number, sales: number | undefined, losses: number
    if (row) {
      earnings = branchFacts.earningsTrendAt(row) ?? profit
      sales = branchFacts.turnoverTrendAt(row) ?? revenue
      losses = row.columns.losses[row.id]
    } else {
      earnings = x.earningsTrend ?? profit
      sales = x.turnoverTrend ?? revenue
      losses = x.losses
    }
    const margin = factors
      ? factors.margin[plan]
      : promise !== undefined
        ? limits(promise, -1, 1)
        : offerMargin(
            profit,
            revenue ?? 0,
            (row ? branchFacts.costAt(row) : x.cost) ?? 0,
          )
    const medical =
      name === '医療' || name === '介護' || name === '保育'
        ? b.serviceMarket?.[name]
        : undefined
    const queue = medical?.orders
      ? Math.max(0, 1 - medical.served / medical.orders)
      : 0
    // When appointments go unfilled, compete for staff at the local going rate.
    const outside =
      medical && prev?.employed
        ? Math.max(
            0,
            Math.min(3 * reference, prev.payroll / prev.employed) - reference,
          )
        : 0
    // Only profitable employers bid away their productivity gains.
    // Loss-making workshops cannot bid as though the unfilled vacancies
    // generated revenue. Use several closings of cash earnings to separate
    // prolonged losses from a one-off purchase. Keep service pricing separate.
    const industrial = !school && !service
    const headroom = !industrial
      ? 1
      : factors
        ? factors.headroom[plan]
        : wageHeadroom(promise ?? earnings, sales ?? 0)
    const gains = 1 + improvement * headroom * (1 + 0.45 * Math.max(0, margin))
    const bidding = Math.max(0, margin) * Math.min(1, 2 * shortage)
    let target =
      (1 + (operator - 1) * headroom) *
      procedure *
      gains *
      (1 + 0.3 * queue) *
      (reference + queue * outside) *
      (hours / 40) *
      skill *
      (1 + 0.07 * (level - 1) * headroom) *
      (1 - 0.32 * (1 - headroom)) *
      limits(
        1 +
          premium +
          0.46 * margin +
          0.95 * bidding +
          shortage * 0.65 * headroom -
          0.35 * (prev?.unemployment ?? 0),
        0.6,
        2.35,
      )
    if (industrial && prior && !b.openingContracts)
      target = scarcityPay(b, name, x, shortage, target, profit, earnings, prior, lastOpenings,
        job ? job.columns.wage[job.id] : x.wage)
    // Quoting a new schedule restores the full offer. Between reviews
    // renewShifts continues paying the actual shorter hours.
    const previousOffer = job
      ? (job.columns.present[job.id] & jobFields.payFlags.serviceOffer ? job.columns.serviceOffer[job.id] : undefined)
      : x.serviceOffer
    if (previousOffer !== undefined) {
      if (prior && !closed) jobFields.setPay(x, 'wage', previousOffer, job)
      jobFields.setPay(x, 'serviceOffer', undefined, job)
    }
    const oldWage = job ? job.columns.wage[job.id] : (x.wage ?? 0)
    const speed = target > oldWage ? 0.28 + 0.25 * bidding : 0.21
    const quote = force ? (oldWage ? oldWage + speed * (target - oldWage) : target) : 0
    if (contract) contract.columns.wage[contract.id] = quote
    else jobFields.setPay(x, 'wage', quote, job)
    let paused = job ? job.columns.state[job.id] === jobFields.pausedState : x.state === '休止'
    if (school && paused) {
      jobFields.setState(x, '稼働', job)
      paused = false
    }
    const visits = service ? serviceWork(b, serviceName, reference, hours) : undefined
    if (visits && tools > 1) {
      const capped = Math.min(quote, visits.wageBudget)
      if (job) job.columns.wage[job.id] = capped
      else x.wage = capped
    }
    const tasks = name === 'オフィス' ? officeWork(b, reference, hours) : visits
    if (tasks && tasks.demand > 0 && paused) {
      jobFields.setState(x, '稼働', job)
      x.rate = 1
      paused = false
    }
    const jobs = planPositions(b, name, x, hours, force, level, school, slot, closed, job, tasks)
    if (contract) contract.columns.jobs[contract.id] = jobs
    else jobFields.setPay(x, 'jobs', jobs, job)
    const planned = paused ? 0 : school ? jobs : x.rate ? Math.ceil(jobs * x.rate) : 0
    const plot = b.plots?.[name]
    const contracted = service && plot?.item === -1
    const offered = !school && prior > 0 && planned > 0
      ? affordablePosts(x, prior, oldWage, contracted, sales, planned, job)
      : planned
    if (contract) contract.columns.openings[contract.id] = offered
    else jobFields.setOpenings(x, offered, job)
    const quits = serviceDispute(x, prior, plot, job)
    const arrears = serviceHiringDelay(plot, x)
    const protectedStaff = protectedJobs && !closed
    const shareService =
      protectedStaff &&
      contracted &&
      plot.active === 1 &&
      x.reserves < prior * oldWage &&
      profit < 0 &&
      (losses >= 3 || arrears > 0)
    const shiftWage =
      protectedJobs && industrial && (losses >= 3 || arrears)
        ? Math.min(target, job ? job.columns.wage[job.id] : x.wage!)
        : undefined
    const qualification =
      service || school
        ? 0
        : Math.max(level - 1, 20 * operatorShare(name, level))
    // Retirement and voluntary mobility accumulate even in a two-person firm.
    const exits = prior * 0.012 + (job ? job.columns.exitRemainder[job.id] : (x.exitRemainder ?? 0))
    const natural = Math.min(prior - quits, Math.floor(exits))
    const remainder = exits - Math.floor(exits)
    if (contract) contract.columns.exitRemainder[contract.id] = remainder
    else jobFields.setPay(x, 'exitRemainder', remainder, job)
    let retained = protectedStaff
      ? Math.min(prior - natural - quits, Math.round(prior * scale))
      : Math.min(
          offered,
          Math.max(0, Math.floor(prior * 0.95 * scale) - quits),
        )
    let dismissed = 0
    if (
      protectedStaff &&
      (losses >= 3 || arrears >= 3) &&
      retained > offered
    ) {
      dismissed = Math.ceil((retained - offered) / 4)
      retained -= dismissed
    }
    // Applicants discount missed pay. Technical staffing needs are unchanged.
    const vacant = Math.max(0, offered - retained)
    const willing = Math.floor((vacant * Math.max(0, 3 - arrears)) / 3)
    if (contract) {
      const { columns: a, id } = contract
      if (!closed) a.dismissed[id] = dismissed
      a.trainedLimit[id] = Infinity
      a.present[id] &= ~jobFields.hasTrainingLimit
      a.departures[id] = prior - retained
      a.workers[id] = retained
    } else {
      if (!closed) jobFields.setPay(x, 'dismissed', dismissed, job)
      jobFields.setTrainedLimit(x, undefined, job)
      jobFields.setPay(x, 'departures', prior - retained, job)
      jobFields.setWorkers(x, retained, job)
    }
    kept += retained

    const shareRequired = specialistShare(name, b)
    const bid = (bids[count++] ??= {
      row: job,
      quote: 0,
      offered,
      office: false,
      shareService: false,
      shiftWage: undefined,
      retained: 0,
      school: false,
      shareRequired: 0,
      qualification: 0,
      credential: 0,
      training: 0,
      shop: x,
      left: 0,
      weight: 0,
      reputation: 0,
      share: 0,
    })
    bid.row = job
    bid.offered = offered
    bid.office = office
    bid.shareService = shareService
    bid.shiftWage = shiftWage
    bid.retained = retained
    bid.school = school
    bid.shareRequired = shareRequired
    bid.qualification = qualification
    bid.credential = Math.max(
      shareRequired,
      ((level - 1) / 160) * Number(!service && !school),
    )
    bid.training = qualification / 20
    bid.shop = x
    bid.left = willing
    bid.reputation = workplaceSignal(companies, plot)
    const wage = job ? job.columns.wage[job.id] : x.wage!
    bid.quote = wage
    bid.weight = wage * wage * (1 + 0.02 * bid.reputation)
    bid.share = 0
    if (qualification || shareRequired) credentialed.push(bid)
  }
  if (live && rows)
    return settleMarket(live, b, rows, active, reference, automation)
  bids.length = count
  return { bids, credentialed, retained: kept }
}

// Compute vacancies at the newly quoted wage before applying retention.
function planPositions(
  b: Base,
  name: string,
  x: Business,
  hours: number,
  force: number,
  level: number,
  school: boolean,
  slot: number | undefined,
  closed: boolean,
  row: Bid['row'],
  tasks?: { demand: number; output: number },
) {
  let jobs
  if (!force || closed) jobs = 0
  else if (school) jobs = academicVacancies(b.academy!, name, row ? row.columns.wage[row.id] : x.wage!)
  else if (tasks) {
    // Service output per worker already includes last period's robots.
    const posts =
      Math.round(tasks.demand / tasks.output) / (1 - (x.robots?.share ?? 0))
    if (x.robots) x.robots.share = robotShare(b, name, x, posts)
    jobs = Math.round(posts * (1 - (x.robots?.share ?? 0)))
  } else {
    // Expanded lines share crews. Capacity still scales with all lines.
    const lines = plantLines(b, x)
    const base = (vacancies(b, name, slot) * 40) / hours
    const posts = lines === 1 ? base : base * Math.sqrt(lines)
    const installedLevel = name === '商社' ? 1 : level
    let ratio = hiringRatio(name, installedLevel)
    if (x.robots) {
      x.robots.share = x.manualShift ? 0 : robotShare(b, name, x, posts * ratio)
      if (x.robots.share !== 0)
        ratio = 1 - automationRate(name, installedLevel, x.robots.share)
    }
    jobs = Math.max(1, Math.round(posts * ratio))
  }
  return jobs
}

function settleOffers(
  b: Base,
  bids: Bid[],
  credentialed: Bid[],
  kept: number,
  force: number,
  hours: number,
  reference: number,
  automation: number,
) {
  const books = b.businesses!,
    prev = b.labor
  // Incumbents have first claim. Excess personnel stay on payroll but
  // cannot operate a more advanced line without the necessary qualifications.
  if (kept > force) {
    // Every workplace loses the same share. Taking them in order would empty
    // the first plants on the list to the last hand.
    const excess = kept - force
    let left = excess
    const leave = (bid: Bid, n: number) => {
      bid.retained -= n
      jobFields.setWorkers(bid.shop, bid.retained, bid.row)
      if (bid.row) bid.row.columns.departures[bid.row.id] += n
      else bid.shop.departures! += n
      left -= n
    }
    for (const bid of bids)
      leave(bid, Math.floor((bid.retained * excess) / kept))
    for (const bid of bids) {
      if (!left) break
      leave(bid, Math.min(left, bid.retained, 1))
    }
    for (const bid of bids) {
      if (!left) break
      leave(bid, Math.min(left, bid.retained))
    }
    kept = force
  }
  const a = b.academy
  let engineers = a?.engineers ?? 0,
    skilled = a?.skilled ?? 0,
    scientists = a?.scientists ?? 0
  const few = force * 1e-5
  credentialed.sort(
    (a, b) =>
      Number(b.offered <= few) - Number(a.offered <= few) ||
      b.weight - a.weight,
  )
  // Non-academic specialties and automation share one engineering pool.
  // If incumbents need more credentials than are available, share the
  // shortage across workplaces before allocating new vacancies by wage.
  let required = 0
  for (const bid of credentialed)
    if (!bid.school) required += Math.ceil(bid.retained * bid.credential)
  const open: Bid[] = []
  for (const bid of credentialed) {
    const ratio = bid.credential
    const reserved = Math.ceil(bid.retained * ratio)
    const available = Math.max(0, bid.school ? scientists : engineers)
    const assigned =
      !bid.school && required > available
        ? Math.floor((available * reserved) / required)
        : Math.min(available, reserved)
    if (!bid.school) required -= reserved
    if (bid.school) scientists -= assigned
    else engineers -= assigned
    const trained = Math.min(
      ratio ? Math.floor(assigned / ratio + 1e-8) : bid.retained,
      bid.qualification
        ? Math.floor((skilled * 20 + 19) / bid.qualification)
        : bid.retained,
      bid.retained,
    )
    if (trained < bid.retained) jobFields.setTrainedLimit(bid.shop, trained, bid.row)
    else if (bid.offered > few) open.push(bid)
    skilled -= Math.floor((trained * bid.qualification) / 20)
  }
  // Far more posts are advertised than can be filled in a month. Employers
  // compete for the free specialists by pay; none can reserve them all.
  const remaining: Bid[] = []
  ration(open, remaining, scientists, true)
  ration(open, remaining, engineers, false)
  ration(open, remaining, skilled)
  for (const bid of credentialed) {
    const ratio = bid.credential
    const row = bid.row
    if (row ? row.columns.present[row.id] & jobFields.hasTrainingLimit : bid.shop.trainedLimit != null) {
      bid.left = 0
      continue
    }
    const pool = bid.school ? scientists : engineers
    const current = Math.ceil(bid.retained * ratio)
    const max = ratio
      ? Math.floor((current + Math.max(0, pool)) / ratio + 1e-8)
      : force
    bid.left = Math.max(
      0,
      Math.min(
        bid.left,
        max - bid.retained,
        bid.qualification
          ? Math.floor((Math.max(0, skilled) * 20) / bid.qualification)
          : force,
      ),
    )
    const extra = Math.ceil((bid.retained + bid.left) * ratio) - current
    if (bid.school) scientists -= extra
    else engineers -= extra
    skilled -= Math.floor((bid.left * bid.qualification) / 20)
  }
  // Clerical posts compete for general secondary graduates. Professional
  // seats were reserved above and do not draw from this pool a second time.
  let secondary = Math.floor(
    Math.max(
      0,
      force - (a?.skilled ?? 0) - (a?.scientists ?? 0) - (a?.engineers ?? 0),
    ) * (b.occupations?.secondary ?? 0.65),
  )
  for (const bid of bids)
    if (bid.office)
      secondary -= Math.floor(bid.retained * (1 - bid.shareRequired))
  for (const bid of bids)
    if (bid.office && bid.left) {
      const ratio = 1 - bid.shareRequired
      bid.left = Math.min(bid.left, Math.floor(Math.max(0, secondary) / ratio))
      secondary -= Math.floor(bid.left * ratio)
    }
  // A separation during this review takes one matching round. Direct
  // employer-to-employer moves already have a destination.
  const searching = Math.max(0, Math.min(force, prev?.employed ?? 0) - kept)
  clearMarket(bids, force - kept - searching, few)
  const switches = kept ? matchOffers(bids) : 0
  let payroll = 0,
    employed = 0,
    openings = 0
  let missing = 0
  for (const {
    shop: x,
    row,
    offered,
    retained,
    shareRequired,
    shiftWage,
    shareService,
  } of bids) {
    const workers = row ? row.columns.workers[row.id] : x.workers!
    const limit = row ? row.columns.trainedLimit[row.id] : (x.trainedLimit ?? Infinity)
    const specialists = Math.ceil(Math.min(workers, limit) * shareRequired)
    if (row && (row.columns.present[row.id] & hiringFields) === hiringFields) {
      row.columns.hired[row.id] = workers - retained
      row.columns.specialists[row.id] = specialists
    } else {
      jobFields.setPay(x, 'hired', workers - retained, row)
      jobFields.setPay(x, 'specialists', specialists, row)
    }
    openings += offered ?? 0
    missing += Math.max(0, (offered ?? 0) - workers)
    // Public workplaces retain staff on reduced hours when the grant falls.
    if ((x === books.研究所 || x === books.大学) && a && workers) {
      const share = facultyShare(a)
      const ceiling =
        a.allowance * (x === books.研究所 ? 1 - share : share) * 0.87
      const wage = row ? row.columns.wage[row.id] : x.wage!
      if (workers * wage > ceiling) {
        const scheduled = row ? row.columns.hours[row.id] : x.hours!
        jobFields.setPay(x, 'hours', scheduled * (ceiling / (workers * wage)), row)
        jobFields.setPay(x, 'wage', ceiling / workers, row)
      }
    }
    // Share the scheduled work among protected incumbents. Keep at least
    // half-time for standby and use the full shift offer, not last month's
    // already reduced pay. No extra hours are counted as production.
    if (shiftWage !== undefined && workers > offered) {
      const share = Math.max(0.5, offered / workers)
      jobFields.setPay(x, 'hours', hours * share, row)
      jobFields.setPay(x, 'wage', shiftWage * share, row)
    }
    if (shareService) shareServiceShifts(x, hours, row)
    const due = workers * (row ? row.columns.wage[row.id] : x.wage!)
    jobFields.postPayroll(x, due, row)
    payroll += due
    employed += workers
  }
  b.labor = {
    switches,
    searching,
    vacancyRate: openings ? missing / openings : 0,
    contractedWorkers: employed,
    paidWorkers: employed,
    force,
    employed,
    reference,
    automation,
    payroll,
    incomeTax: payroll * (b.incomeRate ?? incomeRate),
    unemployed: force - employed,
    unemployment: force ? (force - employed) / force : 0,
  }
}
export { laborEfficiency } from './staffingFactor'

// Wages and taxes refer to the just-settled period. Layoffs, departures
// and loss of residents affect the current headcount, never earned wages.
export function reconcileWorkforce(b: Base, force = workforce(b)) {
  const l = b.labor
  if (!l || !b.businesses) return
  resizeAcademy(b, force)
  const protect = employmentProtected(b)
  if (engine?.world) return reconcileMarket(engine.world, b, force, protect)
  let employed = 0
  // Most departures remove only a few workers. In that case the first
  // lowest-paid job alone absorbs the change, just as in a stable wage sort.
  const sites = workplaces(b.businesses)
  const range = workplaceRange(sites)
  let cheapest: Workplace | undefined
  let cheapestCount = 0, cheapestWage = Infinity
  let ranked = true
  for (let i = 0; i < sites.length; i++) {
    const site = sites[i]
    const x = site.shop
    const columns = range ? range.columns : site.employment?.columns
    const id = range ? range.ids[i] : (site.employment?.id ?? -1)
    const state = columns ? columns.state[id] : 0
    const closed = columns ? state === jobFields.closedState : x.state === '閉鎖'
    const paused = columns ? state === jobFields.pausedState : x.state === '休止'
    if (paused || closed || !force) jobFields.setOpenings(x, 0, site.employment)
    if (closed || (!protect && paused) || !force) {
      jobFields.setPay(x, 'specialists', 0, site.employment)
      jobFields.setWorkers(x, 0, site.employment)
      if (closed) jobFields.setPay(x, 'jobs', 0, site.employment)
      continue
    }
    const workers = columns ? columns.workers[id] : (x.workers ?? 0)
    if (workers && l.employed > force) {
      const wage = columns
        ? (columns.present[id] & jobFields.payFlags.wage ? columns.wage[id] : NaN)
        : (x.wage ?? NaN)
      if (!Number.isFinite(wage)) ranked = false
      else if (wage < cheapestWage) {
        cheapestWage = wage
        cheapest = site
        cheapestCount = workers
      }
    }
    employed += workers
  }
  if (employed > force) {
    let excess = employed - force
    const pay = ({ employment: row, shop }: Workplace) => row
      ? (row.columns.present[row.id] & jobFields.payFlags.wage ? row.columns.wage[row.id] : NaN)
      : (shop.wage ?? NaN)
    const jobs =
      ranked && cheapest && cheapestCount >= excess
        ? [cheapest]
        : sites
            .filter(({ employment: row, shop }) => row ? row.columns.workers[row.id] : shop.workers)
            .sort((a, b) => pay(a) - pay(b))
    for (const { shop: x, employment: row } of jobs) {
      const workers = row ? row.columns.workers[row.id] : x.workers!
      const cut = Math.min(excess, workers)
      const specialists = row ? row.columns.specialists[row.id] : (x.specialists ?? 0)
      jobFields.setPay(x, 'specialists', workers
        ? Math.ceil((specialists * (workers - cut)) / workers)
        : 0, row)
      jobFields.setWorkers(x, workers - cut, row)
      employed -= cut
      excess -= cut
      if (!excess) break
    }
  }
  l.force = force
  if (l.growers) {
    l.growers = Math.min(l.growers, force - employed)
    employed += l.growers
  }
  l.employed = employed
  l.unemployed = force - employed
  l.searching = Math.min(l.searching ?? 0, l.unemployed)
  l.unemployment = force ? l.unemployed / force : 0
}

export function laborSnapshot(w: World) {
  const out: Record<
    string,
    [number, number, number, number, number, number, number, number]
  > = {}
  for (const id in w.bases) {
    const b = w.bases[id],
      l = b.labor
    if (!l || b.status === 'abandoned' || b.unmanned) continue
    const realPayroll = (l.payroll * 100) / consumerIndex(b)
    for (const key of [b.id, b.ownerId, b.bodyId]) {
      const v = (out[key] ??= [0, 0, 0, 0, 0, 0, 0, 0])
      v[0] += l.force
      v[1] += l.employed
      v[2] += l.payroll
      v[3] += l.incomeTax
      v[4] += l.paidWorkers ?? l.employed
      v[5] += b.insurance?.premiums ?? 0
      v[6] += realPayroll
      v[7] += l.switches ?? 0
    }
  }
  return out
}
