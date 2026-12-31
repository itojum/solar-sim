import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import type { Base, World, Business, Faction } from './types'
import {
  fiscalIssue,
  enterClaims,
  enterLots,
  postIssue,
  type Treasury,
} from './bonds'
import { START_DAY, YEAR } from './core'
import { housingOutput } from './housing'
import { worksWeight } from './regionalPolicy'
import { publicAssignments } from './occupations'
import { renewPrices } from './priceTerms'
import { reviewGovernment, reviewCourse } from './doctrine'
import { careers, type Claims } from './pension'
import { initialInsurance } from './insurance'
import { procurementShare } from './procurement'
import { incomeRate, consumptionRate, corporateRate } from './tax'
import { installWorks } from './construction'
import { settlePeace } from './postwar'
import { totalStudies } from '../data/technology'
import { operatingSites } from './workplaces'
import { projectWeight } from './subjectFinance'

type Live = ReturnType<typeof liveWorld>
const dt = 30 / YEAR
// Warrant settlement changes the cash observed by the government review.
// Complete it and the profit-tax book before opening any auctions.
function receipts(w: World, live: Live) {
  const ids = new Map(Object.keys(w.factions).map((id, i) => [id, i]))
  for (const b of Object.values(w.bases))
    if (!ids.has(b.ownerId)) ids.set(b.ownerId, ids.size)
  const rows: number[] = [ids.size, 0, corporateRate, 0]
  for (const id of ids.keys())
    rows.push(w.factions[id]?.budget?.reserves ?? 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)
  for (const b of Object.values(w.bases)) {
    const p = b.plant,
      a = p?.warrant
    if (!p || !a) continue
    const owner = w.factions[a.owner]?.mergedInto ?? a.owner
    if (w.factions[owner]?.budget) {
      rows.push(
        ids.get(owner)!,
        a.arms,
        a.works,
        a.delivered ?? 0,
        a.civil ?? 0,
      )
      rows[1]++
    }
    p.warrant = undefined
  }
  const residences: [Base, number][] = []
  const payers = [...ids.keys()].map((id) => w.factions[id])
  for (const b of Object.values(w.bases)) {
    const d = b.demography
    if (!d || b.status === 'abandoned') continue
    d.pensionSupport = d.pensionClaim = 0
    if (!b.population || b.unmanned || !d.elder) continue
    const years = careers(d)
    const k = rows.length
    residences.push([b, k])
    rows[3]++
    rows.push(b.population, b.labor?.reference ?? 0.15, ids.get(b.ownerId)!, 0)
    for (let i = 13; i < 21; i++)
      rows.push(d.ages ? d.ages[i] : i === 13 ? d.elder : 0, years[i])
    const origins = d.pensionOrigins ?? { [b.ownerId]: 1 }
    for (const country in origins) {
      let payer = w.factions[country]
      while (payer?.mergedInto) payer = w.factions[payer.mergedInto]
      if (!payer) continue
      rows[k + 3]++
      rows.push(ids.get(payer.id)!, origins[country])
    }
  }
  const shops: [Business, number][] = []
  for (const b of Object.values(w.bases)) {
    if (!b.businesses || b.status === 'abandoned') continue
    const count = rows.push(ids.get(b.ownerId)!, 0) - 1
    for (const { shop, plot: p } of operatingSites(b)) {
      if (jobFields.state(shop) === '閉鎖') continue
      rows[count]++
      shops.push([shop, rows.length])
      if (
        p &&
        p.lots.length > 1 &&
        (p.item === -1 || (p.item >= 0 && p.lots.every((l) => l.employer)))
      ) {
        rows.push(p.lots.length)
        for (const lot of p.lots) rows.push(lot.result)
      } else rows.push(1, shop.profit)
    }
  }
  const result = live.ledger(115, rows.length, (d) => d.set(rows))
  for (const [shop, k] of shops) shop.tax = result[k]
  const books = new Map<string, Float64Array>()
  for (const [id, i] of ids) {
    const k = 4 + 10 * i
    const old = w.factions[id]?.budget
    if (old) old.reserves = result[k]
    books.set(id, result.slice(k + 1, k + 6))
  }
  const claims = new Map<Faction, Claims>()
  for (const [b, k] of residences) {
    const d = b.demography!
    d.pensionClaim = result[k]
    if (!d.pensionClaim) continue
    d.pensionOrigins ??= { [b.ownerId]: 1 }
    for (let i = 0; i < result[k + 3]; i++) {
      const at = k + 20 + 2 * i
      const id = result[at],
        payer = payers[id]
      let book = claims.get(payer)
      if (!book) {
        const index = 4 + 10 * id
        book = {
          total: result[index + 6],
          abroad: result[index + 7],
          recipients: new Map(),
        }
        claims.set(payer, book)
      }
      book.recipients.set(b, result[at + 1])
    }
  }
  return { paid: books, claims }
}

