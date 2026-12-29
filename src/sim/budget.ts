import { engine } from '../wasm/engine'
import { settlePeace } from './postwar'
import { housingOutput } from './housing'
import { publicAssignments } from './occupations'
import { renewPrices } from './priceTerms'
import { worksWeight } from './regionalPolicy'
import { claimBooks, settlePensions } from './pension'
import { reviewCourse, reviewGovernment } from './doctrine'
import { award, releaseWarrants, procurementShare } from './procurement'
import { renewInsurance } from './insurance'
import { totalStudies } from '../data/technology'
import {
  emptyTransfers,
  planTransfers,
  fiscalTransfers,
  mergeTransfers,
  type SubjectFlows,
} from './subjectFinance'
import { taxByOwner, consumptionRate, incomeRate } from './tax'
import { YEAR, START_DAY, clamp } from './core'
import {
  clearAuction,
  openAuction,
  mergeTreasuries,
  type Treasury,
} from './bonds'
import type { Base, World } from './types'

export type Budget = Partial<SubjectFlows> & {
  reparationsPaid?: number
  reparationsReceived?: number
  revenue: number
  // Ships built for other states
  yardSales?: number
  income: number
  taxablePayroll?: number
  corporate: number
  consumption: number
  customs: number
  spending: number
  defense: number
  research: number
  researchLimit?: number
  infrastructure: number
  // Share of recent orders that suppliers were able to deliver.
  uptake?: { arms: number; works: number }
  settlement?: number
  relief?: number
  social: number
  premiums?: number
  payouts?: number
  subsidy?: number
  interest: number
  balance: number
  debt: number
  reserves: number
  writeOff: number
  stress: number
  trend: number
  nextIncomeRate?: number
  finance?: Treasury
}

const dt = 30 / YEAR
// Ministries cannot expand programmes faster than they can hire and order,
// whatever the balance.
const absorption = 0.1
// Cash the current course releases this year: what is left after every bond
// and the months of spending this government insists on keeping in hand.
export function fiscalRoom(
  last: Budget | undefined,
  course: { months: number; draw: number },
  war: boolean,
) {
  if (!last) return 0
  const months = course.months + (war ? 6 : 0)
  const idle = last.reserves - last.debt - (last.spending * months) / 12
  return Math.min(Math.max(0, idle) * course.draw, absorption * last.trend)
}
// A ministry asks for what its suppliers can deliver, with room to grow.
// Orders nobody can fill would only return to the treasury unspent.
const request = (share: number) => 0.3 + 0.7 * Math.min(1, 1.25 * share)
function follow(prior: number | undefined, done = 0, cap = 0) {
  const now = cap > 0 ? Math.min(1, done / cap) : (prior ?? 1)
  return prior === undefined ? now : 0.9 * prior + 0.1 * now
}
const weight = (b: Base) =>
  b.unmanned ? 0 : b.population + 0.8 * (b.labor?.unemployed ?? 0)
// Annual cost of replacing half the local reference wage above 6% joblessness.
// Evaluate each settlement before aggregation: a large city can hide a slump.
function incomeSupport(b: Base) {
  const l = b.labor
  if (b.unmanned || !l || !b.population) return 0
  return (Math.max(0, l.unemployed - 0.06 * l.force) * l.reference * 0.5) / dt
}
// The income tax a government would set without a cut paid from savings.
function regularRate(
  leverage: number,
  service: number,
  unemployment: number,
  stress: number,
) {
  return stress || leverage > 1.1 || service > 0.25
    ? 0.27
    : leverage > 0.86 || service > 0.19
      ? 0.225
      : unemployment > 0.12 && leverage < 0.65
        ? 0.18
        : leverage < 0.35 && service < 0.06
          ? 0.19
          : incomeRate
}
function nextRate(current: number, need: number, giveback: number) {
  const target = Math.max(0, need - giveback)
  return current + clamp(target - current, 0.01, -0.01)
}

