import { namedLedger } from './namedLedger'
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
import { workplaces, invalidateWorkplaces, operatingSites, type Workplace } from './workplaces'
import { procedurePay, throughput } from './serviceMethods'
import { systemScope, operatorPremium, toolsAt } from './workstations'
import { officeWork } from './businessOffice'
import { releasePlots } from './subsistence'
import { operatorShare, operators, desk } from './occupations'
import { efficiencyGrade, efficiencyLabel, maxEfficiency } from '../data/efficiency'
import { plantLines } from './pitLines'
import { consumerIndex } from './cpi'
import { automationRate, productivityPremium } from './automation'
import { robotShare } from './robots'
import { specialistShare, employmentProtected, dispute } from './employment'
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
) {
  const l = b.labor
  if (
    !l?.employed ||
    !x.workers ||
    !x.openings ||
    !x.wage ||
    (x.arrears && x.arrears > 0.01) ||
    shortage <= 0 ||
    x.profit <= 0
  )
    return target
  const i =
    basicItems(name)[0] ??
    (name === '建材工場' ? 33 : name === '酸素プラント' ? 5 : -1)
  const p = b.plant
  if (i < 0 || !p || !(p.target[i] > p.stock[i])) return target
  const gap = 1 - p.stock[i] / p.target[i]
  const surplus = Math.min(x.profit, x.earningsTrend ?? x.profit)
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
) {
  const sales = x.turnoverTrend ?? x.revenue
  if (
    sales === undefined ||
    prior <= 0 ||
    oldWage <= 0 ||
    !x.wage ||
    !x.openings ||
    x.newHire
  )
    return
  if (x.wage <= oldWage && x.openings <= prior) return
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
  if (x.wage > oldWage) x.wage = Math.min(x.wage, budget / prior)
  if (x.openings > prior)
    x.openings = Math.min(
      x.openings,
      Math.max(prior, Math.floor(budget / x.wage)),
    )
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

// These coefficients depend on the catalogue and equipment generation
// only. The hiring pass still reads actual pay, skills, demand and robots.
function jobProfile(name: string) {
  const school = academic(name)
  const service = isService(name) ? name : undefined
  const industrial = !school && !service
  let work = 0
  for (const i of factoryItems(name)) work += normal[i] * products[i].price
  const qualification: number[] = [],
    premium: number[] = [],
    automated: number[] = []
  for (let level = 0; level <= maxEfficiency; level++) {
    qualification.push(
      industrial ? Math.max(level - 1, 20 * operatorShare(name, level)) : 0,
    )
    premium.push(level > 1 ? productivityPremium(name, level) - 1 : 0)
    automated.push(automationRate(name, name === '商社' ? 1 : level))
  }
  return {
    work,
    qualification,
    premium,
    automated,
    industrial,
    specialist: name === '医療' || name === '商業・生活支援' || name === '情報通信'
      ? undefined
      : specialistShare(name),
    scarcity: !!basicItems(name).length || name === '建材工場' || name === '酸素プラント',
    level: school
      ? 1
      : service
        ? name === '医療' || name === '情報通信' || name === '教育・職業訓練'
          ? 2
          : 1
        : undefined,
    label:
      name === 'オフィス'
        ? '企業向けサービス'
        : school
          ? name === '研究所'
            ? '専門研究'
            : '職業教育'
          : service
            ? '対人サービス'
            : undefined,
  }
}
type Profile = ReturnType<typeof jobProfile>
const profiles: Record<string, Profile> = Object.create(null)

function vacancies(b: Base, post: Post, output: number) {
  const { name, slot } = post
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
      (utilityJobs[slot] / (slot === 3 ? output : 1)) *
      siteScale(b, slot)
    )
  return scale * post.profile.work * 1.55
}
type Bid = {
  reputation: number
  small: number
  shareService?: boolean
  shiftWage?: number
  shareRequired: number
  credential: number
  reserved: number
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
function clearMarket(bids: Bid[], active: Bid[], available: number, few: number) {
  // A workshop looking for a handful of people finds them in a big city.
  let demand = 0, count = 0
  for (let i = 0; i < bids.length; i++) {
    const bid = bids[i]
    if (bid.left && bid.left <= few && bid.left <= available) {
      available -= bid.left
      bid.shop.workers! += bid.left
      bid.left = 0
    }
    if (bid.left) {
      demand += bid.left
      active[count++] = bid
    }
  }
  if (demand <= available) {
    for (let i = 0; i < count; i++) active[i].shop.workers! += active[i].left
    return false
  }
  // Reweight vacancies only. Retain the full array for the stable
  // remainder sort and for incumbents who can move to another employer.
  while (available > 0 && count) {
    let weight = 0
    for (let i = 0; i < count; i++) weight += active[i].weight * active[i].left
    if (!weight) break
    const price = available / weight
    let remaining = 0
    for (let i = 0; i < count; i++) {
      const bid = active[i]
      if (price * bid.weight < 1) active[remaining++] = bid
      else {
        available -= bid.left
        bid.shop.workers! += bid.left
        bid.left = 0
      }
    }
    if (remaining < count) {
      count = remaining
      continue
    }
    for (let i = 0; i < count; i++) {
      const bid = active[i]
      const raw = price * bid.weight * bid.left
      const hired = Math.floor(raw)
      bid.shop.workers! += hired
      available -= hired
      bid.share = raw - hired
    }
    bids.sort((a, b) => b.share - a.share)
    for (let i = 0; i < bids.length; i++) {
      const bid = bids[i]
      if (available <= 0) break
      if (bid.share > 0) {
        bid.shop.workers!++
        available--
      }
    }
    break
  }
  return true
}

// Divide scarce specialists among vacancies in proportion to the pay offered,
// as the general market does. Bids are cut to the posts they can staff.
function ration(bids: Bid[], count: number, pool: number, training = false) {
  let total = 0
  for (let i = 0; i < count; i++) {
    const bid = bids[i]
    total += bid.left * (training ? bid.training : bid.credential)
  }
  if (total <= pool) return
  // Small shops never enter this pass. All other bids were sorted by
  // decreasing weight, so capped offers form a contiguous prefix. Sum
  // the remaining weights in their original order after each cut.
  let first = 0
  while (first < count) {
    let weight = 0
    for (let i = first; i < count; i++) {
      const bid = bids[i]
      weight += bid.weight * bid.left * (training ? bid.training : bid.credential)
    }
    const price = weight ? Math.max(0, pool) / weight : 0
    const start = first
    while (first < count && price * bids[first].weight >= 1) {
      const bid = bids[first++]
      pool -= bid.left * (training ? bid.training : bid.credential)
    }
    if (first === start) {
      for (let i = first; i < count; i++) {
        const bid = bids[i]
        bid.left = Math.ceil(bid.left * price * bid.weight)
      }
      return
    }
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
    const mobile =
      bid.retained * (0.008 + 0.032 * redundant) * (1 - 0.03 * bid.reputation) + (x.mobilityFraction ?? 0)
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
  const sites = operatingSites(b)
  for (let i = 0; i < sites.length; i++) {
    const { name, shop: x, plot, gear, roles } = sites[i]
    if (academic(name) || x.state === '閉鎖') continue
    const gap = Math.max(
      0,
      (x.openings ?? 0) - Math.min(x.workers ?? 0, x.trainedLimit ?? Infinity),
    )
    if (!gap || serviceHiringDelay(plot, x) >= 3) continue
    need += gap * specialistShare(name, b)
    if (!isService(name)) {
      const level = x.manualShift ? 1 : (gear?.levels.automation ?? 1)
      technical +=
        gap *
        Math.max(operators(roles, level), (efficiencyGrade(level) - 1) / 20)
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
function prospects(b: Base, post: Post, x: Business) {
  const p = b.plant
  if (
    !p?.productionCost ||
    x.revenue ||
    !(x.profit < 0) ||
    !(x.reserves > 0) ||
    !x.openings ||
    (x.workers ?? 0) > 0.5 * x.openings
  )
    return
  let best: number | undefined
  for (const i of post.site?.items ?? factoryItems(post.name))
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
    (!!b.office?.posts && !books.商社?.jobs) ||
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
  for (let i = 0; i < sites.length; i++) {
    const { name, shop: x, plot } = sites[i]
    x.hired = x.reinvested = 0
    // As in recruit, keep the closure headcount for the facility record.
    if (x.state !== '閉鎖') x.dismissed = 0
    const prior = x.workers ?? 0
    x.departures = plot && plot.lots.length > 1
      ? serviceDispute(x, prior, plot)
      : dispute(x, prior)
    const n = prior - x.departures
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
    books = (b.businesses ??= namedLedger<Business>())
  resizeAcademy(b, force)
  retrain(b)
  const prev = b.labor
  // Only equipment already used by the local workforce raises the common
  // reservation wage. No spillover from an uninstalled national blueprint.
  let logTools = 0,
    trained = 0,
    occupied = 0
  const sites = operatingSites(b)
  for (let i = 0; i < sites.length; i++) {
    const { name, shop, gear } = sites[i]
    const n = shop.workers ?? 0
    if (!n) continue
    trained += n * (efficiencyGrade(gear?.levels.automation ?? 1) - 1)
    if (gear?.tools != null) {
      const tools = toolsAt(b, name, gear.tools)
      logTools +=
        n * Math.log(tools * throughput(b, name, tools, gear.procedures ?? 1))
    }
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
  settleOffers(
    b,
    offers,
    force,
    hours,
    reference,
    automation,
  )
}

// A workplace can change its equipment and payroll without changing the
// jobs it advertises. Keep only catalogue facts and the first matching
// facility slot. The population and demand checks still run every time.
type Post = {
  site: Workplace | undefined
  profile: Profile
  name: string
  factory: boolean
  school: boolean
  service: Service | undefined
  manual: boolean
  office: boolean
  skill: number
  slot: number | undefined
}
type Roster = {
  names: string[]
  factories: string[]
  facilities: string[]
  active: Set<string>
  posts: Post[]
  byName: Record<string, Post>
  offers: Offers
  source?: readonly Workplace[]
  inactive: Workplace[]
}
const rosters = new WeakMap<Base, Roster>()
const currentNames: string[] = []

function unchanged(b: Base, previous: Roster, names: string[]) {
  const factories = b.factories
  if (
    previous.names.length !== names.length ||
    previous.factories.length !== (factories?.length ?? 0) ||
    previous.facilities.length !== b.facilities.length
  )
    return false
  for (let i = 0; i < names.length; i++)
    if (names[i] !== previous.names[i]) return false
  if (factories)
    for (let i = 0; i < factories.length; i++)
      if (factories[i] !== previous.factories[i]) return false
  for (let i = 0; i < b.facilities.length; i++)
    if (previous.facilities[i] !== b.facilities[i]?.type) return false
  return true
}

function roster(b: Base) {
  const names = enterprises(b, currentNames)
  const previous = rosters.get(b)
  if (previous && unchanged(b, previous, names)) return previous
  const active = new Set(names)
  const factories = b.factories?.slice() ?? []
  const facilities = Array.from(b.facilities, (site) => site?.type)
  const factoryNames = new Set(factories)
  const byName: Record<string, Post> = Object.create(null)
  const posts = Array.from(active, (name): Post => {
    const slot = facilities.indexOf(name)
    const factory = factoryNames.has(name)
    const school = academic(name)
    const service = isService(name) ? name : undefined
    const post: Post = {
      site: undefined,
      profile: (profiles[name] ??= jobProfile(name)),
      name,
      factory,
      school,
      service,
      manual: !school && !service && basicItems(name).length > 0,
      office: desk.has(name),
      skill: school ? 1.65 : name === '造船所' ? 1.25 : factory ? 1.12 : 1,
      slot: slot < 0 ? undefined : slot,
    }
    byName[name] = post
    return post
  })
  const current: Roster = {
    names: names.slice(), factories, facilities, active, posts, byName, inactive: [],
    offers: {
      bids: [], credentialed: [], clerical: [], open: [], schools: [], remaining: [], retained: 0,
    },
  }
  rosters.set(b, current)
  return current
}

const methodNames = Array.from({ length: maxEfficiency + 1 }, (_, level) =>
  efficiencyLabel(level),
)
const remoteMethodNames = methodNames.map((label) => '無人・' + label)

// Matching sorts the bids twice. The next review overwrites every field
// in enterprise order before any worker can see the new offers.
type Offers = {
  bids: Bid[]
  credentialed: Bid[]
  clerical: Bid[]
  open: Bid[]
  schools: Bid[]
  remaining: Bid[]
  retained: number
}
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
  const methods = b.unmanned ? remoteMethodNames : methodNames
  let count = 0
  let kept = 0
  const protectedJobs = employmentProtected(b)
  const scale = prev?.force ? Math.min(1, force / prev.force) : 1
  prepareServices(b)
  const positions = roster(b)
  const { active, posts, inactive, offers } = positions
  const { bids, credentialed, clerical } = offers
  let credentialCount = 0, deskCount = 0
  const live = engine?.world
  const rows = live && marketRows(b, force, hours, scale, reference, premium)
  // Only a change to the job roster or to the ordered list of businesses
  // can change which establishments have ceased advertising vacancies.
  // Reuse the same live gear and plot links as retraining and reservation
  // pay. Job order follows the roster even when accounting order differs.
  const shops = operatingSites(b)
  if (positions.source !== shops) {
    positions.source = shops
    inactive.length = 0
    for (const post of posts) post.site = undefined
    for (const row of shops) {
      const post = positions.byName[row.name]
      if (post) post.site = row
      else inactive.push(row)
    }
  }
  for (const { shop: x } of inactive) {
    x.departures = x.workers ?? 0
    x.hired = x.disbursed = 0
    x.workers = x.jobs = x.openings = x.payroll = x.specialists = 0
  }
  for (let i = 0; i < posts.length; i++) {
    const post = posts[i]
    const { name, factory, service, school, skill, profile } = post
    const site = post.site
    if (!site) invalidateWorkplaces(books)
    const x: Business = site?.shop ?? (books[name] ??= layOutBusiness({
      state: '稼働',
      rate: 1,
      profit: 0,
      reserves: 0,
      losses: 0,
      newHire: true,
      reason: '初回決算待ち',
    }))
    const gear = site ? site.gear : b.equipment?.[name]
    let level = profile.level ?? gear?.levels.automation ?? automation
    if (post.manual) {
      x.manualShift = manual ? manual.has(x) : manualShift(b, name, x, level)
      if (x.manualShift) level = 1
    }
    x.hours = force ? hours : 0
    x.reinvested = 0
    const prior = prev ? (x.workers ?? 0) : 0
    const promise = factory && prev ? prospects(b, post, x) : undefined
    const installed = school
      ? 1
      : service
        ? (gear?.levels.automation ?? 1)
        : level
    const improvement =
      profile.premium[installed] ??
      (installed > 1 ? productivityPremium(name, installed) - 1 : 0)
    // Operators compete on what the installed machines can deliver.
    // Offices can bid for premium work only if households ordered it.
    // Farm wage offers absorb one third of the log change in area per worker.
    const output = toolsAt(b, name, gear?.tools ?? null)
    const tools = name === '農場' ? Math.cbrt(output) : output
    const scope =
      service && tools > 1
        ? Math.min(systemScope(tools), b.serviceMarket?.[service]?.quality ?? 1)
        : tools
    x.method =
      profile.label ??
      (x.manualShift
        ? '手動運転'
        : methods[level] ?? (b.unmanned ? '無人・' : '') + efficiencyLabel(level))
    const operator = operatorPremium(b, name, scope, gear?.levels.automation ?? 1)
    const procedure = service
      ? procedurePay(b, name, throughput(b, name, output, gear?.procedures ?? 1))
      : 1
    if (rows) {
      quoteRow(
        rows, b, name, x, level, prior, promise, skill, improvement,
        operator, procedure, tools,
        service || school || name === 'オフィス' || !force || x.state === '閉鎖'
          ? 0
          : vacancies(b, post, output),
        protectedJobs, companies,
      )
      continue
    }
    const shortage =
      prev && x.openings ? Math.max(0, 1 - prior / x.openings) : 0
    const margin = limits(
      promise ?? x.profit / Math.max(0.001, x.revenue ?? 0, x.cost ?? 0),
      -1,
      1,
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
    const industrial = profile.industrial
    const trend = promise ?? x.earningsTrend ?? x.profit
    const pressure =
      industrial && trend < 0
        ? -trend /
          (Math.max(0, x.turnoverTrend ?? x.revenue ?? 0) - trend + 0.001)
        : 0
    const headroom = 1 / (1 + 5 * pressure)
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
    if (profile.scarcity && prior && !b.openingContracts)
      target = scarcityPay(b, name, x, shortage, target)
    // Quoting a new schedule restores the full offer. Between reviews
    // renewShifts continues paying the actual shorter hours.
    if (x.serviceOffer !== undefined) {
      if (prior && x.state !== '閉鎖') x.wage = x.serviceOffer
      x.serviceOffer = undefined
    }
    const oldWage = x.wage ?? 0
    const speed = target > oldWage ? 0.28 + 0.25 * bidding : 0.21
    x.wage = force ? (x.wage ? x.wage + speed * (target - x.wage) : target) : 0
    if (school && x.state === '休止') x.state = '稼働'
    const visits = service ? serviceWork(b, service, reference, hours, site) : undefined
    if (visits && tools > 1) x.wage = Math.min(x.wage, visits.wageBudget)
    const tasks = name === 'オフィス' ? officeWork(b, reference, hours) : visits
    x.openings = planPositions(b, post, x, hours, force, level, output, tasks)
    const plot = site ? site.plot : b.plots?.[name]
    const contracted = !!service && plot?.item === -1
    if (!school && prior > 0 && x.openings > 0)
      limitPayrollGrowth(x, prior, oldWage, contracted)
    const shared = plot && plot.lots.length > 1
    const quits = shared ? serviceDispute(x, prior, plot) : dispute(x, prior)
    const arrears = shared ? serviceHiringDelay(plot, x) : (x.delinquent ?? 0)
    const protectedStaff = protectedJobs && x.state !== '閉鎖'
    const shareService =
      protectedStaff &&
      contracted &&
      plot.active === 1 &&
      x.reserves < prior * oldWage &&
      x.profit < 0 &&
      (x.losses >= 3 || arrears > 0)
    const shiftWage =
      protectedJobs && industrial && (x.losses >= 3 || arrears)
        ? Math.min(target, x.wage)
        : undefined
    const qualification =
      profile.qualification[level] ??
      (industrial ? Math.max(level - 1, 20 * operatorShare(name, level)) : 0)
    // Retirement and voluntary mobility accumulate even in a two-person firm.
    const exits = prior * 0.012 + (x.exitRemainder ?? 0)
    const natural = Math.min(prior - quits, Math.floor(exits))
    x.exitRemainder = exits - Math.floor(exits)
    let retained = protectedStaff
      ? Math.min(prior - natural - quits, Math.round(prior * scale))
      : Math.min(
          x.openings,
          Math.max(0, Math.floor(prior * 0.95 * scale) - quits),
        )
    if (x.state !== '閉鎖') x.dismissed = 0
    if (
      protectedStaff &&
      (x.losses >= 3 || arrears >= 3) &&
      retained > x.openings
    ) {
      x.dismissed = Math.ceil((retained - x.openings) / 4)
      retained -= x.dismissed
    }
    // Applicants discount missed pay. Technical staffing needs are unchanged.
    const vacant = Math.max(0, x.openings - retained)
    const willing = Math.floor((vacant * Math.max(0, 3 - arrears)) / 3)
    x.trainedLimit = undefined
    x.departures = prior - retained
    x.workers = retained
    kept += x.workers

    const shareRequired = profile.specialist ?? specialistShare(name, b)
    const bid = (bids[count++] ??= {
      small: 0,
      shareService: false,
      shiftWage: undefined,
      retained: 0,
      school: false,
      shareRequired: 0,
      qualification: 0,
      credential: 0,
      reserved: 0,
      training: 0,
      shop: x,
      left: 0,
      weight: 0,
      reputation: 0,
      share: 0,
    })
    if (post.office) clerical[deskCount++] = bid
    bid.small = Number(x.openings <= force * 1e-5)
    bid.shareService = shareService
    bid.shiftWage = shiftWage
    bid.retained = retained
    bid.school = school
    bid.shareRequired = shareRequired
    bid.qualification = qualification
    bid.credential = Math.max(
      shareRequired,
      ((level - 1) / 160) * Number(industrial),
    )
    bid.training = qualification / 20
    bid.shop = x
    bid.left = willing
    bid.reputation = shared ? workplaceSignal(companies, plot) : 0
    bid.weight = x.wage * x.wage * (1 + 0.02 * bid.reputation)
    bid.share = 0
    if (qualification || shareRequired) credentialed[credentialCount++] = bid
  }
  if (live && rows)
    return settleMarket(live, b, rows, active, reference, automation)
  bids.length = count
  credentialed.length = credentialCount
  clerical.length = deskCount
  offers.retained = kept
  return offers
}

// Compute vacancies at the newly quoted wage before applying retention.
function planPositions(
  b: Base,
  post: Post,
  x: Business,
  hours: number,
  force: number,
  level: number,
  output: number,
  tasks?: { demand: number; output: number },
) {
  const { name, school } = post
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
    const posts =
      ((vacancies(b, post, output) * 40) / hours) * Math.sqrt(plantLines(b, x))
    const installedLevel = name === '商社' ? 1 : level
    const standard =
      post.profile.automated[level] ?? automationRate(name, installedLevel)
    if (x.robots && x.manualShift) x.robots.share = 0
    else if (x.robots)
      x.robots.share = robotShare(
        b,
        name,
        x,
        posts * (1 - standard),
      )
    const automated = x.robots
      ? automationRate(name, installedLevel, x.robots.share)
      : standard
    x.jobs = Math.max(1, Math.round(posts * (1 - automated)))
  }
  if (x.state === '休止') return 0
  if (school) return x.jobs
  return x.rate ? Math.ceil(x.jobs * x.rate) : 0
}

function settleOffers(
  b: Base,
  offers: Offers,
  force: number,
  hours: number,
  reference: number,
  automation: number,
) {
  const { bids, credentialed, clerical, open, schools, remaining } = offers
  let kept = offers.retained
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
  credentialed.sort((a, b) => b.small - a.small || b.weight - a.weight)
  // Non-academic specialties and automation share one engineering pool.
  // If incumbents need more credentials than are available, share the
  // shortage across workplaces before allocating new vacancies by wage.
  let required = 0
  for (let i = 0; i < credentialed.length; i++) {
    const bid = credentialed[i]
    bid.reserved = Math.ceil(bid.retained * bid.credential)
    if (!bid.school) required += bid.reserved
  }
  let schoolCount = 0, engineeringCount = 0, trainingCount = 0
  for (let i = 0; i < credentialed.length; i++) {
    const bid = credentialed[i]
    const ratio = bid.credential
    const reserved = bid.reserved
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
    if (trained === bid.retained && !bid.small && bid.left) {
      if (ratio) {
        if (bid.school) schools[schoolCount++] = bid
        else open[engineeringCount++] = bid
      }
      if (bid.training) remaining[trainingCount++] = bid
    }
    skilled -= Math.floor((trained * bid.qualification) / 20)
  }
  // Far more posts are advertised than can be filled in a month. Employers
  // compete for the free specialists by pay; none can reserve them all.
  ration(schools, schoolCount, scientists)
  ration(open, engineeringCount, engineers)
  ration(remaining, trainingCount, skilled, true)
  for (let i = 0; i < credentialed.length; i++) {
    const bid = credentialed[i]
    const ratio = bid.credential
    if (!bid.left) continue
    if (bid.shop.trainedLimit != null) {
      bid.left = 0
      continue
    }
    const pool = bid.school ? scientists : engineers
    const current = bid.reserved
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
  for (const bid of clerical)
    secondary -= Math.floor(bid.retained * (1 - bid.shareRequired))
  for (const bid of clerical)
    if (bid.left) {
      const ratio = 1 - bid.shareRequired
      bid.left = Math.min(bid.left, Math.floor(Math.max(0, secondary) / ratio))
      secondary -= Math.floor(bid.left * ratio)
    }
  // A separation during this review takes one matching round. Direct
  // employer-to-employer moves already have a destination.
  const searching = Math.max(0, Math.min(force, prev?.employed ?? 0) - kept)
  const unfilled = clearMarket(bids, remaining, force - kept - searching, few)
  const switches = kept && unfilled ? matchOffers(bids) : 0
  let payroll = 0,
    employed = 0,
    openings = 0
  let missing = 0
  for (let i = 0; i < bids.length; i++) {
    const { shop: x, retained, shareRequired, shiftWage, shareService } = bids[i]
    x.hired = x.workers! - retained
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
  const sites = workplaces(b.businesses)
  const downsizing = l.employed > force
  for (let i = 0; i < sites.length; i++) {
    const x = sites[i].shop
    const closed = x.state === '閉鎖'
    const paused = x.state === '休止'
    if (closed || (!protect && paused) || !force) {
      x.specialists = 0
      x.workers = x.openings = 0
      if (closed) x.jobs = 0
      continue
    }
    if (paused) x.openings = 0
    if (downsizing && x.workers) {
      if (!Number.isFinite(x.wage)) ranked = false
      else if (!cheapest || x.wage! < cheapest.wage!) cheapest = x
    }
    employed += x.workers ?? 0
  }
  if (employed > force) {
    let excess = employed - force
    if (ranked && cheapest && cheapest.workers! >= excess) {
      cutJobs(cheapest, excess)
      employed -= excess
    } else {
      const jobs: Business[] = []
      for (let i = 0; i < sites.length; i++) {
        const x = sites[i].shop
        if (x.workers) jobs.push(x)
      }
      jobs.sort((a, b) => a.wage! - b.wage!)
      for (const x of jobs) {
        const cut = Math.min(excess, x.workers!)
        cutJobs(x, cut)
        employed -= cut
        excess -= cut
        if (!excess) break
      }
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

function cutJobs(x: Business, cut: number) {
  const prior = x.workers!
  x.specialists = Math.ceil(((x.specialists ?? 0) * (prior - cut)) / prior)
  x.workers = prior - cut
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
