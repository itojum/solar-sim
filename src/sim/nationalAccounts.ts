import type { Journal } from './tradeJournal'
import * as branchFacts from './branchFacts'
import { engine } from '../wasm/engine'
import { auditLedger } from './nationalWasm'
import { numericRow } from './numericRows'
import { postWorkplaceAccounts, annualizeTaxes, type TaxAssessment } from './tax'
import {
  serviceIndustry as group,
  productIndustry as industry,
} from '../data/industries'
import { housingOutput } from './housing'
import { inputs } from './clientServices'
import { deductOfficeInputs } from './businessOffice'
import { services } from './services'
import { partsAtHand } from './dockParts'
import { START_DAY, YEAR, resources } from './core'
import { consumerIndex } from './cpi'
import { facilityName } from './factories'
import type { realPrices } from './chain'
import type { Base, World } from './types'
const zeros = () => numericRow(12)
const annual = YEAR / 30
export function industrySnapshot(w: World) {
  const result = zeros()
  let total = 0
  for (const id in w.bodyAccounts) {
    const a = w.bodyAccounts[id]
    if (!a.sectors) continue
    for (let i = 0; i < 12; i++) result[i] += a.sectors[i]
    total += a.real
  }
  if (total > 0) return result.map((v) => Math.round((v * 10000) / total) / 100)
}
// Current-price accrual ledger. The matrix stores one number per ordered
// counterparty pair, so debit and credit cannot be posted separately.
export const parties = ['家計', '施設', '政府', '資本', '海外', '金融'] as const
const HH = 0,
  FIRM = 1,
  GOV = 2,
  CAP = 3,
  ROW = 4,
  BANK = 5
export function ledger() {
  return {
    payments: Array<number>(36).fill(0),
    operating: 0,
    commercial: 0,
    payroll: 0,
    cashPay: 0,
    surplus: 0,
    inventory: 0,
    investment: 0,
    procurement: 0,
    government: 0,
    wear: 0,
    market: 0,
    income: 0,
    expenditure: 0,
    incomeGap: 0,
    expenseGap: 0,
    loss: 0,
    receivables: 0,
  }
}
export type Audit = ReturnType<typeof ledger>
const consumed = new Float64Array(40)
function postGoods(
  b: Base,
  p: NonNullable<Base['plant']>,
  d: Audit,
  v: number[],
  stocks: number[] | Float64Array,
  prices: ReturnType<typeof realPrices>,
  output: number,
) {
  let knowledge = 0
  const books = b.businesses
  const lots = p.inputLots
  consumed.fill(0)
  if (lots)
    for (let j = 0; j < lots.length; j += 3) {
      const out = lots[j],
        i = lots[j + 1],
        n = lots[j + 2]
      consumed[i] += n
      v[industry[out]] -= n * (p.inputGrade?.[i] ?? 1) * prices.input[i]
      const x = books?.[facilityName(b, out)!]
      if (x) x.valueAdded! -= n * p.price[i]
    }
  for (let i = 0; i < 40; i++) {
    const n = p.made[i]
    output += (n - p.inputs[i]) * p.price[i]
    if (n !== 0) {
      v[industry[i]] += n * (p.outputGrade?.[i] ?? 1) * prices.output[i]
      const x = books?.[facilityName(b, i)!]
      if (x)
        x.valueAdded! += (n - (i === 3 ? (p.homeFood ?? 0) : 0)) * p.price[i]
    }
    // Academy energy and apparatus, institutional consumption and old saves.
    const unassigned = p.inputs[i] - consumed[i]
    if (unassigned !== 0) {
      const education = i === 2 || i === 24
      v[education ? 8 : 11] -=
        unassigned * (p.inputGrade?.[i] ?? 1) * prices.input[i]
      if (education) knowledge -= unassigned * p.price[i]
      const user = books?.[education ? '研究所' : '共用設備']
      if (user) user.valueAdded! -= unassigned * p.price[i]
    }
    // Parts in the dock's warehouse are still inventory until a hull uses them.
    const held = i < 5 ? b.stock[resources[i]] : partsAtHand(b, i)
    d.inventory += (held - stocks[i]) * p.price[i] * annual
    d.loss += (p.spoiled?.[i] ?? 0) * p.price[i] * annual
    d.receivables += (p.unpaid?.[i] ?? 0) * p.price[i] * annual
    stocks[i] = held
  }
  return { knowledge, output }
}

