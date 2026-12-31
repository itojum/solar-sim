import * as jobFields from './workplaceColumns'
import { efficiencyGrade } from '../data/efficiency'
import { automationRate, staffingRatio } from './automation'
import { basicItems } from './basicCatalog'
import { workplaceSignal } from './companyTrust'
import { specialistShare } from './employment'
import { retrofitRate } from './methods'
import { desk, operatorShare } from './occupations'
import { plantLines } from './pitLines'
import { postsPerRobot, robotLimit } from './robots'
import { isService, serviceWork, supplies } from './services'
import type { liveWorld } from '../wasm/live'
import { academic, facultyShare } from './labs'
import type { Workshop } from './plots'
import { serviceHiringDelay } from './servicePlots'
import { sharedMarket, type SharedShop } from './servicePayWasm'
import { incomeRate } from './tax'
import type { Base, Business, World } from './types'
import { operatingSites, workplaces } from './workplaces'

type Live = ReturnType<typeof liveWorld>

// Shared sites keep separate operator ledgers. Only those require assignment
// and dispute settlement before the regional market can be cleared.
const shared = new WeakMap<
  number[],
  { shops: SharedShop[]; companies?: World['companies'] }
>()
function disputeRow(
  rows: number[],
  x: Business,
  prior: number,
  plot?: Workshop,
  companies?: World['companies'],
) {
  if (plot && plot.item >= -1 && plot.lots.length >= 2) {
    let market = shared.get(rows)
    if (!market) shared.set(rows, (market = { shops: [], companies }))
    market.shops.push({ p: plot, x, offset: rows.length, prior })
    rows.push(prior, 0, 0, 0, 0, 1)
    return true
  } else {
    rows.push(
      prior,
      x.arrears ?? 0,
      jobFields.payroll(x) ?? 0,
      x.delinquent ?? 0,
      jobFields.quitRemainder(x) ?? 0,
      0,
    )
  }
}

function grant(b: Base, name: string) {
  if (!academic(name) || !b.academy) return -1
  const share = facultyShare(b.academy)
  return b.academy.allowance * (name === '研究所' ? 1 - share : share) * 0.87
}

function applyShift(
  x: Business,
  out: Float64Array,
  i: number,
  review: boolean,
) {
  jobFields.setPay(x, 'quits', out[i])
  jobFields.setPay(x, 'strike', out[i + 1])
  if (out[i + 2] >= 0) jobFields.setPay(x, 'quitRemainder', out[i + 2])
  if (review || jobFields.quits(x)) {
    jobFields.setWorkers(x, out[i + 3])
    jobFields.setPay(x, 'specialists', out[i + 4])
  }
  if (review || (jobFields.wage(x) ?? 0) !== out[i + 5]) {
    jobFields.setPay(x, 'wage', out[i + 5])
    jobFields.setPay(x, 'hours', out[i + 6])
  }
  jobFields.setPay(x, 'payroll', jobFields.setPay(x, 'disbursed', out[i + 7]))
}

export function renewMarket(live: Live, b: Base) {
  const sites = operatingSites(b)
  const l = b.labor!
  const batch = Math.floor((4096 - 5) / 10)
  let first = 0
  let payroll = 0
  do {
    const end = Math.min(first + batch, sites.length)
    const rows = [
      l.force,
      l.employed,
      l.unemployed,
      b.incomeRate ?? incomeRate,
      payroll,
    ]
    for (let i = first; i < end; i++) {
      const { name, shop: x, plot } = sites[i]
      disputeRow(rows, x, jobFields.workers(x) ?? 0, plot)
      rows.push(jobFields.specialists(x) ?? 0, jobFields.wage(x) ?? 0, jobFields.hours(x) ?? 0, grant(b, name))
    }
    const extras = shared.get(rows)
    const result = 6 + 8 * (end - first)
    const out = extras
      ? sharedMarket(live, extras.shops, rows, result)
      : live.run(44, rows, result)
    for (let i = first; i < end; i++) {
      const x = sites[i].shop
      jobFields.setPay(x, 'hired', x.reinvested = 0)
      if (jobFields.state(x) !== '閉鎖') jobFields.setPay(x, 'dismissed', 0)
      applyShift(x, out, 6 + 8 * (i - first), false)
      jobFields.setPay(x, 'departures', jobFields.quits(x))
    }
    l.employed = out[0]
    payroll = out[4]
    first = end
    if (first === sites.length) {
      l.unemployed = out[1]
      l.searching = out[2]
      l.unemployment = out[3]
      l.switches = 0
      l.contractedWorkers = l.paidWorkers = l.employed
      l.payroll = payroll
      l.incomeTax = out[5]
    }
  } while (first < sites.length)
}