// Match Country and Home in fiscal.zig. The variable-sized tail contains
// subscriber addresses, lots, claims, and working space for each auction.
const country = 129,
  home = 21
export function closeFiscal(live: Live, w: World, updatePrices: boolean) {
  const { paid, claims } = receipts(w, live)
  const sites: Record<string, Base[]> = {}
  for (const b of Object.values(w.bases)) {
    b.transfer = b.publicPay = b.pension = 0
    b.externalInvestment = 0
    if (b.status !== 'abandoned') (sites[b.ownerId] ??= []).push(b)
  }
  const members = Object.values(w.factions).filter(
    (f) => !f.mergedInto && f.accounts,
  )
  const indices = new Map(members.map((f, i) => [f.id, i]))
  let words = 4 + country * members.length
  const books = members.map((f) => {
    const homes = sites[f.id] ?? []
    const issue = fiscalIssue(w, f, homes)
    const book = claims.get(f)
    const pensions: [Base, number][] = Array.from(book?.recipients ?? [])
    const owner = f.overlordId
    const parent =
      owner && owner !== f.id && !w.factions[owner]?.overlordId
        ? (indices.get(owner) ?? -1)
        : -1
    // Replay these messages in country order alongside defaults and write-offs.
    const start = w.chronicle.length
    reviewGovernment(w, f, homes)
    const course = reviewCourse(w, f)
    const events = w.chronicle.splice(start)
    words +=
      28 * homes.length +
      11 * issue.owners.length +
      35 +
      issue.requests.length +
      4 * pensions.length +
      issue.words
    return {
      f,
      homes,
      issue,
      book,
      pensions,
      parent,
      course,
      events,
      homeStart: 0,
      pensionsAt: 0,
      paymentsAt: 0,
      awardsAt: 0,
    }
  })
  const data = live.ledger(114, words, (d) => {
    d.set([members.length, incomeRate, consumptionRate, procurementShare])
    let k = 4 + country * members.length
    for (const [j, m] of books.entries()) {
      const { f, homes, issue, book, pensions, parent, course } = m
      const last = f.budget,
        prev = last?.finance,
        ins = f.insurance ?? initialInsurance(f),
        v = f.values,
        a = f.accounts!
      const war = w.wars.some((x) => x.attacker === f.id || x.defender === f.id)
      const frontier = f.knowledge
        ? Object.values(f.knowledge.count).reduce((s, n) => s + n - 1, 0) /
          totalStudies
        : 0
      const [paidArms, paidWorks, capArms, capWorks, tax] = paid.get(f.id)!
      d.set(
        [
          homes.length,
          issue.owners.length,
          issue.requests.length / 2,
          pensions.length,
          issue.words,
          parent,
          +!!last,
          a.gdp,
          a.real ?? 0,
          a.residents ?? 0,
          a.household ?? 0,
          a.customs,
          tax,
          +war,
          last?.trend ?? 0,
          last?.debt ?? 0,
          last?.balance ?? 0,
          last?.stress ?? 0,
          last?.reserves ?? 0,
          last?.spending ?? 0,
          last?.nextIncomeRate ?? incomeRate,
          +!!prev,
          prev?.deflator ?? 1,
          prev?.inflation ?? 0,
          prev?.scar ?? 0,
          prev?.missed ?? 0,
          prev?.cash ?? 0,
          prev?.receipts ?? 0,
          last?.uptake?.arms ?? -1,
          last?.uptake?.works ?? -1,
          paidArms,
          paidWorks,
          capArms,
          capWorks,
          +((w.day - START_DAY) % 90 === 0 && !!last),
          course.months,
          course.draw,
          course.cut,
          course.deficit,
          course.defense,
          course.research,
          course.social,
          course.works,
          v.military,
          v.welfare,
          v.expansion,
          v.caution,
          v.science,
          frontier,
          book?.total ?? 0,
          book?.abroad ?? 0,
          f.settlementBill ?? 0,
          f.yardReceipts ?? 0,
          w.external?.bills[f.id] ?? 0,
          +((f.researchFreezeUntil ?? 0) > w.day),
          ins.coverage,
          ins.benefit,
          ins.rate,
        ],
        4 + country * j,
      )
      m.homeStart = k
      for (const b of homes) {
        d.set(
          [
            housingOutput(b),
            b.academy?.spent ?? 0,
            b.academy?.allowance ?? 0,
            b.subsidy ?? 0,
            b.unmanned ? 0 : b.population,
            +!!(!b.unmanned && b.labor),
            b.unmanned ? 0 : (b.labor?.unemployed ?? 0),
            b.labor?.force ?? 0,
            b.labor?.reference ?? 0,
            b.insurance?.premiums ?? 0,
            b.insurance?.payouts ?? 0,
            b.demography?.elder ?? 0.12,
            b.unrest,
            b.labor?.incomeTax ?? 0,
            b.labor?.payroll ?? 0,
            b.damage,
            projectWeight(b),
            worksWeight(w, b),
          ],
          k,
        )
        k += home
      }
      const count = issue.owners.length
      k = enterClaims(issue, d, k + 9 + 4 * count)
      m.pensionsAt = k
      for (const [b, claim] of pensions) {
        d.set(
          [
            claim,
            +(b.ownerId === f.id),
            b.unmanned ? 0 : b.population + 0.8 * (b.labor?.unemployed ?? 0),
            0,
          ],
          k,
        )
        k += 4
      }
      k = enterLots(issue, d, k)
      m.paymentsAt = k + 8
      k += 8 + 6 * count + 12 + 3 * homes.length
      m.awardsAt = k + 6
      k += 6 + 4 * homes.length
    }
    if (k !== words) throw Error('財政台帳の長さが一致しません')
  })
  for (const [j, m] of books.entries()) {
    const { f, issue, events, homes, pensions } = m
    const r = data.subarray(4 + country * j, 4 + country * (j + 1))
    const sectors = (k: number): Treasury['principal'] => [
      r[k],
      r[k + 1],
      r[k + 2],
    ]
    const finance: Treasury = {
      lots: issue.remaining,
      cash: r[26],
      escrow: f.budget?.finance?.escrow ?? 0,
      rate: r[75] + r[76],
      baseRate: r[75],
      premium: r[76],
      deflator: r[22],
      inflation: r[23],
      scar: r[24],
      incomeRate: r[20],
      receipts: r[27],
      policy: [
        f.course!.name,
        '債務再編',
        '支払延滞',
        '戦時支出',
        '財政再建',
        '景気対策',
      ][r[102]],
      principal: sectors(114),
      purchases: sectors(117),
      coupons: sectors(120),
      redeemed: sectors(123),
      losses: sectors(126),
      maturity: r[74],
      issued: r[109],
      refinanced: r[108],
      missed: r[25],
      shortfall: r[110],
      paid: r[112],
      advance: r[111],
      stimulus: r[104],
    }
    if (updatePrices) renewPrices(f, r[70])
    w.chronicle.push(...events)
    postIssue(
      w,
      f,
      issue,
      finance,
      data,
      m.paymentsAt,
      !!r[103],
      r[100],
      r[101],
      r[95],
    )
    for (const [i, b] of homes.entries()) {
      b.externalInvestment = data[m.homeStart + home * i + 20]
      if (b.externalInvestment > 0) installWorks(b)
      if (r[68] > 0) {
        const k = m.awardsAt + 4 * i
        b.transfer = data[k]
        b.publicPay = data[k + 1]
        publicAssignments(b, b.publicPay, r[113])
        if (b.plant)
          b.plant.warrant = {
            owner: b.ownerId,
            arms: data[k + 2],
            works: data[k + 3],
          }
      }
    }
    for (const [i, [b]] of pensions.entries()) {
      const k = m.pensionsAt + 4 * i
      b.pension = (b.pension ?? 0) + data[k]
      if (b.ownerId === f.id) b.demography!.pensionSupport = data[k + 3]
    }
    f.settlementBill = f.yardReceipts = undefined
    if (w.external) {
      delete w.external.bills[f.id]
      delete w.external.committed[f.id]
    }
    f.budget = {
      tributeIncome: r[85],
      grantIncome: r[86],
      investmentIncome: r[87],
      tribute: r[88],
      grants: r[89],
      foreignInvestment: r[90],
      externalWorks: r[87],
      premiums: r[59],
      payouts: r[60],
      taxablePayroll: r[64],
      income: r[63],
      corporate: r[12],
      consumption: r[71],
      customs: r[11],
      yardSales: r[52],
      revenue: r[72],
      defense: r[105],
      research: r[65],
      researchLimit: r[94],
      infrastructure: r[106],
      uptake: { arms: r[91], works: r[92] },
      settlement: r[51],
      relief: r[53],
      social: r[107],
      subsidy: r[67],
      interest: r[73],
      spending: r[97],
      balance: r[98],
      trend: r[58],
      writeOff: r[100],
      stress: r[99],
      debt: r[95],
      reserves: r[96],
      nextIncomeRate: r[93],
      finance,
    }
    f.insurance = {
      coverage: r[55],
      benefit: r[56],
      rate: r[57],
      premiums: r[59] * dt,
      payouts: r[60] * dt,
    }
  }
  settlePeace(w)
}