// Flow figures are annualized at the same rate as GDP. Cash, auctions and
// outstanding principal post only the elapsed 30 days, once per closing.
export function closeBudget(w: World, updatePrices = true) {
  const paid = releaseWarrants(w)
  const taxes = taxByOwner(w)
  const claims = claimBooks(w)
  const sites: Record<string, Base[]> = {}
  for (const id in w.bases) {
    const b = w.bases[id]
    b.transfer = b.publicPay = b.pension = 0
    b.externalInvestment = 0
    if (b.status !== 'abandoned') (sites[b.ownerId] ??= []).push(b)
  }
  function domestic(f: World['factions'][string]) {
    const homes = sites[f.id] ?? []
    const a = f.accounts!
    let rent = 0
    let premiums = 0,
      payouts = 0,
      pressure = 0,
      population = 0,
      income = 0,
      taxablePayroll = 0,
      research = 0,
      allocation = 0,
      subsidy = 0,
      recipients = 0,
      support = 0,
      force = 0,
      jobless = 0
    for (const b of homes) {
      rent += housingOutput(b) / dt
      research += (b.academy?.spent ?? 0) / dt
      allocation += (b.academy?.allowance ?? 0) / dt
      subsidy += (b.subsidy ?? 0) / dt
      recipients += weight(b)
      support += incomeSupport(b)
      if (b.unmanned || !b.labor) continue
      premiums += (b.insurance?.premiums ?? 0) / dt
      payouts += (b.insurance?.payouts ?? 0) / dt
      population += b.population
      pressure +=
        b.population * ((b.demography?.elder ?? 0.12) * 1.8 + b.unrest / 150)
      income += b.labor.incomeTax / dt
      taxablePayroll += b.labor.payroll / dt
      force += b.labor.force
      jobless += b.labor.unemployed
    }
    const unemployment = force ? jobless / force : 0
    if (updatePrices) renewPrices(f, unemployment)
    const corporate = taxes[f.id] ?? 0
    const consumption = consumptionRate * Math.max(0, (a.household ?? 0) - rent)
    const customs = a.customs
    const revenue = premiums + income + corporate + consumption + customs
    const last = f.budget
    const g = Math.max(0, a.gdp)
    const trend = last ? last.trend * 0.91 + g * 0.09 : g
    const war = w.wars.some((x) => x.attacker === f.id || x.defender === f.id)
    const current = last?.nextIncomeRate ?? incomeRate
    // Assemble one order book before deciding what the treasury can spare.
    // Receipts are updated after the two sides have matched their transfers.
    const auction = openAuction(
      w,
      f,
      homes,
      trend,
      revenue,
      unemployment,
      war,
      current,
    )
    return {
      auction,
      trend,
      war,
      current,
      homes,
      premiums,
      payouts,
      pressure,
      population,
      income,
      taxablePayroll,
      research,
      allocation,
      subsidy,
      recipients,
      support,
      unemployment,
      corporate,
      consumption,
      customs,
      revenue,
      flows: emptyTransfers(),
    }
  }
  const books: Record<string, ReturnType<typeof domestic>> = {}
  for (const id in w.factions) {
    const f = w.factions[id]
    if (!f.mergedInto && f.accounts) books[id] = domestic(f)
  }
  planTransfers(w, books)
  for (const id in books) {
    const f = w.factions[id],
      last = f.budget,
      g = Math.max(0, f.accounts!.gdp)
    const {
      auction,
      trend,
      war,
      current,
      homes,
      premiums,
      payouts,
      pressure,
      population,
      income,
      taxablePayroll,
      research,
      allocation,
      subsidy,
      recipients,
      support,
      unemployment,
      corporate,
      consumption,
      customs,
      flows,
    } = books[id]
    const book = claims.get(f)
    const pensionDue = book?.total ?? 0
    const revenue = books[id].revenue + flows.tributeIncome + flows.grantIncome
    const outbound = flows.tribute + flows.grants + flows.foreignInvestment
    const receipts = last?.finance
      ? last.finance.receipts * 0.91 + revenue * 0.09
      : revenue
    const leverage = (last?.debt ?? 0) / Math.max(1, trend)
    const finance = auction.book
    finance.receipts = receipts
    // Anchor recurring expenses to recurring receipts, not a universal
    // deficit or a mandated debt ratio. A recession, war or high borrowing
    // costs change both the spending mix and the next period's tax policy.
    const service = auction.interest / Math.max(1, receipts)
    const fragile = !!last?.stress || finance.scar > 0.012
    reviewGovernment(w, f, homes)
    const course = reviewCourse(w, f)
    const room = fragile ? 0 : fiscalRoom(last, course, war)
    const filled = paid[id]
    const uptake = {
      arms: follow(last?.uptake?.arms, filled?.arms, filled?.armsCap),
      works: follow(last?.uptake?.works, filled?.works, filled?.worksCap),
    }
    const frontier = f.knowledge
      ? Object.values(f.knowledge.count).reduce((s, n) => s + n - 1, 0) /
        totalStudies
      : 0
    const live = engine?.world
    const plan = () => {
      if (live)
        return live.run(
          35,
          [
            g,
            trend,
            receipts,
            revenue,
            leverage,
            service,
            +fragile,
            last?.stress ?? 0,
            room,
            current,
            incomeRate,
            +((w.day - START_DAY) % 90 === 0 && !!last),
            taxablePayroll,
            unemployment,
            support,
            course.cut,
            course.deficit,
            course.defense,
            course.research,
            course.social,
            course.works,
            f.values.military,
            f.values.welfare,
            f.values.expansion,
            f.values.caution,
            f.values.science,
            +war,
            frontier,
            recipients,
            pensionDue / dt,
            uptake.arms,
            uptake.works,
            subsidy,
            outbound,
            payouts,
            allocation,
            research,
          ],
          8,
        )
      const taxCut = room * course.cut
      const borrowing = fragile ? 0 : course.deficit * trend
      const need = regularRate(
        leverage,
        service,
        unemployment,
        last?.stress ?? 0,
      )
      // Revenue already given up to a cut. The treasury covers it, so that
      // programmes are not cut along with the taxes.
      const forgone = Math.min(
        taxCut,
        Math.max(0, need - current) * taxablePayroll,
      )
      const nextIncomeRate =
        (w.day - START_DAY) % 90 === 0 && last
          ? nextRate(current, need, taxCut / Math.max(1, taxablePayroll))
          : current
      const slowdown = clamp(1 - g / Math.max(1, trend), 0.2)
      const canRespond = !fragile && leverage < 1.05
      const relief = canRespond
        ? Math.min(0.012 * trend, 0.065 * slowdown * trend + support)
        : 0
      // Reassign existing programme funds above the cap, never spend them twice.
      const targeted = canRespond
        ? Math.min(support, relief + room - taxCut)
        : 0
      const stance =
        0.005 +
        0.00017 * f.values.military +
        0.00013 * f.values.welfare +
        0.00009 * f.values.expansion -
        0.00008 * f.values.caution
      const cut =
        0.036 * leverage +
        0.065 * Math.max(0, leverage - 0.85) +
        0.045 * Math.max(0, service - 0.15) +
        (fragile ? 0.025 : 0)
      const regular =
        receipts * 0.65 + revenue * 0.35 + room - taxCut + forgone + borrowing
      const envelope = Math.max(
        0.035 * g,
        regular + g * (stance - cut + (war ? 0.045 : 0)) + relief,
      )
      // Research institutions pay their employees and purchase supplies before
      // the auction. Only the amount used becomes a binding liability. The
      // unspent appropriation remains available to the treasury.
      const defenseWeight =
        (course.defense * (0.12 + 0.0018 * f.values.military) +
          (war ? 0.45 : 0)) *
        request(uptake.arms)
      const researchWeight =
        course.research * (0.13 + 0.001 * f.values.science + 0.12 * frontier)
      const socialWeight =
        recipients > 0
          ? course.social * (0.36 + 0.0016 * f.values.welfare) +
            unemployment * 0.65 +
            Math.min(1, pensionDue / dt / Math.max(1, receipts))
          : 0
      const capitalWeight =
        course.works *
        (0.14 + 0.001 * f.values.expansion) *
        request(uptake.works)
      const available = Math.max(0, envelope - subsidy - outbound - payouts)
      const researchLimit = Math.min(
        (available * researchWeight) /
          (defenseWeight + researchWeight + capitalWeight + socialWeight),
        research * 1.15 + g * (0.002 + frontier * 0.002),
      )
      const planned = Math.max(0, available - Math.max(allocation, research))

      return [
        nextIncomeRate,
        relief,
        targeted,
        defenseWeight,
        socialWeight,
        capitalWeight,
        researchLimit,
        planned,
      ]
    }
    const [
      nextIncomeRate,
      relief,
      targeted,
      defenseWeight,
      socialWeight,
      capitalWeight,
      researchLimit,
      planned,
    ] = plan()
    const result = clearAuction(
      w,
      f,
      auction,
      trend,
      revenue,
      subsidy + outbound + research + payouts,
      planned,
    )
    const { spending, debt, reserves, stress, writeOff, executed } = result
    finance.policy = writeOff
      ? '債務再編'
      : finance.missed > 1e-9 * Math.max(1, trend)
        ? '支払延滞'
        : war
          ? '戦時支出'
          : fragile || leverage > 0.9 || service > 0.22
            ? '財政再建'
            : Math.max(relief, targeted) > 0.001 * trend
              ? '景気対策'
              : f.course!.name
    const bidders = homes.reduce(
      (sum, b) => sum + weight(b) * worksWeight(w, b),
      0,
    )
    let unit: number, social: number, infrastructureWeight: number
    if (live) {
      const count = recipients > 0 ? homes.length : 0
      const limit = Math.floor((4096 - 6) / 4)
      let first = 0
      do {
        const end = Math.min(count, first + limit)
        const rows = [
          planned,
          executed,
          targeted,
          relief,
          capitalWeight,
          trend,
          defenseWeight,
          socialWeight,
          recipients,
          support,
          procurementShare,
          bidders,
        ]
        for (let j = first; j < end; j++) {
          const b = homes[j]
          rows.push(weight(b), incomeSupport(b), weight(b) * worksWeight(w, b))
        }
        const out = live.run(36, rows, 6 + 4 * (end - first))
        finance.stimulus = out[0]
        infrastructureWeight = out[1]
        unit = out[2]
        social = out[3]
        for (let j = first; j < end; j++) {
          const b = homes[j],
            pos = 6 + 4 * (j - first)
          b.transfer = out[pos]
          b.publicPay = out[pos + 1]
          publicAssignments(
            b,
            b.publicPay,
            defenseWeight /
              Math.max(1e-9, defenseWeight + infrastructureWeight),
          )
          award(b, out[pos + 2], out[pos + 3])
        }
        first = end
      } while (first < count)
    } else {
      const fill = planned > 0 ? executed / planned : 0
      const directed = Math.min(planned, targeted) * fill
      finance.stimulus = Math.min(planned, Math.max(relief, targeted)) * fill
      infrastructureWeight =
        capitalWeight + ((finance.stimulus - directed) / Math.max(1, trend)) * 6
      unit =
        (executed - directed) /
        (defenseWeight + infrastructureWeight + socialWeight)
      social = unit * socialWeight + directed
      if (recipients > 0)
        for (const b of homes) {
          const share = dt * (weight(b) / recipients)
          b.transfer =
            unit * socialWeight * share +
            (directed ? directed * dt * (incomeSupport(b) / support) : 0)
          // Soldiers, administrators and site staff are paid wages.
          b.publicPay =
            (unit * defenseWeight + unit * infrastructureWeight) *
            share *
            (1 - procurementShare)
          publicAssignments(
            b,
            b.publicPay,
            defenseWeight /
              Math.max(1e-9, defenseWeight + infrastructureWeight),
          )
          award(
            b,
            unit * defenseWeight * share,
            unit *
              infrastructureWeight *
              (dt * ((weight(b) * worksWeight(w, b)) / bidders)),
          )
        }
    }
    // Escrow remains a treasury asset until the supplier actually delivers.
    const arms = unit * defenseWeight,
      works = unit * infrastructureWeight
    const hold = recipients ? procurementShare : 0
    const defense = arms * (1 - hold) + (paid[id]?.arms ?? 0) / dt
    const infrastructure = works * (1 - hold) + (paid[id]?.works ?? 0) / dt
    // Expeditions and freighter purchases were paid at departure. Here they only enter the accounts.
    const settlement = (f.settlementBill ?? 0) / dt
    f.settlementBill = undefined
    // Paid in at the order, like the bill above on the buyer's side.
    const yardSales = (f.yardReceipts ?? 0) / dt
    f.yardReceipts = undefined
    // Procurement and gifts were paid at delivery. Public loans exchange
    // cash for a receivable and are not transfer spending.
    const foodRelief = (w.external?.bills[id] ?? 0) / dt
    if (w.external) {
      delete w.external.bills[id]
      delete w.external.committed[id]
    }
    const actual =
      spending -
      arms -
      works +
      defense +
      infrastructure +
      settlement +
      foodRelief
    f.budget = {
      ...flows,
      premiums,
      payouts,
      taxablePayroll,
      income,
      corporate,
      consumption,
      customs,
      yardSales,
      revenue: revenue + flows.investmentIncome + yardSales,
      defense,
      research,
      researchLimit:
        (f.researchFreezeUntil ?? 0) > w.day
          ? 0
          : researchLimit * (planned ? executed / planned : 1),
      infrastructure,
      uptake,
      settlement,
      relief: foodRelief,
      social,
      subsidy,
      interest: auction.interest,
      spending: actual + flows.externalWorks,
      balance: revenue + yardSales - actual,
      trend,
      writeOff,
      stress,
      debt,
      reserves: reserves + (arms + works) * hold * dt,
      nextIncomeRate,
      finance,
    }
    settlePensions(f, book, homes, unit * socialWeight * dt, (b) =>
      recipients ? weight(b) / recipients : 0,
    )
    renewInsurance(
      f,
      pressure / Math.max(1, population),
      taxablePayroll * dt,
      premiums * dt,
      payouts * dt,
    )
  }
  settlePeace(w)
}