// Attribute input lots to the facility that used them, at the same valuation
// as double deflation. No opening weights or sector multipliers.
export function reconcile(
  w: World,
  prices: ReturnType<typeof realPrices>,
  journal: Journal,
  indices?: Map<Base, number>,
  taxes?: TaxAssessment,
) {
  const { sums, nations, bodies } = journal
  for (const id in w.bases) {
    const b = w.bases[id],
      p = b.plant,
      a = b.accounts
    if (b.status === 'abandoned') continue
    if (!p || !a) {
      if (taxes) postWorkplaceAccounts(b, taxes.payments, undefined, taxes.bidders)
      continue
    }
    const f = w.factions[b.ownerId].accounts!,
      body = w.bodyAccounts![b.bodyId]
    const d = (f.audit ??= ledger())
    const v = (a.sectors = zeros()),
      stocks = (p.openingStock ??= Array.from(p.stock))
    let service = 0
    const books = b.businesses
    postWorkplaceAccounts(b, taxes?.payments, d, taxes?.bidders)
    d.cashPay += (b.labor?.payroll ?? 0) * annual
    const research = b.academy?.spent ?? 0
    const office = b.businessOffice,
      infra = b.infrastructure
    // Accumulate nominal output in the same order as the accounts: fixed
    // services, catalogue goods, then service receipts.
    const fixed = housingOutput(b) +
      research -
      inputs(b) +
      (infra?.publicCost ?? 0) +
      (office?.sales ?? 0) -
      (office?.purchases ?? 0)
    let { knowledge, output } = postGoods(b, p, d, v, stocks, prices, fixed)
    if (b.serviceMarket)
      for (let i = 0; i < services.length; i++) {
        const name = services[i],
          m = b.serviceMarket[name]
        if (m.clients) {
          v[group[i]] += m.clients.supplied * prices.service[i]
          v[3] -= m.clients.received * prices.service[i]
        }
        v[group[i]] +=
          (m.served - m.remoteIn + m.remoteOut) *
          (m.quality ?? 1) *
          prices.service[i]
        const receipts =
          (m.served - m.remoteIn) * m.price +
          m.remoteIncome +
          (m.clients?.sales ?? 0)
        output += receipts
        const x = books?.[name]
        const net = receipts - (x?.clientCost ?? 0)
        if (group[i] === 6 || group[i] === 8 || group[i] === 9) knowledge += net
        else service += net
        if (x) x.valueAdded! += receipts
      }
    knowledge += research
    a.knowledge = knowledge * annual
    a.services =
      (service +
        knowledge +
        housingOutput(b) +
        (b.businessOffice?.sales ?? 0) -
        (books?.オフィス?.clientCost ?? 0)) *
      annual
    const nation = nations[b.ownerId], region = bodies[b.bodyId]
    sums.knowledge[nation] += a.knowledge
    sums.services[nation] += a.services
    sums.knowledge[region] += a.knowledge
    sums.services[region] += a.services
    v[8] +=
      (prices.research * research * 100) /
      ((indices?.get(b) ?? consumerIndex(b)) || 100)
    const lab = books?.研究所,
      uni = books?.大学
    if (lab) lab.valueAdded! += research - (branchFacts.revenue(uni) ?? 0)
    if (uni) uni.valueAdded! += branchFacts.revenue(uni) ?? 0
    // Earned operating income is valued at production prices on all completed
    // lots, even when the firm's cash book still carries them at historical cost.
    // Unstaffed and common installations are included as well.
    if (office) {
      deductOfficeInputs(b)
      v[5] += office.outputVolume * prices.trade
      v[3] -= office.inputVolume * prices.trade
      if (books?.オフィス) books.オフィス.valueAdded! += office.sales
    }
    if (infra) v[11] += infra.publicUnits * prices.infrastructure
    v[5] += (b.housing?.units ?? 0) * prices.housing
    d.operating += output * annual
    const country = (f.sectors ??= zeros()),
      planet = (body.sectors ??= zeros())
    for (let i = 0; i < 12; i++) {
      v[i] *= annual
      country[i] += v[i]
      planet[i] += v[i]
    }
    d.procurement += (p.publicOrders ?? 0) * annual
    d.investment += (p.privateOrders ?? 0) * annual
    const c = b.capital
    if (c) {
      d.investment += c.pending * annual
      c.lastInvestment = c.pending
      c.pending = 0
      if ((w.day - START_DAY) % 90 === 30)
        d.wear += ((c.legacyWear ?? 0) + c.depreciation) * annual
    }
  }
  if (taxes) annualizeTaxes(taxes.payments)
  for (const id in w.factions) {
    const d = w.factions[id].accounts?.audit
    if (d) d.surplus = d.operating - d.payroll - d.wear
  }
}
export function auditBudgets(w: World) {
  if (engine?.world) return auditLedger(w, engine.world)
  for (const id in w.factions) {
    const f = w.factions[id],
      a = f.accounts,
      d = a?.audit,
      g = f.budget
    if (!d || !g || !a || f.mergedInto) continue
    const m = d.payments
    d.government =
      d.procurement + g.research + (g.payouts ?? 0) + (g.settlement ?? 0)
    m[HH * 6 + FIRM] = a.household ?? 0
    m[HH * 6 + GOV] = g.consumption + g.income + (g.premiums ?? 0)
    m[FIRM * 6 + HH] = d.payroll
    m[FIRM * 6 + FIRM] = a.intermediate
    m[FIRM * 6 + GOV] = g.corporate + a.customs
    m[GOV * 6 + HH] = g.social
    m[GOV * 6 + FIRM] = d.government + (g.subsidy ?? 0)
    m[GOV * 6 + BANK] = g.interest
    m[GOV * 6 + ROW] = g.reparationsPaid ?? 0
    m[ROW * 6 + GOV] = g.reparationsReceived ?? 0
    m[CAP * 6 + FIRM] = d.investment + d.inventory
    m[FIRM * 6 + ROW] = a.imports
    m[ROW * 6 + FIRM] = a.exports
    // Headline series stays at basic prices, independent comparisons at market
    // prices. Never count subsidies as sales or a loan as final expenditure.
    const taxes = g.consumption + a.customs
    d.market = a.gdp + taxes
    d.income = m[FIRM * 6 + HH] + d.surplus + d.wear + taxes
    d.expenditure =
      m[HH * 6 + FIRM] +
      m[CAP * 6 + FIRM] +
      m[GOV * 6 + FIRM] -
      (g.subsidy ?? 0) +
      m[ROW * 6 + FIRM] -
      m[FIRM * 6 + ROW] +
      taxes +
      d.receivables
    d.incomeGap = d.income - d.market
    d.expenseGap = d.expenditure - d.market
  }
}