export function marketRows(
  b: Base,
  force: number,
  hours: number,
  scale: number,
  reference: number,
  premium: number,
) {
  const a = b.academy
  return [
    force,
    a?.engineers ?? 0,
    a?.skilled ?? 0,
    a?.scientists ?? 0,
    b.occupations?.secondary ?? 0.65,
    b.labor?.employed ?? 0,
    b.incomeRate ?? incomeRate,
    hours,
    scale,
    b.labor?.force ?? 0,
    reference,
    premium,
    b.labor?.unemployment ?? 0,
    b.labor?.payroll ?? 0,
    supplies,
    a?.seats ?? 0,
    a ? facultyShare(a) : 0,
    postsPerRobot,
  ]
}

export function settleMarket(
  live: Live,
  b: Base,
  rows: number[],
  active: Set<string>,
  reference: number,
  automation: number,
) {
  // Keep the entire market in one call, even when its offers exceed the
  // standard input view. The variable ledger includes Zig's sorting space.
  const resultWords = 8 + 18 * active.size
  const extras = shared.get(rows)
  const out = extras
    ? sharedMarket(
        live,
        extras.shops,
        rows,
        resultWords,
        extras.companies,
        true,
      )
    : rows.length <= 4096
      ? live.run(43, rows, resultWords)
      : live
          .ledger(
            86,
            rows.length + resultWords + 10 + 36 * active.size,
            (data) => data.set(rows),
          )
          .subarray(rows.length, rows.length + resultWords)
  let j = 8 + 15 * active.size
  let i = 8
  for (const name of active) {
    const x = b.businesses![name]
    jobFields.setPay(x, 'jobs', out[j++])
    jobFields.setOpenings(x, out[j++])
    if (x.robots) x.robots.share = out[j]
    j++
    applyShift(x, out, i, true)
    if (jobFields.state(x) !== '閉鎖') jobFields.setPay(x, 'dismissed', out[i + 8])
    jobFields.setPay(x, 'exitRemainder', out[i + 9])
    jobFields.setTrainedLimit(x, out[i + 10] < 0 ? undefined : out[i + 10])
    jobFields.setPay(x, 'departures', out[i + 11])
    jobFields.setPay(x, 'hired', out[i + 12])
    if (out[i + 13] >= 0) jobFields.setPay(x, 'mobilityFraction', out[i + 13])
    if (out[i + 14] >= 0) jobFields.setPay(x, 'serviceOffer', out[i + 14])
    i += 15
  }
  b.labor = {
    switches: out[0],
    searching: out[1],
    vacancyRate: out[2],
    contractedWorkers: out[3],
    paidWorkers: out[3],
    force: rows[0],
    employed: out[3],
    reference,
    automation,
    payroll: out[4],
    incomeTax: out[5],
    unemployed: out[6],
    unemployment: out[7],
  }
}

