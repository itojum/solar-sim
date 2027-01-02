import { branchRow } from './branchLedger'
import { offerMargin, wageHeadroom } from './jobPlans'
import { regionalBooks } from './regionalBooks'
import * as branchFacts from './branchFacts'
import type { RegionalHiring } from './regionalHiring'
import { reviewEmployment } from './smallEconomy'
import { emergencyReasons } from './rotation'
import { mobilityRate, preparePlan, type LaborReview } from './laborPlan'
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
import { workplaces, invalidateWorkplaces, operatingSites } from './workplaces'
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
) {
  const l = b.labor
  if (
    !l?.employed ||
    !x.workers ||
    !x.openings ||
    !x.wage ||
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
  const affordable = x.wage + (0.5 * surplus) / x.workers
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
  expansionProfit?: number,
) {
  if (prior <= 0 || !x.wage || !x.openings || x.newHire) return
  const free = Math.max(
    0,
    x.reserves -
      (x.arrears ?? 0) -
      (x.customerFunds ?? 0) -
      (x.merchantDue ?? 0) -
      (x.advanced ?? 0),
  )
  if (sales !== undefined && oldWage > 0) {
    const payroll = prior * oldWage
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
    if (x.wage > oldWage) x.wage = Math.min(x.wage, budget / prior)
    if (x.openings > prior)
      x.openings = Math.min(
        x.openings,
        Math.max(prior, Math.floor(budget / x.wage)),
      )
  }
  // Sales also pay for inputs. Limit net new posts to the surplus and
  // one third of uncommitted reserves, at the final offered wage.
  if (expansionProfit !== undefined && x.openings > prior && x.wage > 0) {
    const headroom = Math.max(0, expansionProfit + free / 3)
    x.openings = Math.min(x.openings, prior + Math.floor(headroom / x.wage))
  }
}

// Hours can be shared only at contract renewal. The technical jobs
// estimate already covers the order book, so do not apply the hiring freeze
// (openings), a strike or a loss-related staffing cut to it a second time.
export function shareServiceShifts(x: Business, hours: number) {
  const staff =
    Math.min(x.workers ?? 0, x.trainedLimit ?? Infinity) * (1 - (x.strike ?? 0))
  const needed = x.jobs ?? staff
  if (!staff || needed >= staff || !x.wage || x.state === '閉鎖') return
  const share = Math.max(0.5, needed / staff)
  x.serviceOffer = x.wage
  x.wage *= share
  x.hours = hours * share
}

const baseWage = 0.15
// Separate local services now hire their own workforce. These positions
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
export function manualShift(b: Base, name: string, x: Business, level: number) {
  const l = b.labor,
    a = b.academy,
    p = b.plant
  const i = basicItems(name)[0]
  if (
    !l ||
    !a ||
    !p ||
    i == null ||
    level <= 1 ||
    !x.openings ||
    b.unmanned ||
    x.state !== '稼働'
  )
    return false
  const automatic =
    1 - automationRate(name, level, x.manualShift ? 0 : x.robots?.share)
  const posts = x.manualShift
    ? x.openings
    : x.openings / Math.max(0.01, automatic)
  const available = (x.workers ?? 0) + l.unemployed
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
    : Math.min(trained, x.trainedLimit ?? Infinity)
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
      bid.shop.workers! += bid.left
      bid.left = 0
    }
    demand += bid.left
  }
  if (demand <= available) {
    for (const bid of bids) bid.shop.workers! += bid.left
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
      bid.shop.workers! += bid.left
      bid.left = 0
      capped = true
    }
    if (capped) continue
    for (const bid of bids) {
      const raw = price * bid.weight * bid.left
      const count = Math.floor(raw)
      bid.shop.workers! += count
      available -= count
      bid.share = raw - count
    }
    bids.sort((a, b) => b.share - a.share)
    for (const bid of bids) {
      if (available <= 0) break
      if (bid.share > 0) {
        bid.shop.workers!++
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
    bid.left = Math.max(0, bid.left + bid.retained - bid.shop.workers!)
    if (bid.left && !bid.school) top = Math.max(top, bid.shop.wage!)
  }
  if (!top) return 0
  bids.sort((a, b) => a.shop.wage! - b.shop.wage!)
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
    const threshold = x.wage! * 1.08
    if (bids[destination].shop.wage! <= threshold) break
    // Workers in idle or overstaffed establishments are more willing to leave.
    const redundant = Math.max(0, bid.retained - x.openings!) / bid.retained
    const rate = mobilityRate(redundant, !!x.laborPlan)
    const mobile =
      bid.retained * rate * (1 - 0.03 * bid.reputation) +
      (x.mobilityFraction ?? 0)
    let seekers = Math.floor(mobile)
    x.mobilityFraction = mobile - seekers
    while (seekers && destination > i) {
      const to = bids[destination]
      if (to.school || !to.left) {
        destination--
        continue
      }
      if (to.shop.wage! <= threshold) return switches
      const moved = Math.min(seekers, to.left)
      x.workers! -= moved
      x.departures! += moved
      bid.retained -= moved
      to.shop.workers! += moved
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
  let need = 0,
    technical = 0
  for (const { name, shop: x, plot, gear } of operatingSites(b)) {
    if (
      academic(name) ||
      x.state === '閉鎖' ||
      serviceHiringDelay(plot, x) >= 3
    )
      continue
    const gap = Math.max(
      0,
      (x.openings ?? 0) - Math.min(x.workers ?? 0, x.trainedLimit ?? Infinity),
    )
    if (!gap) continue
    need += gap * specialistShare(name, b)
    if (!isService(name)) {
      const level = x.manualShift ? 1 : (gear?.levels.automation ?? 1)
      technical +=
        gap *
        Math.max(operatorShare(name, level), (efficiencyGrade(level) - 1) / 20)
    }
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
) {
  const p = b.plant
  if (
    !p?.productionCost ||
    !(x.reserves > 0) ||
    !x.openings ||
    (x.workers ?? 0) > 0.5 * x.openings ||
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

type HiringReview = LaborReview & { region?: RegionalHiring }

// Hold the last negotiated rates between reviews. Headcount and payroll
// are current flows, never copy last month's disbursements or transfers.
export function renewShifts(
  b: Base,
  automation: number,
  companies?: World['companies'],
  review?: HiringReview,
) {
  const l = b.labor,
    books = b.businesses
  const force = workforce(b)
  if (
    !l ||
    !books ||
    l.automation !== automation ||
    (!!b.office?.posts && !books.商社?.jobs) ||
    (b.academy?.active && (!books.研究所 || !books.大学)) ||
    b.yardActivity?.recruiting != null ||
    Math.abs(force - l.force) > l.force * 0.05
  )
    return recruit(b, automation, companies, review)
  releasePlots(b)
  reconcileWorkforce(b, force)
  if (review) retrain(b)
  prepareServices(b)
  // The undated Wasm renewal does not carry monthly fractional departures.
  if (engine?.world && !review) return renewMarket(engine.world, b)
  let payroll = 0, openings = 0, missing = 0
  for (const { name, shop: x, plot } of operatingSites(b)) {
    x.hired = x.departures = x.reinvested = 0
    // As in recruit, keep the closure headcount for the facility record.
    if (x.state !== '閉鎖') x.dismissed = 0
    const prior = x.workers ?? 0
    x.departures = serviceDispute(x, prior, plot)
    if (review) {
      if (x.state === '閉鎖') x.laborPlan = undefined
      const exits = prior * 0.004 + (x.exitRemainder ?? 0)
      x.departures += Math.min(prior - x.departures, Math.floor(exits))
      x.exitRemainder = exits - Math.floor(exits)
    }
    const n = prior - x.departures
    if (review) {
      openings += x.openings ?? 0
      missing += Math.max(0, (x.openings ?? 0) - n)
    }
    if (x.departures) {
      x.workers = n
      x.specialists = Math.ceil(((x.specialists ?? 0) * n) / prior)
      l.employed -= x.departures
    }
    if (n && academic(name) && b.academy) {
      const share = facultyShare(b.academy)
      const cap =
        b.academy.allowance * (name === '研究所' ? 1 - share : share) * 0.87
      if (n * x.wage! > cap) {
        x.hours! *= cap / (n * x.wage!)
        x.wage = cap / n
      }
    }
    x.disbursed = x.payroll = n * (x.wage ?? 0)
    payroll += x.payroll
  }
  if (review) l.vacancyRate = openings ? missing / openings : 0
  l.searching = l.force - l.employed - l.unemployed
  l.unemployed = l.force - l.employed
  l.unemployment = l.force ? l.unemployed / l.force : 0
  l.switches = 0
  l.contractedWorkers = l.paidWorkers = l.employed
  l.payroll = payroll
  l.incomeTax = payroll * (b.incomeRate ?? incomeRate)
}

export function settleEmployment(
  b: Base,
  automation: number,
  companies: World['companies'] | undefined,
  day: number,
  region?: RegionalHiring,
) {
  if (b.labor?.settledDay === day) return
  const reasons = emergencyReasons(b, day)
  const emergency = (reasons & ~(b.labor?.emergencyReasons ?? 0)) !== 0
  const review = {
    day,
    emergency,
    region: !reasons && region?.members.has(b) ? region : undefined,
  }
  if (reviewEmployment(b, day, reasons))
    recruit(b, automation, companies, review)
  else renewShifts(b, automation, companies, review)
  b.labor!.settledDay = day
  b.labor!.emergencyReasons = reasons
}

export function recruit(b: Base, automation: number, companies?: World['companies'], review?: HiringReview) {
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
  for (const { name, shop, gear } of operatingSites(b)) {
    const n = shop.workers ?? 0
    if (!n) continue
    trained += n * (efficiencyGrade(gear?.levels.automation ?? 1) - 1)
    if (gear?.tools != null)
      logTools +=
        n * Math.log(toolsAt(b, name, gear.tools) * throughput(b, name))
    occupied += n
  }
  // Index reservation pay to both essentials and the broad consumer basket.
  // A local glut of food should not erase the purchasing power of productivity gains.
  // When processed food sells out, its posted price is no longer a
  // purchasable wage benchmark. Keep the fixed statistical CPI unchanged.
  const region = review?.region
  const market = region?.market ?? b
  const essentials = region?.essentials ?? basket(market)
  const benchmark = region?.benchmark ?? (market.plant?.stock[31]
    ? limits(consumerIndex(market) / 100, 0.5, 4)
    : essentials)
  if (region?.market) {
    region.essentials = essentials
    region.benchmark = benchmark
  }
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
      b, books, automation, force, hours, reference, premium, companies, manual, review,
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
    undefined,
    review,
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
  }[]
  rows?: ReturnType<typeof workplaces>
  inactive: Business[]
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
  review?: HiringReview,
) {
  const prev = b.labor
  premium = review?.region?.premium ?? premium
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
    for (const { name, shop } of current)
      if (!active.has(name)) inactive.push(shop)
  }
  for (const x of inactive) {
    x.laborPlan = undefined
    x.departures = x.workers ?? 0
    x.hired = x.disbursed = 0
    x.workers = x.jobs = x.openings = x.payroll = x.specialists = 0
  }
  for (const { name, factory, slot, serviceName, school, office, basic } of posts) {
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
    let level = school
      ? 1
      : service
        ? name === '医療' || name === '情報通信' || name === '教育・職業訓練'
          ? 2
          : 1
        : (gear?.levels.automation ?? automation)
    if (basic) {
      x.manualShift = manual ? manual.has(x) : manualShift(b, name, x, level)
      if (x.manualShift) level = 1
    }
    preparePlan(x, review)
    x.hours = force ? hours : 0
    x.reinvested = 0
    const prior = prev ? (x.workers ?? 0) : 0
    const row = branchRow(x)
    const profit = row ? row.columns.profit[row.id] : x.profit
    const revenue = row ? branchFacts.revenueAt(row) : x.revenue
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
    const plot = b.plots?.[name]
    const industrial = !school && !service
    // A fixed hourly rate overrides the offer until the next wage review.
    // Protected firms may still need the target for work sharing. Joint
    // operators report their own arrears later, during serviceDispute.
    const shared = plot && plot.item >= -1 && plot.lots.length >= 2
    const needsTarget = protectedJobs && industrial && (losses >= 3 || x.delinquent || shared)
    const hourly = x.laborPlan?.hourly
    const quoteWage = rows || !hourly || needsTarget
    // Service wage caps still depend on installed tools between reviews.
    const output = quoteWage || service ? toolsAt(b, name, gear?.tools ?? null) : 1
    const tools = name === '農場' ? Math.cbrt(output) : output
    let target = 0, bidding = 0, shortage = 0
    if (quoteWage) {
      const promise =
        factory && prev ? prospects(b, name, x, revenue, profit) : undefined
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
          ? (gear?.levels.automation ?? 1)
          : level
      const improvement =
        installed > 1 ? productivityPremium(name, installed) - 1 : 0
      // Operators compete on what the installed machines can deliver.
      // Offices can bid for premium work only if households ordered it.
      // Farm wage offers absorb one third of the log change in area per worker.
      const scope =
        service && tools > 1
          ? Math.min(systemScope(tools), b.serviceMarket?.[serviceName]?.quality ?? 1)
          : tools
      const operator = operatorPremium(b, name, scope, gear?.levels.automation ?? 1)
      const procedure = service ? procedurePay(b, name) : 1
      if (rows) {
        quoteRow(
          rows, b, name, x, level, prior, promise, skill, improvement,
          operator, procedure, tools,
          service || school || name === 'オフィス' || !force || x.state === '閉鎖'
            ? 0
            : vacancies(b, name, slot),
          protectedJobs, companies,
        )
        continue
      }
      shortage =
        prev && x.openings ? Math.max(0, 1 - prior / x.openings) : 0
      const plan =
        promise === undefined && regionalBooks
          ? regionalBooks.offerRow(b, row)
          : -1
      const factors =
        plan >= 0 ? regionalBooks!.prior.jobs.result!.columns : undefined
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
      const headroom = !industrial
        ? 1
        : factors
          ? factors.headroom[plan]
          : wageHeadroom(promise ?? earnings, sales ?? 0)
      const gains = 1 + improvement * headroom * (1 + 0.45 * Math.max(0, margin))
      bidding = Math.max(0, margin) * Math.min(1, 2 * shortage)
      target =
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
        target = scarcityPay(b, name, x, shortage, target, profit, earnings)
    }
    // Quoting a new schedule restores the full offer. Between reviews
    // renewShifts continues paying the actual shorter hours.
    if (x.serviceOffer !== undefined) {
      if (prior && x.state !== '閉鎖') x.wage = x.serviceOffer
      x.serviceOffer = undefined
    }
    const oldWage = x.wage ?? 0
    if (hourly) x.wage = hourly * x.hours
    else {
      let speed = target > oldWage ? 0.28 + 0.25 * bidding : 0.21
      // Close two quarters of the gap at the six-month review, only when
      // hiring is short and both recent and smoothed profits support a raise.
      if (
        x.laborPlan && target > oldWage &&
        prior && shortage > 0 && profit > 0 && earnings > 0 && !x.arrears
      ) speed *= 2 - speed
      x.wage = force ? (x.wage ? x.wage + speed * (target - x.wage) : target) : 0
    }
    if (school && x.state === '休止') x.state = '稼働'
    const visits = service ? serviceWork(b, serviceName, reference, hours) : undefined
    if (visits && tools > 1) x.wage = Math.min(x.wage, visits.wageBudget)
    const tasks = name === 'オフィス' ? officeWork(b, reference, hours) : visits
    x.openings = planPositions(b, name, x, hours, force, level, school, slot, tasks)
    const contracted = service && plot?.item === -1
    if (!school && prior > 0 && x.openings > 0)
      limitPayrollGrowth(
        x, prior, oldWage, contracted, sales,
        x.laborPlan && industrial ? Math.min(profit, earnings) : undefined,
      )
    const budget = x.laborPlan
    if (budget && budget.remaining < 0)
      budget.remaining = Math.max(0, x.openings - prior + Math.ceil(prior * 0.012))
    const quits = serviceDispute(x, prior, plot)
    const arrears = serviceHiringDelay(plot, x)
    const protectedStaff = protectedJobs && x.state !== '閉鎖'
    const shareService =
      protectedStaff &&
      contracted &&
      plot.active === 1 &&
      x.reserves < prior * oldWage &&
      profit < 0 &&
      (losses >= 3 || arrears > 0)
    const shiftWage =
      protectedJobs && industrial && (losses >= 3 || arrears)
        ? Math.min(target, x.wage)
        : undefined
    const qualification =
      service || school
        ? 0
        : Math.max(level - 1, 20 * operatorShare(name, level))
    // The opening GDP calibration uses the historical undated auction.
    // Every active workplace in a playable closing has a dated plan.
    const exits = prior * (budget ? 0.004 : 0.012) + (x.exitRemainder ?? 0)
    const natural = Math.min(prior - quits, Math.floor(exits))
    x.exitRemainder = exits - Math.floor(exits)
    let retained = protectedStaff
      ? Math.min(prior - natural - quits, Math.round(prior * scale))
      : Math.min(
          x.openings,
          Math.max(
            0,
            Math.floor(prior * (budget ? 1 : 0.95) * scale) -
              quits -
              (budget ? natural : 0),
          ),
        )
    if (x.state !== '閉鎖') x.dismissed = 0
    if (
      protectedStaff &&
      (losses >= 3 || arrears >= 3) &&
      retained > x.openings
    ) {
      x.dismissed = Math.ceil((retained - x.openings) / 4)
      retained -= x.dismissed
    }
    // Applicants discount missed pay. Technical staffing needs are unchanged.
    const vacant = Math.min(budget?.remaining ?? Infinity, Math.max(0, x.openings - retained))
    const willing = Math.floor((vacant * Math.max(0, 3 - arrears)) / 3)
    x.trainedLimit = undefined
    x.departures = prior - retained
    x.workers = retained
    kept += x.workers

    const shareRequired = specialistShare(name, b)
    const bid = (bids[count++] ??= {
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
    if (budget && !budget.hourly && x.hours && x.wage) {
      budget.hourly = x.wage / x.hours
      budget.wageDay = review!.day
    }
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
    bid.weight = x.wage * x.wage * (1 + 0.02 * bid.reputation)
    bid.share = 0
    if (qualification || shareRequired) credentialed.push(bid)
  }
  if (live && rows)
    return settleMarket(live, b, rows, active, reference, automation, review?.day)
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
  tasks?: { demand: number; output: number },
) {
  if (tasks && tasks.demand > 0 && x.state === '休止') {
    x.state = '稼働'
    x.rate = 1
  }
  if (!force || x.state === '閉鎖') x.jobs = 0
  else if (school) x.jobs = academicVacancies(b.academy!, name, x.wage!)
  else if (tasks) {
    // Service output per worker already includes last period's robots.
    const posts =
      Math.round(tasks.demand / tasks.output) / (1 - (x.robots?.share ?? 0))
    if (x.robots) x.robots.share = robotShare(b, name, x, posts)
    x.jobs = Math.round(posts * (1 - (x.robots?.share ?? 0)))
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
    x.jobs = Math.max(1, Math.round(posts * ratio))
  }
  if (x.state === '休止') return 0
  if (school) return x.jobs
  return x.rate ? Math.ceil(x.jobs * x.rate) : 0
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
      bid.shop.workers = bid.retained
      bid.shop.departures! += n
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
      Number(b.shop.openings! <= few) - Number(a.shop.openings! <= few) ||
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
    if (trained < bid.retained) bid.shop.trainedLimit = trained
    if (bid.shop.trainedLimit == null && bid.shop.openings! > few)
      open.push(bid)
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
    if (bid.shop.trainedLimit != null) {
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
    retained,
    shareRequired,
    shiftWage,
    shareService,
  } of bids) {
    x.hired = x.workers! - retained
    if (x.laborPlan) x.laborPlan.remaining -= x.hired
    x.specialists = Math.ceil(
      Math.min(x.workers!, x.trainedLimit ?? Infinity) * shareRequired,
    )
    openings += x.openings ?? 0
    missing += Math.max(0, (x.openings ?? 0) - x.workers!)
    // Public workplaces retain staff on reduced hours when the grant falls.
    if ((x === books.研究所 || x === books.大学) && a && x.workers) {
      const share = facultyShare(a)
      const ceiling =
        a.allowance * (x === books.研究所 ? 1 - share : share) * 0.87
      if (x.workers * x.wage! > ceiling) {
        x.hours! *= ceiling / (x.workers * x.wage!)
        x.wage = ceiling / x.workers
      }
    }
    // Share the scheduled work among protected incumbents. Keep at least
    // half-time for standby and use the full shift offer, not last month's
    // already reduced pay. No extra hours are counted as production.
    if (shiftWage !== undefined && x.workers! > x.openings!) {
      const share = Math.max(0.5, x.openings! / x.workers!)
      x.hours = hours * share
      x.wage = shiftWage * share
    }
    if (shareService) shareServiceShifts(x, hours)
    x.payroll = x.workers! * x.wage!
    x.disbursed = x.payroll
    payroll += x.payroll
    employed += x.workers!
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
  let cheapest: Business | undefined
  let ranked = true
  for (const { shop: x } of workplaces(b.businesses)) {
    if (x.state === '休止') x.openings = 0
    if (x.state === '閉鎖' || (!protect && x.state === '休止') || !force) {
      x.specialists = 0
      x.workers = x.openings = 0
      if (x.state === '閉鎖') x.jobs = 0
    }
    if (x.workers && l.employed > force) {
      if (!Number.isFinite(x.wage)) ranked = false
      else if (!cheapest || x.wage! < cheapest.wage!) cheapest = x
    }
    employed += x.workers ?? 0
  }
  if (employed > force) {
    let excess = employed - force
    const jobs =
      ranked && cheapest && cheapest.workers! >= excess
        ? [cheapest]
        : Object.values(b.businesses)
            .filter((x) => x.workers)
            .sort((a, b) => a.wage! - b.wage!)
    for (const x of jobs) {
      const cut = Math.min(excess, x.workers!)
      x.specialists = x.workers
        ? Math.ceil(((x.specialists ?? 0) * (x.workers - cut)) / x.workers)
        : 0
      x.workers! -= cut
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
