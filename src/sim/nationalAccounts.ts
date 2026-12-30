import type { TradePeriod } from './dutyPolicy'
import { postPortGood } from './monthlyPorts'
import { reconcileLedger } from './reconcileWasm'
import { engine } from '../wasm/engine'
import { auditLedger } from './nationalWasm'
import { numericRow } from './numericRows'
import { workplaces } from './workplaces'
import { productIndustry as industry } from '../data/industries'
import { housingOutput } from './housing'
import { inputs } from './clientServices'
import { deductOfficeInputs } from './businessOffice'
import { serviceOutput } from './services'
import { partsAtHand } from './dockParts'
import { START_DAY, YEAR, resources } from './core'
import { facilityName, factorySites, firstPlant } from './factories'
import { recordGood, recordServices, type Chain, type realPrices } from './chain'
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
function ledger() {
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
  stocks: number[],
  chain: Chain,
  prices: ReturnType<typeof realPrices>,
  output: number,
  producers: ReturnType<typeof factorySites>,
  trade?: TradePeriod,
  plan?: Float64Array,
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
      const x = out >= firstPlant ? producers[out]?.shop : books?.[facilityName(b, out)!]
      if (x) x.valueAdded! -= n * p.price[i]
    }
  for (let i = 0; i < 40; i++) {
    const n = p.made[i]
    if (trade) {
      trade.made[i] += n
      trade.used[i] += p.used[i]
    }
    const entry = plan && postPortGood(b, plan, i, chain)
    const real = entry === undefined ? recordGood(chain, b, i, prices) : plan![entry + 25]
    output += entry === undefined ? (n - p.inputs[i]) * p.price[i] : plan![entry + 29]
    if (n !== 0) {
      v[industry[i]] += real
      const x = i >= firstPlant ? producers[i]?.shop : books?.[facilityName(b, i)!]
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
    const loss = p.spoiled?.[i] ?? 0, due = p.unpaid?.[i] ?? 0
    d.loss += entry !== undefined && plan![entry + 6] === loss ? plan![entry + 30] : loss * p.price[i] * annual
    d.receivables += entry !== undefined && plan![entry + 7] === due ? plan![entry + 31] : due * p.price[i] * annual
    stocks[i] = held
  }
  return { knowledge, output, service: 0 }
}

// Attribute input lots to the facility that used them, at the same valuation
// as double deflation. No opening weights or sector multipliers.
export function postDomestic(
  w: World,
  b: Base,
  prices: ReturnType<typeof realPrices>,
  chain: Chain,
  index: number,
  trade?: TradePeriod,
  plan?: Float64Array,
) {
  const p = b.plant!,
    a = b.accounts!
  const f = w.factions[b.ownerId].accounts!,
    body = w.bodyAccounts![b.bodyId]
  const d = (f.audit ??= ledger())
  const v = (a.sectors = zeros()),
    stocks = (p.openingStock ??= p.stock.slice())
  const books = b.businesses
  const rows = workplaces(books)
  for (let j = 0; j < rows.length; j++) {
    const x = rows[j].shop
    x.valueAdded = 0 - (x.clientCost ?? 0)
    if (x.state === '閉鎖') continue
    d.payroll += (x.payroll ?? 0) * annual
    d.commercial += x.profit * annual
  }
  d.cashPay += (b.labor?.payroll ?? 0) * annual
  const research = b.academy?.spent ?? 0
  const office = b.businessOffice,
    infra = b.infrastructure
  // Accumulate nominal output in the same order as the accounts: fixed
  // services, catalogue goods, then service receipts.
  const housing = housingOutput(b)
  const purchases = inputs(b)
  const fixed = housing +
    research -
    purchases +
    (infra?.publicCost ?? 0) +
    (office?.sales ?? 0) -
    (office?.purchases ?? 0)
  // Factory products have one supplier per catalogue slot. Utilities
  // still use the appropriate civilian or robotic facility name.
  const closing = postGoods(b, p, d, v, stocks, chain, prices, fixed, factorySites(rows), trade, plan)
  const volume = recordServices(chain, b, index, prices, closing, housing)
  const knowledge = closing.knowledge + research
  a.knowledge = knowledge * annual
  a.services =
    (closing.service +
      knowledge +
      housing +
      (b.businessOffice?.sales ?? 0) -
      (books?.オフィス?.clientCost ?? 0)) *
    annual
  f.knowledge! += a.knowledge
  f.services! += a.services
  body.knowledge! += a.knowledge
  body.services! += a.services
  v[8] +=
    (prices.research * research * 100) /
    (index || 100)
  const lab = books?.研究所,
    uni = books?.大学
  if (lab) lab.valueAdded! += research - (uni?.revenue ?? 0)
  if (uni) uni.valueAdded! += uni.revenue ?? 0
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
  const realHousing = (b.housing?.units ?? 0) * prices.housing
  v[5] += realHousing
  d.operating += closing.output * annual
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
  // Housing precedes service volume for the GDP sum, independently of
  // the order in which sector and chain entries were posted above.
  const services = (serviceOutput(b) + research) * annual
  const rent = housing * annual
  a.gross += services + rent
  a.real += realHousing * annual
  a.intermediate += purchases * annual
  a.real += volume * annual
  a.household = b.unmanned
    ? 0
    : ((p.household ?? 0) + (b.occupations?.inKind ?? 0)) * annual + rent
}

export function finishReconciliation(
  w: World,
  prices: ReturnType<typeof realPrices>,
  indices: Map<Base, number>,
) {
  if (engine?.world) return reconcileLedger(engine.world, w, prices, indices, ledger)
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