export function quoteRow(
  rows: number[],
  b: Base,
  name: string,
  x: Business,
  level: number,
  prior: number,
  promise: number | undefined,
  skill: number,
  improvement: number,
  operator: number,
  procedure: number,
  tools: number,
  vacancies: number,
  protectedJobs: boolean,
  companies?: World['companies'],
) {
  const service = isService(name)
  const school = academic(name)
  const industrial = !school && !service
  const office = name === 'オフィス'
  const plot = b.plots?.[name]
  const contracted = service && plot?.item === -1
  const gear = b.equipment?.[name]
  const automation = jobFields.automation(gear?.levels) ?? 1
  const market =
    name === '医療' || name === '介護' || name === '保育'
      ? b.serviceMarket?.[name]
      : undefined
  const visits = service ? serviceWork(b, name, rows[10], rows[7]) : undefined
  const book = b.businessOffice
  const demand =
    visits?.demand ?? (office && book ? book.demand + book.remoteSales : 0)
  if (jobFields.state(x) === '休止' && (school || demand > 0)) {
    jobFields.setState(x, '稼働')
    if (!school) x.rate = 1
  }
  const wage = jobFields.wage(x) ?? 0
  const oldWage = prior && jobFields.state(x) !== '閉鎖' ? (jobFields.serviceOffer(x) ?? wage) : wage
  if (jobFields.serviceOffer(x) !== undefined) jobFields.setPay(x, 'serviceOffer', undefined)
  const i =
    industrial && prior && !b.openingContracts
      ? (basicItems(name)[0] ??
        (name === '建材工場' ? 33 : name === '酸素プラント' ? 5 : -1))
      : -1
  const sales = x.turnoverTrend ?? x.revenue
  const dynamic =
    !b.openingContracts && (name === '商業・生活支援' || name === '情報通信')
  const joint = disputeRow(rows, x, prior, plot, companies)
  const arrears = joint ? 0 : serviceHiringDelay(plot, x)
  const protectedStaff = protectedJobs && jobFields.state(x) !== '閉鎖'
  rows.push(
    b.labor ? (jobFields.openings(x) ?? 0) : 0,
    oldWage,
    vacancies,
    specialistShare(name, dynamic ? undefined : b),
    industrial ? Math.max(level - 1, 20 * operatorShare(name, level)) : 0,
    ((level - 1) / 160) * Number(industrial),
    joint ? 0 : workplaceSignal(companies, plot),
    jobFields.mobilityFraction(x) ?? -1,
    Number(desk.has(name)),
    grant(b, name),
    Number(protectedStaff),
    x.losses,
    arrears,
    jobFields.exitRemainder(x) ?? 0,
    protectedJobs && industrial
      ? joint
        ? -2
        : x.losses >= 3 || arrears
          ? 0
          : -1
      : -1,
    Number(
      protectedStaff &&
        contracted &&
        plot.active === 1 &&
        x.reserves < prior * oldWage &&
        x.profit < 0
        ? joint
          ? -2
          : +(x.losses >= 3 || arrears > 0)
        : 0,
    ),
    jobFields.hours(x)!,
    dynamic ? automation : -1,
    service ? 1 : office ? 2 : school ? (name === '研究所' ? 3 : 4) : 0,
    jobFields.state(x) === '閉鎖' ? 2 : jobFields.state(x) === '休止' ? 1 : 0,
    x.rate,
    level,
    skill,
    procedure,
    operator,
    promise ?? -1,
    x.profit,
    x.cost ?? 0,
    x.revenue ?? 0,
    x.earningsTrend ?? x.profit,
    sales ?? 0,
    market?.orders ?? 0,
    market?.served ?? 0,
    improvement,
    i >= 0 ? (b.plant?.target[i] ?? 0) : 0,
    i >= 0 ? (b.plant?.stock[i] ?? 0) : 0,
    x.arrears ?? 0,
    wage,
    visits && tools > 1 ? visits.wageBudget : -1,
    demand,
    visits?.output ?? 0,
    x.robots?.share ?? 0,
    x.robots?.units ?? -1,
    x.robots && !(industrial && !office && x.manualShift)
      ? robotLimit(name, automation)
      : 0,
    staffingRatio(name, name === '商社' ? 1 : office ? automation : level),
    plantLines(b, x),
    office ? retrofitRate(b, name) : 1,
    x.expansion ?? 0,
    x.reserves,
    x.customerFunds ?? 0,
    x.merchantDue ?? 0,
    x.advanced ?? 0,
    Number(contracted),
    x.clientCost ?? 0,
    x.subsidy ?? 0,
    Number(!school && !x.newHire && sales !== undefined),
  )
}

export function reconcileMarket(
  live: Live,
  b: Base,
  force: number,
  protect: boolean,
) {
  const { sites, rows } = workforceRow(b, force, protect)
  const resultWords = 5 + 3 * sites.length
  const out =
    rows.length <= 4096
      ? live.run(67, rows, resultWords)
      : live
          .ledger(85, rows.length + resultWords + sites.length, (data) =>
            data.set(rows),
          )
          .subarray(rows.length, rows.length + resultWords)
  postWorkforce(b, force, sites, out)
}
export function postWorkforce(
  b: Base,
  force: number,
  sites: ReturnType<typeof workplaces>,
  out: Float64Array,
) {
  const l = b.labor!
  let i = 5
  for (const { shop: x } of sites) {
    if (out[i] >= 0) jobFields.setWorkers(x, out[i])
    if (out[i + 1] >= 0) jobFields.setPay(x, 'specialists', out[i + 1])
    if (out[i + 2]) jobFields.setOpenings(x, 0)
    if (out[i + 2] === 2) jobFields.setPay(x, 'jobs', 0)
    i += 3
  }
  l.force = force
  if (l.growers) l.growers = out[0]
  l.employed = out[1]
  l.unemployed = out[2]
  l.searching = out[3]
  l.unemployment = out[4]
}