export function mergeBudget(a: Budget, b: Budget, day: number) {
  const finance = mergeTreasuries(a, b, day)
  a.researchLimit =
    (a.researchLimit ?? a.research) + (b.researchLimit ?? b.research)
  const weight = a.trend / Math.max(1e-12, a.trend + b.trend)
  const nextIncomeRate =
    weight * (a.nextIncomeRate ?? incomeRate) +
    (1 - weight) * (b.nextIncomeRate ?? incomeRate)
  for (const k of [
    'revenue',
    'income',
    'corporate',
    'consumption',
    'customs',
    'spending',
    'defense',
    'research',
    'infrastructure',
    'social',
    'interest',
    'balance',
    'debt',
    'reserves',
    'writeOff',
    'trend',
  ] as const)
    a[k] += b[k]
  mergeTransfers(a, b)
  for (const field of ['reparationsPaid', 'reparationsReceived'] as const)
    if (a[field] || b[field]) a[field] = (a[field] ?? 0) + (b[field] ?? 0)
  a.stress = Math.max(a.stress, b.stress)
  if (a.taxablePayroll != null && b.taxablePayroll != null)
    a.taxablePayroll += b.taxablePayroll
  else delete a.taxablePayroll
  a.premiums = (a.premiums ?? 0) + (b.premiums ?? 0)
  a.payouts = (a.payouts ?? 0) + (b.payouts ?? 0)
  a.subsidy = (a.subsidy ?? 0) + (b.subsidy ?? 0)
  a.relief = (a.relief ?? 0) + (b.relief ?? 0)
  a.settlement = (a.settlement ?? 0) + (b.settlement ?? 0)
  a.yardSales = (a.yardSales ?? 0) + (b.yardSales ?? 0)
  a.nextIncomeRate = nextIncomeRate
  a.finance = finance
}
export const fiscalKeys = [
  'revenue',
  'spending',
  'balance',
  'customs',
  'debt',
  'reserves',
  'corporate',
  'interest',
  'writeOff',
] as const
export function fiscalValues(b: Budget) {
  const values = fiscalKeys.map((k) => b[k])
  if (b.finance)
    values.push(
      b.finance.issued,
      b.finance.refinanced,
      b.finance.rate * 100,
      b.finance.premium * 100,
    )
  if (b.finance && b.tributeIncome != null)
    for (const k of fiscalTransfers) values.push(b[k] ?? 0)
  return values
}
export function fiscalSnapshot(w: World) {
  if (w.accountsDay === undefined) return
  const result: Record<string, number[]> = {}
  for (const f of Object.values(w.factions))
    if (f.budget) result[f.id] = fiscalValues(f.budget)
  return result
}