export function reservation(
  live: Live,
  b: Base,
  automation: number,
  trained: number,
  occupied: number,
  alternatives: number,
  essentials: number,
  benchmark: number,
) {
  const l = b.labor,
    a = b.academy,
    p = b.plant
  const rows = [
    trained,
    occupied,
    alternatives,
    essentials,
    benchmark,
    b.households?.spillover ?? 0,
    l?.force ?? 0,
    l?.unemployment ?? 0,
    l?.vacancyRate ?? 0,
    Number(!!b.institutions?.safety),
    Number(!!b.institutions?.autonomy),
    efficiencyGrade(automation),
    a?.skilled ?? 0,
    a?.engineers ?? 0,
    l?.unemployed ?? 0,
  ]
  const eligible: Business[] = []
  if (l && a && p && !b.unmanned) {
    for (const { name, shop: x, gear } of operatingSites(b)) {
      const level = jobFields.automation(gear?.levels) ?? automation
      const i = basicItems(name)[0]
      if (i == null || level <= 1 || !jobFields.openings(x) || jobFields.state(x) !== '稼働') continue
      eligible.push(x)
      rows.push(
        jobFields.openings(x)!,
        1 - automationRate(name, level, x.manualShift ? 0 : x.robots?.share),
        Number(!!x.manualShift),
        jobFields.workers(x) ?? 0,
        operatorShare(name, 1),
        operatorShare(name, level),
        level,
        jobFields.trainedLimit(x) ?? Infinity,
        Number(p.stock[i] < p.target[i]),
      )
    }
  }
  const out = live.run(68, rows, 3 + eligible.length)
  const manual = new Set<Business>()
  for (let i = 0; i < eligible.length; i++)
    if (out[i + 3]) manual.add(eligible[i])
  return { reference: out[0], hours: out[1], premium: out[2], manual }
}

export function retrainMarket(live: Live, b: Base, places: number) {
  const a = b.academy!
  const rows = [
    b.labor!.unemployed,
    places,
    a.retraining ?? 0,
    a.skilled,
    a.force,
    a.engineers,
    a.scientists,
    0,
    0,
  ]
  for (const { name, shop: x, plot, gear } of operatingSites(b)) {
    if (
      academic(name) ||
      jobFields.state(x) === '閉鎖' ||
      serviceHiringDelay(plot, x) >= 3
    )
      continue
    if (rows.length + 6 > 4096) {
      const out = live.run(69, rows, 6)
      rows[7] = out[0]
      rows[8] = out[1]
      rows.length = 9
    }
    const level = x.manualShift ? 1 : (jobFields.automation(gear?.levels) ?? 1)
    const service = isService(name)
    rows.push(
      jobFields.openings(x) ?? 0,
      jobFields.workers(x) ?? 0,
      jobFields.trainedLimit(x) ?? Infinity,
      specialistShare(name, b),
      service ? 0 : operatorShare(name, level),
      service ? 1 : efficiencyGrade(level),
    )
  }
  const out = live.run(69, rows, 6)
  if (!out[0] && !out[1]) return
  a.retraining = out[2]
  a.skilled = out[3]
  a.engineers = out[4]
  if (b.occupations) b.occupations.graduates = out[5]
}

export function workforceRow(b: Base, force: number, protect: boolean) {
  const sites = workplaces(b.businesses)
  const l = b.labor!
  const rows = [force, Number(protect), l.growers ?? 0, l.searching ?? 0]
  for (const { shop: x } of sites)
    rows.push(
      jobFields.state(x) === '閉鎖' ? 2 : jobFields.state(x) === '休止' ? 1 : 0,
      jobFields.workers(x) ?? -1,
      jobFields.specialists(x) ?? -1,
      jobFields.wage(x) ?? NaN,
    )
  return { sites, rows }
}
