import type { CargoForecast } from './monthlyCargo'
import { newLoan } from './loanRecord'
import { quote, reservePurchase, collectMerchant } from './shippingCreditWasm'
import {
  prepareRepayments,
  clearBanks,
  subscribeFunds,
  rankSites,
  rankBids,
} from './creditWasm'
import { engine as wasm } from '../wasm/engine'
import { farmTrial } from './farmTrial'
import { shipIds } from './shipIds'
import { workplaces, type Workplace } from './workplaces'
import { serviceOperator, operatingGap } from './operatorCredit'
import { postCash } from './branchCash'
import { fundWorkplaces, type OperatingShop } from './servicePayWasm'
import { syncEmployers } from './servicePlots'
import { collectBranch } from './branchFinance'
import type { Company, BranchRight } from './companies'
import { pitShare } from './pitLines'
import { auctionHomes, housingCredit } from './housing'
import { paymentPlan, type Payment } from './paymentPlan'
import { batchQuote, processRecipe } from './products'
import { exportStore } from './exports'
import { baseIndex, productionAreas } from './baseIndex'
import { borrower } from './firmBranches'
import { corporateTax } from './tax'
import { idleFunds, payOwners, projectShare, subscribe } from './equity'
import { cargoShare, hasCargo } from './sales'
import { START_DAY, YEAR, clamp, record, relationKey } from './core'
import { install, depreciate, buildHomes } from './capital'
import { extension } from './basicCatalog'
import type { Household } from './households'
import type { Service } from './services'
import { material } from './materialId'
import { takeMaterial } from './building'
import { factoryItems, factorySites, firstPlant } from './factories'
import { dischargeWages, payWages } from './business'
import { marketAccess } from './tradeAccess'
import { reviewBusiness } from './turnaround'
import { invest } from './investment'
import type { Base, Business, World, Faction } from './types'

// A synchronous study can observe individual draws before they are pooled.
// Never retain diagnostics in a world, loan or save.
export type CargoAudit = {
  unrestricted: boolean
  draw: (
    loan: object,
    b: Base,
    name: string,
    amount: number,
    plan?: Map<number, Payment>,
  ) => void
  settle: (loan: object, amount: number, loss: boolean) => void
  shortage: (b: Base, name: string) => void
}
let audit: CargoAudit | undefined
export function withCargoAudit<T>(observer: CargoAudit, run: () => T): T {
  const previous = audit
  audit = observer
  try {
    return run()
  } finally {
    audit = previous
  }
}

type Loan = {
  operator?: { owner: string; activity: string; closed?: boolean }
  branch?: { owner: string; activity: string; closed?: boolean }
  company?: string
  // For export pits, which go to the bank if the firm cannot pay.
  pit?: boolean
  // Advanced against goods at sea and repaid when the buyer pays.
  cargo?: boolean
  bridge?: boolean
  // Principal in the warehouse or in transit. The rest of balance is due on delivered lots.
  merchant?: number
  // Import draws share the port limit, but each due date ages independently.
  imports?: { due: number; amount: number; late?: boolean }[]
  // Quarters to repay, four years unless agreed otherwise.
  term?: number
  // Owed by the residents of the site rather than by a firm.
  home?: boolean
  base: string
  name: string
  balance: number
  principal: number
  rate: number
  // Actual unpaid instalments, not the number of attempts times principal.
  overdue?: number
  graceUsed?: boolean
  refinanced?: boolean
  missed: number
  // Historical save key: the sponsoring country, now also domestic.
  foreign?: string
  site?: string
  // Each member's actual stake in this round. Older and sole-household
  // stakes use the site field and need no additional ledger.
  participants?: Record<string, number>
  group?: number
  stake: number
  age: number
}
export type Bank = {
  deposits: number
  // Borrowed from the institutions that also buy the national debt.
  funding?: number
  equity: number
  loans: number
  foreign: number
  investment: number
  writeOff: number
  returns: number
  rate: number
  stress: number
  crisis: boolean
  book: Loan[]
  cash: number
}
// Production and market clearing only append loans. Keep live references
// in ledger order: balances change on every settlement.
// Keep the index until the next quarterly settlement or a save reload.
type SiteLoans = {
  rows: Loan[]
  merchant?: Loan
  home?: Loan
  cargo?: Map<string, Loan>
  projects?: Map<string, Loan | Loan[]>
}
type Branches = {
  read: number
  sites: Map<string, SiteLoans>
  companies: Map<string, Loan[]>
}
type Books = WeakMap<Loan[], Branches>
let branches: Books | undefined

// Within a quarter the book only appends. Shipments and construction still
// read the live balance on each draw. A restored world, a jump in dates or
// the start of a quarter gets fresh indexes. Never reuse a partial step.
const calendars = new WeakMap<World, { day: number; books: Books }>()
export function withBankCalendar(
  w: World,
  slot: number,
  cycle: number,
  run: (w: World, slot: number, cycle: number) => void,
) {
  let calendar = calendars.get(w)
  if (!calendar || calendar.day + 1 !== w.day || (w.day - START_DAY) % 90 === 0) {
    calendar = { day: NaN, books: new WeakMap() }
    calendars.set(w, calendar)
  }
  calendar.day = NaN
  const previous = branches
  branches = calendar.books
  try {
    run(w, slot, cycle)
    calendar.day = w.day
  } finally {
    branches = previous
  }
}
let payments: ReturnType<typeof paymentPlan> | undefined
export function withLoanIndex<T>(run: () => T, w?: World) {
  const prior = payments
  payments = w && paymentPlan(w)
  const previous = branches
  branches ??= new WeakMap()
  try {
    return run()
  } finally {
    payments = prior
    branches = previous
  }
}

// A closing needs the same loans for payroll, freight, imports and
// investment. Consume an append just once for all four borrower indexes.
// Store references only. Each decision must see intervening repayments.
function loanIndex(bank: Bank, threshold = 24) {
  const book = bank.book
  if (!branches || book.length <= threshold) return
  let index = branches.get(book)
  if (!index) {
    index = { read: 0, sites: new Map(), companies: new Map() }
    branches.set(book, index)
  }
  while (index.read < book.length) {
    const l = book[index.read++]
    let site = index.sites.get(l.base)
    if (!site) {
      site = {
        rows: [], merchant: undefined, home: undefined,
        cargo: undefined, projects: undefined,
      }
      index.sites.set(l.base, site)
    }
    site.rows.push(l)
    // Preserve the first matching line, including a zero principal.
    if (l.merchant !== undefined) site.merchant ??= l
    if (l.home) site.home ??= l
    if (l.cargo && !l.pit) {
      const cargo = (site.cargo ??= new Map())
      if (!cargo.has(l.name)) cargo.set(l.name, l)
    } else if (site.projects && !l.pit && !l.home) {
      addProject(site.projects, l)
    }
    const owner = l.company ?? l.branch?.owner ?? l.operator?.owner
    if (owner) {
      const list = index.companies.get(owner)
      if (list) list.push(l)
      else index.companies.set(owner, [l])
    }
  }
  return index
}

const noLoans: readonly Loan[] = []
function localLoans(bank: Bank, base: string) {
  const index = loanIndex(bank)
  return index ? index.sites.get(base)?.rows ?? noLoans : bank.book
}

// A project normally has one outstanding contract. Group only duplicate
// names into arrays and retain their original order, including bridge loans.
function addProject(projects: Map<string, Loan | Loan[]>, loan: Loan) {
  const line = projects.get(loan.name)
  if (!line) projects.set(loan.name, loan)
  else if (Array.isArray(line)) line.push(loan)
  else projects.set(loan.name, [line, loan])
}

// Avoid building the project index for banks only used by the auction.
// Small or unindexed books use the same ordered scan as duplicate lines.
function projectLines(bank: Bank, base: string, name: string) {
  const index = loanIndex(bank)
  if (!index) return bank.book
  const site = index.sites.get(base)
  if (!site) return
  if (!site.projects) {
    const projects = (site.projects = new Map<string, Loan | Loan[]>())
    for (const l of site.rows)
      if (!l.cargo && !l.pit && !l.home) addProject(projects, l)
  }
  return site.projects.get(name)
}

function mortgage(bank: Bank, base: string) {
  const index = loanIndex(bank)
  if (index) return index.sites.get(base)?.home
  for (const l of bank.book) if (l.home && l.base === base) return l
}

export function merchantLoan(bank: Bank, base: string) {
  // A port consults its merchant line even for unsuccessful bids.
  const index = loanIndex(bank, 3)
  if (index) return index.sites.get(base)?.merchant
  for (const l of bank.book)
    if (l.base === base && l.merchant !== undefined) return l
}

export function businessDebt(bank: Bank | undefined, base: string) {
  if (!bank?.book.length) return
  const balances = new Map<string, number>()
  for (const loan of localLoans(bank, base))
    if (
      loan.base === base &&
      !loan.operator &&
      !loan.branch &&
      !loan.company &&
      !loan.home &&
      loan.balance > 0
    )
      balances.set(loan.name, (balances.get(loan.name) ?? 0) + loan.balance)
  return balances
}

// Reserve fractional balances before the first foreign stake or write-off.
export function openBank(): Bank {
  const bank: Bank = {
    deposits: 0,
    funding: NaN,
    equity: 0,
    loans: 0,
    foreign: NaN,
    investment: 0,
    writeOff: NaN,
    returns: NaN,
    rate: 0.045,
    stress: 0,
    crisis: false,
    book: [],
    cash: 0,
  }
  bank.funding = bank.foreign = bank.writeOff = bank.returns = 0
  return bank
}
const quarter = 90 / YEAR
const mortgageYears = 20
export const homeLoan = '住宅ローン'

// Pension funds, insurers and other institutions hold cash that buys the
// national debt. What a year of bond auctions cannot absorb is lent to banks.
const pool = (f: Faction) => f.budget?.finance
// New lending a bank can carry: cash it holds or can borrow, up to seven
// times its own capital.
export function lendingRoom(f: Faction) {
  const bank = f.bank!
  return Math.max(
    0,
    Math.min(
      bank.cash - 0.22 * bank.deposits + idleFunds(f),
      bank.equity * 7 - bank.loans,
    ),
  )
}
// No single firm may owe more than a quarter of the bank's capital, so that
// one failure cannot take the bank with it.
function firmLimit(f: Faction) {
  return Math.min(lendingRoom(f), 0.25 * f.bank!.equity)
}
function applyFunding(f: Faction, r: Float64Array) {
  const bank = f.bank!
  if (r[3] > 0) {
    pool(f)!.cash -= r[3]
    bank.funding = r[2]
  }
  bank.cash = r[0]
  bank.loans = r[1]
}
// Every loan pays out cash that already exists, first the bank's own.
function lend(f: Faction, amount: number) {
  const bank = f.bank!
  if (wasm?.world) {
    const r = wasm.world.run(
      10,
      [
        bank.cash,
        bank.deposits,
        bank.loans,
        bank.funding ?? 0,
        idleFunds(f),
        amount,
      ],
      4,
    )
    applyFunding(f, r)
    return
  }
  const needed = amount - Math.max(0, bank.cash - 0.22 * bank.deposits)
  if (needed > 0) {
    const gap = Math.min(idleFunds(f), needed)
    if (gap > 0) {
      pool(f)!.cash -= gap
      bank.cash += gap
      bank.funding = (bank.funding ?? 0) + gap
    }
  }
  bank.cash -= amount
  bank.loans += amount
}

// Interest is due each quarter. Cash beyond the deposit buffer repays the
// most expensive source first.
function refinance(f: Faction) {
  const bank = f.bank!,
    p = pool(f)
  if (!bank.funding || !p) return
  const interest = Math.min(
    bank.cash,
    bank.equity,
    bank.funding * p.baseRate * quarter,
  )
  bank.cash -= interest
  bank.equity -= interest
  const repaid = Math.min(
    bank.funding,
    Math.max(0, bank.cash - 0.25 * bank.deposits),
  )
  bank.cash -= repaid
  bank.funding -= repaid
  p.cash += interest + repaid
}

// The national mutual fund pools term deposits and loss-bearing shares.
// Contributions are net of each household's liquid emergency buffer.
type Member = { g: Household; site: string; free: number }
type Saver = { site: string; index: number; free: number; members: Member[] }
export type Savers = {
  entries: Member[]
  funds: Saver[]
  total: number
  holders: Holder[]
  shares: number
}

// Residents bid once per regional income group. Deposits, mortgages and
// bank units belong to real households. Never pledge another city's buffer.
function regionalSavings(sites: Base[], pool: Savers) {
  const strata: Saver[] = []
  for (const b of sites) {
    const groups = b.households?.groups
    if (!groups || !b.population) continue
    for (let index = 0; index < groups.length; index++) {
      const g = groups[index]
      const free = wasm?.world
        ? 0
        : Math.max(0, g.savings - Math.max(2 * g.spent, g.reserveTarget ?? 0))
      const member = { g, site: b.id, free }
      const fund = (strata[index] ??= {
        site: b.id,
        index,
        free: 0,
        members: [],
      })
      fund.members.push(member)
      pool.entries.push(member)
      pool.total += free
    }
  }
  for (const fund of strata) pool.funds.push(fund)
}

// Investment shares are locked when the loan is originated. A later change
// to the market's membership does not give the new members those claims.
function subscribeHouseholds(sponsor: Saver, stake: number) {
  const participants: Record<string, number> | undefined =
    sponsor.members.length > 1 ? {} : undefined
  const fraction = stake / sponsor.free
  sponsor.free = 0
  for (const member of sponsor.members) {
    if (member.free <= 0) continue
    const payment = participants ? member.free * fraction : stake
    member.g.savings -= payment
    member.free -= payment
    sponsor.free += member.free
    if (participants) participants[member.site] = payment
  }
  return participants
}

function payStake(
  sites: Map<string, Base>,
  owner: Faction,
  group: number,
  id: string | undefined,
  value: number,
) {
  const source = id && sites.get(id)
  const b =
    source && source.ownerId === owner.id && source.households
      ? source
      : sites.get(owner.capitalId)
  const g = b?.households?.groups[group]
  if (!g || b?.ownerId !== owner.id) return 0
  g.savings += value
  g.capitalIncome = (g.capitalIncome ?? 0) + value
  return value
}

function payParticipants(
  sites: Map<string, Base>,
  owner: Faction,
  loan: Loan,
  amount: number,
) {
  const group = loan.group ?? 1
  if (!loan.participants) return payStake(sites, owner, group, loan.site, amount)
  let paid = 0
  for (const id in loan.participants)
    paid += payStake(
      sites, owner, group, id, amount * (loan.participants[id] / loan.stake),
    )
  return paid
}

// Subscription eligibility follows residence, but funds already purchased
// still belong to migrants, including passengers between ports.
export type Holder = Pick<Household, 'savings' | 'fundUnits' | 'capitalIncome'>
function paySubscriptions(
  w: World,
  active: Faction[],
  savers: Record<string, Savers>,
  merged: boolean,
) {
  // Count units directly in the issuer's book. A holder can appear in
  // several banks and need not be eligible to subscribe at any of them.
  const aboard: { holder: Holder; purse: number[]; group: number }[] = []
  function register(g: Holder) {
    const units = g.fundUnits
    if (!units) return
    // Snapshot only the keys that must move, in the original order.
    // Finish enumeration before changing any membership.
    if (merged) {
      let former: string[] | undefined
      for (const id in units)
        if (w.factions[id]?.mergedInto) (former ??= []).push(id)
      if (former)
        for (const id of former) {
          const next = successor(w, id).id
          units[next] = (units[next] ?? 0) + units[id]
          delete units[id]
        }
    }
    for (const id in units) {
      const count = units[id]
      if (!count) continue
      const fund = savers[id]
      if (!fund) continue
      fund.holders.push(g)
      fund.shares += count
    }
  }
  for (const b of baseIndex(w).all) {
    if (b.households && b.status !== 'abandoned')
      for (const g of b.households.groups) register(g)
  }
  for (const id of shipIds(w)) {
    const s = w.ships[id]
    if (!s) continue
    if (!s.fundUnits || !s.savings) continue
    for (let i = 0; i < s.fundUnits.length; i++) {
      const units = s.fundUnits[i]
      if (!units) continue
      const holder = { savings: 0, fundUnits: units }
      register(holder)
      aboard.push({ holder, purse: s.savings, group: i })
    }
  }
  if (wasm?.world) {
    const holders: Record<string, Holder[]> = {}
    for (const id in savers) holders[id] = savers[id].holders
    subscribeFunds(wasm.world, active, savers, holders)
  } else for (const f of active) subscriptions(f, savers[f.id])
  for (const { holder, purse, group } of aboard) purse[group] += holder.savings
}

function subscriptions(f: Faction, savers: Savers) {
  const bank = f.bank!
  const { holders, shares } = savers
  if (!savers.entries.length && !holders.length) return
  const spare = Math.max(0, bank.cash - 0.25 * bank.deposits)
  const release = Math.min(spare * 0.25, bank.deposits)
  const dividend = Math.min(
    spare - release,
    Math.max(0, bank.equity - Math.max(bank.deposits * 0.25, bank.loans * 0.2)),
  )
  if (shares > 0) {
    bank.cash -= release + dividend
    bank.deposits -= release
    bank.equity -= dividend
    for (let i = 0; i < holders.length; i++) {
      const g = holders[i]
      const units = g.fundUnits?.[f.id] ?? 0
      if (!units) continue
      g.savings += ((release + dividend) * units) / shares
      g.capitalIncome = (g.capitalIncome ?? 0) + (dividend * units) / shares
      g.fundUnits![f.id] = (units / shares) * (bank.deposits + bank.equity)
    }
  }
  if (!savers.total) return
  const entry = Math.min(
    savers.total * 0.035,
    Math.max(0, 0.14 * savers.total - bank.deposits - bank.equity),
  )
  if (entry <= 0) return
  const capital = entry * (bank.crisis ? 0.5 : 0.16)
  bank.equity += capital
  bank.deposits += entry - capital
  bank.cash += entry
  for (let i = 0; i < savers.entries.length; i++) {
    const { g, free } = savers.entries[i]
    if (free <= 0) continue
    const payment = (entry * free) / savers.total
    g.savings -= payment
    const units = (g.fundUnits ??= {})
    units[f.id] = (units[f.id] ?? 0) + payment
  }
}

// Residents repay a mortgage from what exceeds two months of spending.
function repayHomes(b: Base | undefined, l: Loan, bank: Bank) {
  const groups = b?.status === 'abandoned' ? undefined : b?.households?.groups
  if (!groups) return false
  let free = 0
  for (const g of groups) free += Math.max(0, g.savings - 2 * g.spent)
  const interest = l.balance * l.rate * quarter
  const due =
    interest +
    Math.min(l.balance, (l.principal / (mortgageYears * 4)) * (1 + l.missed))
  const paid = Math.min(free, due)
  if (paid > 0)
    for (const g of groups) {
      const surplus = Math.max(0, g.savings - 2 * g.spent)
      g.savings -= (surplus * paid) / free
      g.capitalIncome =
        (g.capitalIncome ?? 0) - (surplus * Math.min(interest, paid)) / free
    }
  l.balance -= Math.max(0, paid - interest)
  bank.cash += paid
  l.missed = paid + 1e-9 < due ? l.missed + 1 : 0
  return l.missed < 4
}

// One quarterly payment on an operating business loan. Neither a deferral
// nor a refinance transfers new cash or recognizes future profits as assets.
function serviceFirm(x: Business, l: Loan, bank: Bank) {
  const term = l.term ?? (l.bridge ? 4 : 16)
  const interest = l.balance * l.rate * quarter
  const instalment = l.principal / term
  const overdue = l.overdue ?? instalment * l.missed
  const due = Math.min(l.balance, instalment + overdue)
  // The monthly close has already deducted disbursed wages from reserves.
  const unpaid = Math.max(0, (x.payroll ?? 0) - (x.disbursed ?? 0))
  const protectedCash = unpaid + (x.customerFunds ?? 0) + (x.merchantDue ?? 0)
  const liquid = x.arrears ? 0 : Math.max(0, x.reserves - protectedCash)
  const buffer = (x.capacity ?? 0) * 0.12
  // Normally preserve the operating buffer. Release half for debt service
  // and review all unencumbered cash before declaring a loss.
  const free = Math.min(liquid, Math.max(0, x.reserves - buffer * 0.5))
  const available = l.missed >= 3 ? liquid : free
  const paid = Math.min(available, interest)
  const principal = Math.min(available - paid, due)
  x.reserves -= paid + principal
  bank.cash += paid + principal
  l.balance -= principal
  l.overdue = Math.max(0, due - principal)
  if (paid + 1e-9 >= interest && l.overdue <= 1e-9) {
    l.missed = 0
    l.overdue = 0
  } else {
    const earnings = Math.min(x.profit, x.earningsTrend ?? x.profit)
    const viable =
      !x.arrears && !x.badDebt && earnings > 0 && paid + 1e-9 >= interest
    if (viable && !l.graceUsed && !l.missed) {
      // Move the unpaid instalment to the end of the schedule once.
      l.graceUsed = true
      l.overdue = 0
    } else if (
      viable &&
      !l.refinanced &&
      3 * earnings >= interest + l.balance / (term + 4)
    ) {
      // Re-amortize only remaining principal, retaining the contract rate.
      l.principal = l.balance
      l.term = term + 4
      l.refinanced = true
      l.graceUsed = true
      l.overdue = 0
      l.missed = 0
    } else l.missed++
  }
  // Shareholders still receive only cash above the full operating buffer.
  return x.arrears
    ? 0
    : Math.max(0, x.reserves - Math.max(buffer, protectedCash))
}

// A company can borrow directly, for a branch or for a specific operator.
// These contracts have one borrower and share the bank's exposure limit.
function companyLoans(bank: Bank, id: string) {
  const index = loanIndex(bank)
  return index ? index.companies.get(id) ?? noLoans : bank.book
}

function companyRoom(f: Faction, c: Company) {
  const bank = f.bank!
  let exposure = 0
  for (const l of companyLoans(bank, c.id))
    if (
      l.company === c.id ||
      l.branch?.owner === c.id ||
      l.operator?.owner === c.id
    )
      exposure += l.balance
  return Math.max(0, Math.min(lendingRoom(f), 0.25 * bank.equity - exposure))
}

// Only the outlet's demonstrated cash flow can service a local loan.
// Charge the vendor directly. The loan never enters headquarters' cash.
export function equipmentCredit(w: World, c: Company, r: BranchRight) {
  const b = w.bases[r.base],
    f = w.factions[b.ownerId],
    bank = f?.bank
  if (
    !bank ||
    bank.crisis ||
    f.mergedInto ||
    c.closed ||
    c.overdue ||
    c.defaulted ||
    w.companies?.[c.id] !== c ||
    !c.branches.includes(r) ||
    b.plots?.[r.name]?.lots.some((l) => l.owner === c.id && l.operating) ||
    r.losses ||
    r.finance ||
    r.defaulted
  )
    return 0
  return Math.min(companyRoom(f, c), 6 * (r.remitted ?? 0))
}
export function drawEquipment(
  w: World,
  c: Company,
  r: BranchRight,
  amount: number,
) {
  if (!(amount > 0 && amount <= equipmentCredit(w, c, r))) return false
  const b = w.bases[r.base],
    f = w.factions[b.ownerId],
    bank = f.bank!
  const loan = newLoan('支店 ' + c.id + ' ' + r.name, b.id, amount, bank.rate, {
    branch: { owner: c.id, activity: r.name },
    term: 16,
  })
  lend(f, amount)
  bank.book.push(loan)
  r.finance = {
    lender: f.id,
    balance: amount,
    next: amount / 16 + amount * loan.rate * quarter,
    held: 0,
    missed: 0,
  }
  return true
}

// Headquarters borrows in its own country. The bank has no recourse
// to the workshop's payroll, other operators or customer advances.
export function companyCredit(w: World, c: import('./companies').Company) {
  const f = w.factions[c.country]
  if (
    !f?.bank ||
    f.mergedInto ||
    f.bank.crisis ||
    c.closed ||
    c.debt ||
    c.defaulted ||
    c.branches.some((r) => r.losses)
  )
    return 0
  return Math.max(
    0,
    Math.min(companyRoom(f, c), c.capital * 0.5, (c.lastIncome ?? 0) * 6),
  )
}
export function drawCompany(
  w: World,
  c: import('./companies').Company,
  amount: number,
) {
  if (
    !(amount > 0 && amount <= companyCredit(w, c)) ||
    w.companies?.[c.id] !== c
  )
    return false
  const f = w.factions[c.country],
    bank = f.bank!
  lend(f, amount)
  bank.book.push(newLoan('本社 ' + c.id, w.bases[c.home].id, amount, bank.rate, {
    company: c.id,
    term: 12,
  }))
  c.cash += amount
  c.debt = amount
  c.drawn = (c.drawn ?? 0) + amount
  return true
}
function serviceCompany(w: World, bank: Bank, l: Loan) {
  const c = w.companies?.[l.company!]
  if (!c) {
    bank.writeOff += l.balance
    l.balance = 0
    return
  }
  const interest = c.closed ? 0 : l.balance * l.rate * quarter
  const due = c.closed
    ? l.balance
    : Math.min(l.balance, l.principal / l.term! + (l.overdue ?? 0))
  const charge = Math.min(c.cash, interest)
  const repaid = Math.min(due, c.cash - charge)
  c.cash -= charge + repaid
  bank.cash += charge + repaid
  l.balance -= repaid
  l.overdue = due - repaid
  l.missed = l.overdue > 1e-9 || charge + 1e-9 < interest ? l.missed + 1 : 0
  c.interest = (c.interest ?? 0) + charge
  if ((c.closed || l.missed >= 4) && l.balance > 0) {
    bank.writeOff += l.balance
    c.defaulted = l.balance
    l.balance = l.overdue = 0
  }
  c.debt = l.balance
  c.overdue = l.overdue
}
function service(
  w: World,
  f: Faction,
  plan: () => ReturnType<typeof paymentPlan>,
  accounts: Map<string, Set<string>>,
  payments?: ReturnType<typeof prepareRepayments>,
) {
  const bank = f.bank!
  const capital = bank.equity
  const sites = baseIndex(w).byId
  let count = 0
  // A retained contract blocks expansion at the site even if its original
  // bank no longer governs that site. Build the all-bank view as we compact.
  function retain(l: Loan) {
    bank.book[count++] = l
    let set = accounts.get(l.base)
    if (!set) accounts.set(l.base, (set = new Set()))
    set.add(l.name)
  }
  bank.loans = 0
  for (const l of bank.book) {
    l.age++
    if (l.operator || l.branch || l.company) {
      if (l.operator) serviceOperator(w, bank, l, payments)
      else if (l.branch) collectBranch(w, bank, l, quarter, payments)
      else if (payments) payments.company(l, bank)
      else serviceCompany(w, bank, l)
      if (l.balance > 0) {
        bank.loans += l.balance
        retain(l)
      }
      continue
    }
    const b = sites.get(l.base)
    if (l.merchant !== undefined) {
      if (payments) payments.merchant(l, bank)
      else {
        let protectedBalance = l.merchant
        if (l.imports) {
          let keep = 0
          for (const draw of l.imports) {
            if (draw.due <= w.day) draw.late = true
            if (w.day >= draw.due + 270 || !b || b.status === 'abandoned') {
              if (b) b.merchantCredit = undefined
              bank.writeOff += draw.amount
              l.balance -= draw.amount
            } else {
              protectedBalance += draw.amount
              l.imports[keep++] = draw
            }
          }
          l.imports.length = keep
        }
        if (l.balance - protectedBalance > 1e-8) {
          if (++l.missed >= 4 || !b || b.status === 'abandoned') {
            if (b) b.merchantCredit = undefined
            bank.writeOff += l.balance - protectedBalance
            l.balance = protectedBalance
            l.missed = 0
          }
        } else l.missed = 0
      }
      if (l.balance > 0) {
        bank.loans += l.balance
        retain(l)
      }
      continue
    }
    if (l.home) {
      if (!(payments ? payments.mortgage(l, bank) : repayHomes(b, l, bank))) {
        const sale = auctionHomes(b, l.balance)
        bank.cash += sale
        bank.writeOff += l.balance - sale
      } else if (l.balance > 1e-9) {
        bank.loans += l.balance
        retain(l)
      }
      continue
    }
    const x = b?.businesses?.[l.name]
    if (l.cargo) {
      if (!collectCargo(b, x, l, bank, plan, payments)) {
        bank.writeOff += l.balance
        audit?.settle(l, l.balance, true)
      } else if (l.balance > 1e-9) {
        bank.loans += l.balance
        retain(l)
      }
      continue
    }
    // Repayment starts when the factory opens.
    if (
      b &&
      b.status !== 'abandoned' &&
      b.factoryProjects?.some((project) => project.name === l.name)
    ) {
      bank.loans += l.balance
      retain(l)
      continue
    }
    if (!b || !x || b.status === 'abandoned' || x.state === '閉鎖') {
      bank.writeOff += l.balance
      continue
    }
    const surplus = payments
      ? payments.firm(x, l, bank)
      : serviceFirm(x, l, bank)
    if (l.missed >= 4) {
      bank.writeOff += l.balance
      if (l.pit && x.pit) {
        const left = Math.max(0, 1 - l.balance / Math.max(1e-9, x.pit.value))
        if (x.pit.pooled && b) {
          x.expansion = Math.max(
            0,
            (x.expansion ?? 0) - pitShare(b, x) * (1 - left),
          )
          const c = x.capital
          if (c) {
            const total = c.structure + c.machines + c.digital + c.transport
            const ratio = total
              ? Math.max(0, 1 - (x.pit.value * (1 - left)) / total)
              : 0
            c.structure *= ratio
            c.machines *= ratio
            c.digital *= ratio
            c.transport *= ratio
          }
        }
        x.pit.units *= left
        x.pit.value *= left
      }
      l.balance = 0
      if (!l.bridge && !l.pit)
        x.expansion = Math.max(
          b && x.pit?.pooled ? Math.min(x.expansion ?? 0, pitShare(b, x)) : 0,
          (x.expansion ?? 0) - extension,
        )
      x.reason = l.bridge ? '運転資金の返済不能' : '返済不能で増設設備を償却'
      continue
    }
    bank.loans += l.balance
    // Household participation receives a finite profit share, never
    // guaranteed redemption. It is outside the domestic bank balance sheet.
    if (l.foreign && l.stake > 0) {
      const owner = successor(w, l.foreign)
      if (
        !x.arrears &&
        !w.wars.some(
          (r) =>
            (r.attacker === owner.id && r.defender === b.ownerId) ||
            (r.defender === owner.id && r.attacker === b.ownerId),
        ) &&
        (owner.id === b.ownerId ||
          (w.relations[relationKey(owner.id, b.ownerId)] ?? 0) >= 0)
      ) {
        const amount = Math.min(
          surplus,
          l.stake * 0.09,
          Math.max(0, x.profit) * 0.025,
        )
        const distributed = payParticipants(sites, owner, l, amount)
        x.reserves -= distributed
        owner.bank!.returns += distributed
      }
      if (l.age >= 20) l.stake = 0
      else if (owner.id !== b.ownerId) owner.bank!.foreign += l.stake
    }
    if (l.balance > 0 || l.stake > 0) retain(l)
  }
  if (count !== bank.book.length) {
    branches?.delete(bank.book)
    bank.book.length = count
  }
  if (payments) return
  const assets = bank.cash + bank.loans
  // Loss waterfall: shareholder equity first, then institutions, then
  // uninsured deposits.
  bank.deposits = Math.min(bank.deposits, assets)
  bank.funding = Math.min(bank.funding ?? 0, assets - bank.deposits)
  bank.equity = assets - bank.deposits - bank.funding
  // A loss matters by how much of the bank's own capital it destroys. One
  // failed borrower in a small book is not a national credit crisis.
  const losses = bank.writeOff
    ? Math.min(1, bank.writeOff / Math.max(1e-9, capital))
    : 0
  const distressed =
    assets > 0 ? Math.max(0, 1 - bank.equity / (assets * 0.1)) : 0
  bank.stress = clamp(bank.stress * 0.78 + losses + distressed * 0.22, 1)
  const crisis = bank.stress > (bank.crisis ? 0.22 : 0.6)
  transition(w, f, crisis)
  refinance(f)
  bank.rate = clamp(
    (f.budget?.finance?.rate ?? 0.02) + 0.024 + bank.stress * 0.15,
    0.3,
    0.015,
  )
}
function transition(w: World, f: Faction, crisis: boolean) {
  const bank = f.bank!
  if (crisis !== bank.crisis && !f.mergedInto)
    record(
      w,
      crisis ? 'crisis' : 'development',
      f.name +
        (crisis
          ? 'で貸倒れが広がり銀行が融資を制限'
          : 'の銀行が信用収縮から回復'),
      [f.id],
    )
  bank.crisis = crisis
}
function successor(w: World, id: string) {
  let f = w.factions[id]
  while (f.mergedInto) f = w.factions[f.mergedInto]
  return f
}

// During a contraction only operating loans backed by demonstrated
// earnings and recent sales qualify. Investment and mortgages stay frozen.
function crisisLimit(bank: Bank, b: Base, name: string, x: Business) {
  if (
    localLoans(bank, b.id).some(
      (l) => l.base === b.id && l.name === name && l.missed > 0,
    )
  )
    return 0
  if (
    x.badDebt ||
    x.arrears ||
    x.losses ||
    !(x.profit > 0) ||
    !(x.earningsTrend && x.earningsTrend > 0)
  )
    return 0
  return (
    Math.min(x.turnoverTrend ?? 0, 3 * x.earningsTrend, bank.equity * 0.25) *
    (1 - bank.stress)
  )
}

function splitGoods(b: Base, name: string) {
  const p = b.plots?.[name]
  return p && p.item >= 0 && (p.lots.length > 1 || !!p.lots[0].operating)
}

// Once rights are split, the general working-capital line belongs to the
// operator. Secured invoices and old debts stay on their original ledgers.
export function fundOperators(w: World) {
  const live = wasm?.world
  const shops: OperatingShop[] = []
  const visited = new Set<object>()
  for (const id in w.companies) {
    const company = w.companies[id]
    if (company.closed) continue
    for (const r of company.branches) {
      const b = w.bases[r.base],
        name = r.name,
        p = b?.plots?.[name]
      if (
        !p ||
        p.item < 0 ||
        p.lots.length < 2 ||
        b.blockade ||
        b.unmanned ||
        b.status === 'abandoned'
      )
        continue
      if (visited.has(p)) continue
      const x = b.businesses?.[name],
        f = w.factions[b.ownerId],
        bank = f?.bank
      if (
        !bank ||
        f.mergedInto ||
        bank.crisis ||
        !x ||
        x.state === '閉鎖' ||
        x.subsidy ||
        p.sharedBridge
      )
        continue
      visited.add(p)
      if (live) {
        shops.push({ b, x, p, name })
        continue
      }
      syncEmployers(p, x)
      for (const l of p.lots) {
        const c = w.companies[l.owner]
        if (l.owner && (!c || c.closed || c.defaulted || c.overdue)) continue
        const gap = operatingGap(p, l)
        if (!(gap > 1e-9)) continue
        const paid = Math.min(
          gap,
          (c ? companyRoom(f, c) : firmLimit(f)) * (1 - bank.stress),
        )
        if (!(paid > 1e-9)) continue
        lend(f, paid)
        bank.book.push(newLoan(
          '運転 ' + (l.owner || '組合') + ' ' + name,
          b.id,
          paid,
          bank.rate + 0.02,
          { operator: { owner: l.owner, activity: name }, term: 4 },
        ))
        postCash(x, paid, l)
        l.operating = { lender: f.id, balance: paid, missed: 0 }
        l.employer!.advanced = paid
      }
    }
  }
  if (live) fundWorkplaces(live, w, shops)
}

function bridgePayroll(
  b: Base,
  f: Faction,
  name: string,
  x: Business,
  claim: number,
) {
  const bank = f.bank
  if (
    !bank ||
    splitGoods(b, name) ||
    b.blockade ||
    !x.revenue ||
    x.revenue < 0.72 * (x.cost ?? 0)
  )
    return
  const amount = Math.min(
    claim,
    0.4 * x.revenue,
    firmLimit(f),
    bank.crisis ? crisisLimit(bank, b, name, x) : Infinity,
  )
  if (
    amount < 0.5 * claim ||
    localLoans(bank, b.id).some(
      (l) => !l.cargo && !l.pit && l.base === b.id && l.name === name,
    )
  )
    return
  postBridge(b, f, name, x, amount)
}

function postBridge(b: Base, f: Faction, name: string, x: Business, amount: number) {
  const bank = f.bank!
  lend(f, amount)
  x.reserves += amount
  bank.book.push(newLoan(name, b.id, amount, bank.rate + 0.02, { bridge: true }))
  x.reason = x.arrears
    ? '未払給与のため運転資金を調達'
    : '在庫増による給与不足を融資で補填'
}

// Snapshot both checks in one pass. A cargo or pit loan can be delinquent
// without being the ordinary working-capital line of this workplace.
export function inventoryDebt(bank: Bank, b: Base, name: string) {
  let missed = false
  let ordinary = false
  for (const l of localLoans(bank, b.id)) {
    if (l.base !== b.id || l.name !== name) continue
    if (l.missed > 0) missed = true
    if (!l.cargo && !l.pit) ordinary = true
  }
  return { missed, ordinary, split: !!splitGoods(b, name) }
}

// A zero quote is a checked refusal. An absent quote requests a fresh review.
export type InventoryForecast = (
  site: Base, f: Faction, name: string, shop: Business,
) => number | undefined

// Goods already produced can tie up the wages of an otherwise profitable
// shift. Use the same credit check before the closing as for overdue wages.
export function coverInventoryPayroll(b: Base, f: Faction, forecast?: InventoryForecast) {
  if (!f.bank || b.unmanned || b.blockade) return
  const shops = workplaces(b.businesses)
  for (let j = 0; j < shops.length; j++) {
    const { name, shop: x } = shops[j]
    if (name === '商社') continue // Uses the port cash account and purchase loan.
    if (
      !x.payroll ||
      x.arrears ||
      x.state === '閉鎖' ||
      !(x.profit > 0) ||
      !(x.stockChange && x.stockChange > 0)
    )
      continue
    if (forecast) {
      const site = borrower(b, name)
      const amount = forecast(site, f, name, x)
      if (amount !== undefined) {
        if (amount > 0) postBridge(site, f, name, x, amount)
        continue
      }
    }
    const need =
      x.stockChange -
      x.reserves -
      (x.profit - corporateTax(x.profit)) -
      (x.subsidy ?? 0)
    if (need > 0)
      bridgePayroll(borrower(b, name), f, name, x, Math.min(need, x.payroll))
  }
}

// Working-capital credit has a shorter term than equipment finance. After a
// year of wage defaults unsecured claims face liquidation or reorganisation.
export function workout(w: World, b: Base) {
  if (b.status === 'abandoned') return
  const f = w.factions[b.ownerId]
  const shops = workplaces(b.businesses)
  for (let j = 0; j < shops.length; j++) {
    const { name, shop: x } = shops[j]
    if (x.state === '閉鎖') {
      if (x.arrears) dischargeWages(b, x)
      if (
        name === '商社' ||
        x.turnaround?.kind === '破産清算' ||
        (name === b.facilities[3]?.type && (farmTrial(b) ?? 0) > 0)
      )
        reviewBusiness(w, b, name, x)
      continue
    }
    if (x.liquidationDeferred !== undefined && !x.arrears && !x.losses)
      x.liquidationDeferred = undefined
    if (x.arrears) {
      const age = x.delinquent ?? 0
      if (age < 12) {
        if (age && name !== '商社') bridgePayroll(b, f, name, x, x.arrears)
        continue
      }
    } else if (x.losses < 24 || x.reserves > 0) continue
    reviewBusiness(w, b, name, x)
  }
}

function proposal(w: World, b: Base, funded: Set<string>) {
  const f = w.factions[b.ownerId],
    bank = f.bank!,
    p = b.plant
  if (
    !p ||
    !b.businesses ||
    b.unmanned ||
    b.blockade ||
    b.damage > 0.1 ||
    !b.population ||
    bank.crisis ||
    b.status === 'evacuating' ||
    b.status === 'declining' ||
    (b.maintenancePaid ?? 1) < 1
  )
    return
  const room = firmLimit(f) * (1 - bank.stress)
  if (room <= 0) return
  let target = '',
    shortfall = 0,
    best = 0,
    amount = 0
  const shops = workplaces(b.businesses)
  for (let j = 0; j < shops.length; j++) {
    const { name, shop: x } = shops[j]
    if (name === '商社') continue // Uses the port cash account and purchase loan.
    if (
      !x ||
      x.state === '閉鎖' ||
      x.state === '休止' ||
      x.rate < 0.65 ||
      x.arrears ||
      !x.capacity ||
      funded.has(name)
    )
      continue
    // An isolated bad month need not cancel a viable project.
    const expected =
      0.4 * x.profit + 0.6 * (x.earningsTrend ?? x.profit) - (x.subsidy ?? 0)
    if (expected <= 0) continue
    const growth = clamp(
      (x.revenue ?? 0) / Math.max(1e-9, x.turnoverTrend ?? x.revenue ?? 0) - 1,
      1,
    )
    const cost = x.capacity * (0.1875 + 0.125 * (x.expansion ?? 0))
    const principal = cost * 0.45
    if (room < principal) continue
    const gap = Math.max(0, cost * 0.55 + 0.2 * x.capacity - x.reserves)
    if (gap > cost * 0.2 || p.stock[material] < cost / p.price[material])
      continue

    const market = b.serviceMarket?.[name as Service]
    const office = name === 'オフィス' ? b.businessOffice : undefined
    if (market || office) {
      const unmet = market
        ? Math.max(0, market.orders - market.served) * market.price +
          Math.min(
            0.15 * (x.revenue ?? 0),
            (market.clients?.inquiries ?? 0) * 0.25 +
              (market.exports ?? 0) * 0.1,
          )
        : Math.max(0, office!.demand - office!.purchases) +
          0.1 * office!.exports
      const score =
        (Math.min(unmet, 0.04 * expected) * YEAR) / 30 / cost -
        bank.rate -
        0.06 +
        growth * 0.12 -
        b.unrest / 500
      if (score > best) {
        best = score
        target = name
        shortfall = gap
        amount = cost
      }
      continue
    }
    const items = shops[j].items
    for (let k = 0; k < items.length; k++) {
      const i = items[k]
      if (!p.made[i] || p.target[i] <= 0) continue
      const shortage = clamp(1 - p.stock[i] / p.target[i], 1)
      const margin = p.price[i] - (p.productionCost?.[i] ?? p.price[i])
      // Real foreign sales, inbound freight and forward orders reveal which
      // local lines can displace expensive imports or earn export margins.
      const scale = Math.max(1e-6, p.price[i] * p.made[i])
      const exportShare = clamp(
        ((b.accounts?.outgoing[i] ?? 0) * 30) / YEAR / scale,
        1,
      )
      const substitution = clamp(
        ((b.accounts?.incoming[i] ?? 0) * 30) / YEAR / scale,
        1,
      )
      const backlog = clamp((p.forecast?.[i] ?? 0) / p.made[i] - 1, 1)
      const utilization = clamp(
        shortage +
          0.5 * exportShare +
          0.35 * substitution +
          0.3 * growth +
          0.5 * backlog,
        1,
      )
      const score =
        (utilization * Math.min(expected, margin * p.made[i]) * 0.04 * YEAR) /
          30 /
          cost -
        bank.rate -
        0.03 -
        b.unrest / 500
      if (score > best) {
        best = score
        target = name
        shortfall = gap
        amount = cost
      }
    }
  }
  if (!target) return
  const x = b.businesses[target]
  const expected =
    0.4 * x.profit + 0.6 * (x.earningsTrend ?? x.profit) - (x.subsidy ?? 0)
  // Participation expires after twenty quarters without principal repayment.
  // A household can earn at most 9% of its stake or 2.5% of profit per quarter.
  const payout = Math.min(0.09, (0.025 * expected) / (0.2 * amount))
  const yieldRate = Math.min(
    best,
    (payout - 1 / 20) / quarter - bank.rate - b.unrest / 500,
  )
  return { b, f, target, amount, shortfall, funded, yieldRate }
}

export type Proposal = NonNullable<ReturnType<typeof proposal>>

function commitExpansion(w: World, project: Proposal, sponsor?: Saver) {
  const { b, f, target, amount, shortfall, funded } = project
  const x = b.businesses![target],
    bank = f.bank!
  const principal = amount * 0.45
  // Other sites may have drawn on the same bank since the offer.
  if (firmLimit(f) * (1 - bank.stress) < principal) return false
  if (!sponsor && shortfall > 0) {
    const liquid = Math.max(0, bank.cash - 0.22 * bank.deposits)
    const available = idleFunds(f) - Math.max(0, principal - liquid)
    if (shortfall > projectShare * Math.max(0, available)) return false
  }
  if (!takeMaterial(b, amount / b.plant!.price[material])) return false
  const foreign = sponsor && w.bases[sponsor.site].ownerId
  let stake = 0
  let participants: Loan['participants']
  if (sponsor && foreign) {
    stake = amount * 0.2
    participants = subscribeHouseholds(sponsor, stake)
    if (foreign !== f.id) w.factions[foreign].bank!.foreign += stake
  }
  lend(f, principal)
  bank.investment += amount
  const expansionLoan = newLoan(target, b.id, principal, bank.rate, {})
  expansionLoan.foreign = foreign
  expansionLoan.site = sponsor?.site
  expansionLoan.participants = participants
  expansionLoan.group = sponsor?.index
  expansionLoan.stake = stake
  bank.book.push(expansionLoan)
  funded.add(target)
  // A household sponsor already covers the entire eligible shortfall.
  if (!foreign && shortfall > 0) {
    const sale = subscribe(w, f, shortfall, x.outside)
    x.outside = sale.held
    stake = sale.paid
  }
  invest(x, amount - stake - principal)
  install(
    b,
    x,
    amount,
    extension,
    target === 'オフィス' || !!b.serviceMarket?.[target as Service],
  )
  x.reason = foreign
    ? foreign === f.id
      ? '国内家計の出資と銀行融資で増設'
      : '海外出資と銀行融資で増設'
    : stake
      ? '機関投資家の出資と銀行融資で増設'
      : '内部留保と銀行融資で増設'
  return true
}

// Additional draws reprice the existing principal. Only the first draw
// needs a loan record, even when several cargoes use this line in one month.
function draw(
  f: Faction, old: Loan | undefined, name: string, base: string,
  amount: number, terms: Parameters<typeof newLoan>[4],
) {
  const bank = f.bank!
  const rate = bank.rate
  if (!old) {
    const fresh = newLoan(name, base, amount, rate, terms)
    lend(f, amount)
    bank.book.push(fresh)
    return fresh
  }
  const term = terms.term
  if (wasm?.world) {
    const r = wasm.world.run(
      11,
      [
        bank.cash,
        bank.deposits,
        bank.loans,
        bank.funding ?? 0,
        idleFunds(f),
        amount,
        old.rate,
        old.balance,
        old.term ?? 16,
        rate,
        term ?? 0,
      ],
      8,
    )
    applyFunding(f, r)
    old.rate = r[6]
    old.balance = r[4]
    if (term) old.term = r[7]
    old.principal = r[5]
    return old
  }
  lend(f, amount)
  old.rate =
    (old.rate * old.balance + rate * amount) /
    (old.balance + amount)
  old.balance += amount
  if (term) old.term = Math.max(old.term ?? 16, term)
  old.principal = old.balance
  return old
}

// Quote a three-year working-capital loan. The caller assembles the
// remaining equity before drawing it and credits the borrower only once.
export function recoveryLoan(
  w: World,
  b: Base,
  name: string,
  wanted: number,
  expected: number,
): { paid: number; commit: () => void } {
  const f = w.factions[b.ownerId]
  const bank = f?.bank
  const decline = { paid: 0, commit() {} }
  if (
    !bank ||
    bank.crisis ||
    f.mergedInto ||
    !b.businesses?.[name] ||
    b.blockade ||
    b.damage >= 0.65 ||
    b.status === 'abandoned' ||
    b.unmanned ||
    !b.population ||
    !Number.isFinite(wanted) ||
    !Number.isFinite(expected) ||
    wanted <= 0 ||
    expected <= 0
  )
    return decline

  let exposure = 0
  let available = 3 * (expected - corporateTax(expected))
  for (const l of localLoans(bank, b.id)) {
    if (l.base !== b.id || l.name !== name || !l.balance) continue
    if (l.bridge || l.missed || l.overdue) return decline
    exposure += l.balance
    available -= l.balance * l.rate * quarter
    // Cargo is repaid on delivery, not out of quarterly earnings.
    if (!l.cargo) available -= Math.min(l.balance, l.principal / (l.term ?? 16))
  }
  const term = 12
  const rate = bank.rate + 0.02
  const paid = Math.min(
    wanted,
    lendingRoom(f) * (1 - bank.stress),
    0.25 * bank.equity - exposure,
    available / (1 / term + rate * quarter),
  )
  if (!(paid > 1e-9)) return decline
  let drawn = false
  return {
    paid,
    commit() {
      if (drawn) return
      // Two proposals may have been quoted against the same bank balance.
      if (
        w.factions[b.ownerId] !== f ||
        f.bank !== bank ||
        bank.rate + 0.02 !== rate ||
        recoveryLoan(w, b, name, wanted, expected).paid < paid
      )
        throw new Error('再生融資の実行前に与信条件が変わりました')
      drawn = true
      lend(f, paid)
      bank.book.push(newLoan(name, b.id, paid, rate, { bridge: true, term }))
    },
  }
}

// Scratch for one synchronous, non-reentrant ground settlement. Never
// retain a credit approval across offers or attach it to a saved order.
export type ImportCheck = {
  // Present only on an order book row. During a single market the
  // loan book only appends. Keep a reference to the actual loan, never
  // a copy of its balance or the amount it could finance.
  line?: { book?: Loan[]; loan?: Loan }
  borrower?: Base
  bank?: Bank
  loan?: Loan
  room?: number
  cash?: number
  loans?: number
}

// One revolving line per port. A voyage falling due cannot call another
// voyage's principal. Only unpaid amounts after arrival age into default.
export function purchaseRoom(f: Faction, b: Base, importing = false, check?: ImportCheck) {
  if (check) check.borrower = undefined
  const bank = f.bank
  if (!bank || b.blockade) return 0
  if (wasm?.world) return quote(wasm.world, f, b, importing ? 2 : 1)[0]
  const line = branches && check?.line
  let loan = line && line.book === bank.book ? line.loan : undefined
  if (!loan || loan.base !== b.id) {
    loan = merchantLoan(bank, b.id)
    if (line) {
      line.book = bank.book
      line.loan = loan
    }
  }
  const room = purchaseLimit(f, b, bank, loan, importing)
  if (check && importing && room > 0) {
    check.borrower = b
    check.bank = bank
    check.loan = loan
    check.room = room
    check.cash = bank.cash
    check.loans = bank.loans
  }
  return room
}

function purchaseLimit(
  f: Faction,
  b: Base,
  bank: Bank,
  old: Loan | undefined,
  importing: boolean,
) {
  if (old?.missed || old?.imports?.[0]?.late) return 0
  const credit = b.merchantCredit
  let cap = bank.equity * 0.25
  const balance = old?.balance ?? 0
  if (balance >= cap) return 0
  // Allow a small starter line. Beyond that require turnover to cover
  // outstanding imports over the quarter following delivery.
  if (importing && b.office?.last) {
    const sales = Math.max(0, b.office.last.sales)
    const outstanding = old ? importBalance(old) : 0
    cap = Math.min(
      cap,
      balance - outstanding + Math.max(cap * 0.02, 1.5 * sales),
    )
  }
  if (bank.crisis) {
    if (
      !credit ||
      credit.owner !== b.ownerId ||
      (old && old.balance - old.merchant! > 1e-8)
    )
      return 0
    cap = Math.min(cap, credit.repaid) * (1 - bank.stress)
  }
  if (balance >= cap) return 0
  return Math.max(0, Math.min(lendingRoom(f) * (1 - bank.stress), cap - balance))
}

// Ore purchases accept partial funding. Nothing else can spend the bank's
// cash between the quote and the draw, so look up the contract only once.
export function drawForExport(f: Faction, b: Base, requested: number) {
  const bank = f.bank
  if (!(requested > 0) || !bank || b.blockade) return 0
  if (wasm?.world) {
    const amount = Math.min(requested, purchaseRoom(f, b))
    return financePurchase(f, b, amount) ? amount : undefined
  }
  const old = merchantLoan(bank, b.id)
  const amount = Math.min(requested, purchaseLimit(f, b, bank, old, false))
  if (amount > 0) {
    lend(f, amount)
    postPurchase(bank, b, old, amount)
  }
  return amount
}

// A deficit consumes the same credit as the purchase. Refinance larger
// gaps only against collections or recent turnover at the borrowing port.
export function refinanceRoom(b: Base, net: number, room: number) {
  if (net >= 0) return room
  const repaid =
    b.merchantCredit?.owner === b.ownerId ? b.merchantCredit.repaid : 0
  const sales = Math.max(0, b.office?.last?.sales ?? 0)
  return -net <= Math.max(room * 0.01, repaid, sales) ? room : 0
}

export function financePurchase(
  f: Faction,
  b: Base,
  amount: number,
  importDue?: number,
  confirm?: () => boolean,
  priorNet = 0,
  check?: ImportCheck,
) {
  if (!(amount > 0)) return true
  const bank = f.bank
  if (!bank || b.blockade) return false
  if (wasm?.world) {
    if (priorNet < 0) {
      const room = purchaseRoom(f, b, importDue !== undefined)
      if (amount > refinanceRoom(b, priorNet, room)) return false
    }
    return reservePurchase(wasm.world, f, b, amount, importDue, confirm)
  }
  // The auction can draw directly from the limit it has just priced.
  // Never carry that shortcut over to a reciprocal or unrelated purchase.
  const immediate =
    check && check.borrower === b && check.bank === bank &&
    check.cash === bank.cash && check.loans === bank.loans &&
    check.room !== undefined && importDue !== undefined && !confirm
      ? check
      : undefined
  const old = immediate ? immediate.loan : merchantLoan(bank, b.id)
  const room = immediate?.room ?? purchaseLimit(f, b, bank, old, importDue !== undefined)
  if (check) check.borrower = undefined
  if (amount > room || (priorNet < 0 && amount > refinanceRoom(b, priorNet, room)))
    return false
  // Reserve liquidity before the counterparty draws from a possibly shared
  // bank. A declined second leg must leave neither a loan nor new funding.
  if (confirm) {
    const { cash, loans, funding } = bank
    const fund = pool(f)
    const before = fund?.cash
    lend(f, amount)
    if (!confirm()) {
      Object.assign(bank, { cash, loans, funding })
      if (fund && before !== undefined) fund.cash = before
      return false
    }
  } else lend(f, amount)
  return postPurchase(bank, b, old, amount, importDue)
}

function postPurchase(
  bank: Bank,
  b: Base,
  old: Loan | undefined,
  amount: number,
  importDue?: number,
) {
  const loan = old ?? newLoan('港の商社', b.id, amount, bank.rate, { merchant: 0 })
  if (old) {
    loan.balance += amount
    loan.principal += amount
  } else bank.book.push(loan)
  if (importDue === undefined)
    loan.merchant! += amount
  else {
    const draws = (loan.imports ??= [])
    // A late space shipment can follow an immediate surface order. Merge
    // into the first matching maturity and keep the repayment order intact.
    let i = 0
    while (i < draws.length && draws[i].due < importDue) i++
    const due = draws[i]
    if (due?.due === importDue) due.amount += amount
    else draws.splice(i, 0, { due: importDue, amount })
  }
  return true
}

export function collectPurchase(
  b: Base,
  bank: Bank,
  principal = 0,
  interest = 0,
  receipt = 0,
) {
  const loan = merchantLoan(bank, b.id)
  if (!loan) return
  if (wasm?.world)
    return collectMerchant(wasm.world, b, bank, loan, principal, interest, receipt)
  applyReceipt(b, bank, loan, principal, interest, receipt)
}

function importBalance(loan: Loan) {
  let total = 0
  if (loan.imports) for (const draw of loan.imports) total += draw.amount
  return total
}

function applyReceipt(
  b: Base,
  bank: Bank,
  loan: Loan,
  principal: number,
  interest: number,
  receipt: number,
) {
  loan.merchant = Math.max(0, loan.merchant! - principal)
  const available = Math.max(0, receipt, b.merchants ?? 0)
  const paid = Math.min(available, Math.max(0, loan.balance - loan.merchant))
  const fee = Math.min(interest, available - paid)
  b.merchants = (b.merchants ?? 0) - paid - fee
  bank.cash += paid + fee
  bank.loans -= paid
  loan.balance -= paid
  if (loan.balance === 0) loan.imports = undefined
  if (loan.imports?.length && paid > 0) {
    // Pay delivered export principal first, then earliest import maturity.
    let excess = loan.merchant + importBalance(loan) - loan.balance
    let settled = 0
    while (excess > 0 && settled < loan.imports.length) {
      const draw = loan.imports[settled]
      const used = Math.min(excess, draw.amount)
      draw.amount -= used
      excess -= used
      if (!draw.amount) settled++
    }
    if (settled) loan.imports.splice(0, settled)
  }
  if (paid > 0 && !loan.missed && loan.balance - loan.merchant <= 1e-8) {
    if (b.merchantCredit?.owner !== b.ownerId)
      b.merchantCredit = { owner: b.ownerId, repaid: 0 }
    b.merchantCredit.repaid += paid
  }
  // Only a delinquent loan can change status. Sum the actual remaining
  // maturities for that test, since subtracting payments rounds differently.
  if (loan.missed !== 0 && loan.balance - loan.merchant - importBalance(loan) <= 1e-8)
    loan.missed = 0
}

export function settlePurchaseLoan(
  w: World,
  b: Base,
  seller: string,
  draws: { borrowed: number; day: number; rate: number }[],
  receipt: number,
) {
  if (!draws.length) return
  const live = wasm?.world
  let principal = 0,
    interest = 0
  if (!live) {
    for (const draw of draws) {
      principal += draw.borrowed
      interest += (draw.borrowed * draw.rate * (w.day - draw.day)) / YEAR
    }
    if (!principal) return
  }
  // The original bank keeps its contracts until the next quarterly merger.
  // Use the contract found here for the receipt instead of searching again.
  let bank = w.factions[seller].bank
  let loan = bank && merchantLoan(bank, b.id)
  if (!loan) {
    const next = successor(w, seller).bank
    if (!next || next === bank) return
    bank = next
    loan = merchantLoan(next, b.id)
  }
  if (!bank || !loan) return
  if (live) collectMerchant(live, b, bank, loan, 0, 0, receipt, w.day, draws)
  else applyReceipt(b, bank, loan, principal, interest, receipt)
}

// What residents may still borrow. Interest and repayment together may take
// a tenth of their income.
export function homeCredit(b: Base, f: Faction) {
  const bank = f.bank
  if (!bank || bank.crisis) return 0
  const old = mortgage(bank, b.id)
  if (old?.missed) return 0
  let income = 0
  for (const g of b.households?.groups ?? [])
    income += Math.max(0, g.wages + g.support + g.benefits + g.dividends)
  const limit =
    (0.1 * income * YEAR) / 30 / (bank.rate + 1 / mortgageYears) -
    (old?.balance ?? 0)
  return Math.max(
    0,
    Math.min(
      limit,
      housingCredit(b, old?.balance ?? 0),
      lendingRoom(f) * (1 - bank.stress),
    ),
  )
}
export function borrowForHomes(b: Base, f: Faction, amount: number) {
  draw(f, mortgage(f.bank!, b.id), homeLoan, b.id, amount, { home: true })
}
// A firm that will run the finished work can borrow for it. A new factory
// has no record yet; it was only chosen because it should cover its costs.
export function projectCredit(
  b: Base,
  f: Faction,
  name: string,
  opening: boolean,
  quotedLimit?: number,
) {
  const bank = f.bank
  if (!bank || bank.crisis || b.unmanned || b.blockade) return 0
  const x = b.businesses?.[name]
  if (
    !opening &&
    (!x || x.state === '閉鎖' || x.arrears || !((x.earningsTrend ?? 0) > 0))
  )
    return 0
  const lines = projectLines(bank, b.id, name)
  let outstanding = 0
  if (Array.isArray(lines)) {
    for (const l of lines) {
      if (l.home || l.cargo || l.pit || l.base !== b.id || l.name !== name)
        continue
      if (l.bridge || l.missed) return 0
      outstanding += l.balance
    }
  } else if (lines) {
    if (lines.bridge || lines.missed) return 0
    outstanding = lines.balance
  }
  return Math.max(0, (quotedLimit ?? firmLimit(f) * (1 - bank.stress)) - outstanding)
}
const ownPit = (b: Base, name: string) => (l: Loan) =>
  !!l.pit && l.base === b.id && l.name === name
export function pitCredit(b: Base, f: Faction, name: string) {
  const bank = f.bank
  if (!bank || bank.crisis) return 0
  const old = localLoans(bank, b.id).find(ownPit(b, name))
  if (old?.missed) return 0
  return Math.max(0, firmLimit(f) * (1 - bank.stress) - (old?.balance ?? 0))
}
export function borrowForPit(
  b: Base,
  f: Faction,
  name: string,
  amount: number,
) {
  const old = localLoans(f.bank!, b.id).find(ownPit(b, name))
  draw(f, old, name, b.id, amount, { term: 40, pit: true })
}
export function borrowForProject(
  b: Base,
  f: Faction,
  name: string,
  amount: number,
  // Buildings and heavy equipment are financed over ten years.
  term: number | undefined = 40,
) {
  const lines = projectLines(f.bank!, b.id, name)
  const old = Array.isArray(lines)
    ? lines.find(
        (l) => !l.home && !l.cargo && !l.pit && l.base === b.id && l.name === name,
      )
    : lines
  draw(f, old, name, b.id, amount, { term })
}

// A buyer on another body pays when the ship arrives, months after the maker
// has paid its workers. Banks advance part of the invoice meanwhile. Called
// before each closing: receipts first bring the debt back to its cover, then
// a firm short of cash for wages and materials may draw what is still free.
// Goods in the port that merchants have ordered count too, at a lower rate.
const cargoTerms = { cargo: true }
const cargoCover = 0.7
const quayCover = 0.5
// One unsecured line per workplace, shared by all its products. Use only
// settled turnover, never the quoted value of a prospective shipment.
export function turnoverLimit(x: Business) {
  const monthly = x.turnoverTrend ?? 0
  if (
    !(monthly > 0) ||
    x.state === '閉鎖' ||
    x.badDebt ||
    x.losses >= 9 ||
    (x.delinquent ?? 0) >= 3
  )
    return 0
  const months = (x.earningsTrend ?? 0) > 0 && x.losses < 3 ? 3 : 1
  return (monthly * months) / (1 + (x.delinquent ?? 0))
}

// Only the portion of a confirmed order with all inputs already on site
// can earn the higher advance. The two tranches share a single credit line.
function orderCover(
  b: Base,
  i: number,
  order: Payment,
  stock: number,
  deposit: number,
  rate: number,
) {
  const p = b.plant!
  const price = Math.min(order.price, p.price[i])
  const open = Math.max(0, order.ordered - stock)
  const unpaid = Math.max(0, open * price - deposit)
  const base = 0.25 * unpaid
  if (
    !unpaid ||
    i < 15 ||
    !(
      price >
      (p.productionCost?.[i] ?? Infinity) * (1 + (rate * order.days) / YEAR)
    )
  )
    return base
  const { quantity: ready, inputs } = batchQuote(b, i, open)
  if (!(price > inputs)) return base
  // Replace the ordinary advance on the fundable portion. Deposits already
  // covering these materials are not a second source of collateral.
  const eligible = Math.max(0, ready * price - deposit)
  return (
    base +
    Math.max(
      0,
      Math.min(quayCover * eligible, ready * inputs - deposit) -
        0.25 * eligible,
    )
  )
}

const noCollateral = { limit: 0, available: 0 }
function collateral(
  b: Base,
  name: string,
  rate: number,
  port = payments?.get(b),
  site?: Workplace,
  items = site?.items ?? factoryItems(name),
) {
  const p = b.plant,
    held = b.enterpriseStock?.quantity
  let cover = 0
  let exporting = false
  let confirmed = false
  for (let k = 0; k < items.length; k++) {
    const i = items[k]
    if (!p) continue
    const receipt = port?.get(i)
    const atSea =
      payments || port ? (receipt?.afloat ?? 0) : (p.afloat?.[i] ?? 0)
    // Most local lines have no stock on the quay, invoice or order.
    if (!atSea && !receipt?.ordered && !(held?.[i] ?? 0)) continue
    const share = atSea ? cargoShare(b, i) : 0
    cover += cargoCover * atSea * share
    // A quoted monthly flow builds one cargo over several months. Firm
    // orders already specify the quantity included in the stock target.
    const orders = (b.supplyOrders?.[i] ?? 0) + exportStore(b, i)
    const stock = Math.max(0, Math.min(held?.[i] ?? 0, p.stock[i], orders))
    // The prepaid portion of an order cannot also secure a bank draw.
    const deposit = receipt?.deposit ?? 0
    const stocked = stock * p.price[i]
    cover += quayCover * Math.max(0, stocked - deposit)
    if (receipt?.ordered || (atSea > 0 && share)) confirmed = true
    if (stock > 0 || confirmed) exporting = true
    if (receipt?.ordered)
      cover += orderCover(
        b,
        i,
        receipt,
        stock,
        Math.max(0, deposit - stocked),
        rate,
      )
  }
  if (!exporting && cover === 0) return noCollateral
  const x = site?.shop ?? b.businesses?.[name]
  const line = exporting && x && !splitGoods(b, name) ? turnoverLimit(x) : 0
  const limit = cover + line
  if (confirmed || !line || !x) return { limit, available: limit }
  // An inquiry has no due date. Scale only new unsecured advances,
  // leaving existing principal and the quarterly default test unchanged.
  const wageMonths = (x.arrears ?? 0) / Math.max(1e-9, x.payroll ?? 0)
  return {
    limit,
    available:
      cover + Math.min(line, (x.turnoverTrend ?? 0) * 1.5) / (1 + wageMonths),
  }
}
// Draw before production against dated invoices and active supply agreements.
// Reassess the remaining gap each month, never add another full runway.
export function fundUntilPayment(b: Base, f: Faction) {
  const port = payments?.get(b),
    p = b.plant
  if (!port || !p || !f.bank || b.blockade || b.unmanned) return
  // Keep the port's invoice order: earlier draws consume the same bank.
  // Only resolve the supplier through the roster shared with production.
  const suppliers = factorySites(workplaces(b.businesses))
  for (const [i, row] of port) {
    if (i < firstPlant) continue
    const site = suppliers[i]
    if (!site) continue
    const { name, shop: x } = site
    if (
      !x.rate ||
      (x.state !== '稼働' && x.state !== '減産') ||
      b.enterpriseStock?.paid?.[i]
    )
      continue
    if (row.waiting ? !turnoverLimit(x) : !row.ordered && !cargoShare(b, i))
      continue
    let cost = 0
    const recipe = processRecipe(b, i)
    for (let j = 0; j < recipe.length; j++) {
      const part = recipe[j]
      cost += part[1] * p.price[part[0]]
    }
    const planned = Math.max(p.made[i], row.ordered)
    const periods = Math.max(1, Math.ceil(row.days / 30))
    advanceCargo(b, f, name, x, cost * planned, periods, site)
  }
}

function cargoLoan(bank: Bank, b: Base, name: string) {
  const index = loanIndex(bank)
  if (index) return index.sites.get(b.id)?.cargo?.get(name)
  for (const l of bank.book)
    if (l.cargo && !l.pit && l.base === b.id && l.name === name) return l
}

// The batch reads the same closing schedule and indexed loan objects as
// fundUntilPayment. Keep the book append-only while these references live.
export function cargoContext(w: World) {
  return {
    plan: payments ?? paymentPlan(w),
    audit,
    cargoLoan,
    splitGoods,
    delinquent(bank: Bank, b: Base, name: string) {
      return localLoans(bank, b.id).some(
        (l) => l.base === b.id && l.name === name && l.missed > 0,
      )
    },
  }
}

// Commit a verified monthly quote in the same order as advanceCargo.
// Keep loan registration, interest weighting and audit events in one book.
export function postCargoAdvance(
  b: Base, f: Faction, name: string, x: Business, old: Loan | undefined,
  paid: number, shortage: boolean, amount: number,
) {
  const bank = f.bank!
  let balance = old?.balance ?? 0
  if (old && paid > 0) {
    x.reserves -= paid
    old.balance = balance -= paid
    audit?.settle(old, paid, false)
    bank.cash += paid
    bank.loans -= paid
  }
  if (shortage) audit?.shortage(b, name)
  if (amount > 0) {
    const loan = draw(f, old, name, b.id, amount, cargoTerms)
    audit?.draw(loan, b, name, amount, payments?.get(b))
    x.reserves += amount
    balance += amount
  }
  x.advanced = balance > 1e-9 ? balance : undefined
}

export function advanceCargo(
  b: Base,
  f: Faction,
  name: string,
  x: Business,
  materials: number,
  periods = 1,
  site?: Workplace,
  items = site?.items ?? factoryItems(name),
) {
  const bank = f.bank
  if (!bank) return
  // With a closing plan there are only three sources of cover: goods
  // ashore, a scheduled payment, or a confirmed order. A local branch
  // with none and no advance cannot draw or repay anything. Read stock
  // after sales, and keep existing advances on the revaluation path.
  if (
    payments && !x.advanced && items.length === 1 &&
    !b.enterpriseStock?.quantity[items[0]] && !payments.get(b)?.has(items[0])
  ) return
  // A fully funded workshop with no running advance needs neither a
  // draw nor a repayment. Existing lines still revalue collateral even
  // if the shift can cover payroll and materials from cash.
  const bill = periods * ((x.payroll ?? 0) + materials) + (x.arrears ?? 0)
  const old = cargoLoan(bank, b, name)
  if (!old && x.advanced === undefined && bill <= Math.max(0, x.reserves)) return
  const port = payments?.get(b)
  const { limit, available } = collateral(b, name, bank.rate, port, site, items)
  if (!(limit > 0) && !x.advanced) return
  let balance = old?.balance ?? 0
  if (old && balance > limit) {
    // Recover excess principal only after current and overdue wages.
    const paid = Math.min(
      balance - limit,
      Math.max(
        0,
        x.reserves -
          (x.payroll ?? 0) -
          (x.arrears ?? 0) -
          (x.customerFunds ?? 0),
      ),
    )
    x.reserves -= paid
    old.balance = balance -= paid
    if (paid) audit?.settle(old, paid, false)
    bank.cash += paid
    bank.loans -= paid
  }
  const need = bill - Math.max(0, x.reserves)
  if (need > 0 && !b.blockade && !old?.missed && x.state !== '閉鎖') {
    let emergency = Infinity
    if (bank.crisis) {
      let confirmed = 0
      for (const i of items) {
        const row = port?.get(i)
        if (!row) continue
        confirmed += cargoCover * row.afloat * cargoShare(b, i)
        if (row.ordered > 0)
          confirmed +=
            0.25 * Math.max(0, row.ordered * row.price - (row.deposit ?? 0))
      }
      emergency = Math.min(confirmed, crisisLimit(bank, b, name, x))
    }
    const amount = Math.min(
      need,
      (audit?.unrestricted ? limit : available) - balance,
      emergency - balance,
      // Repeated draws share one exposure limit per workplace. A fall in
      // bank equity restricts new draws without accelerating existing debt.
      0.25 * bank.equity - balance,
      firmLimit(f) * (1 - bank.stress),
    )
    if (need > Math.max(0, amount) + 1e-9) audit?.shortage(b, name)
    if (amount > 0) {
      const loan = draw(f, old, name, b.id, amount, cargoTerms)
      audit?.draw(loan, b, name, amount, port)
      x.reserves += amount
      balance += amount
    }
  }
  x.advanced = balance > 1e-9 ? balance : undefined
}
// Interest each quarter. Goods lost at sea leave a debt without cover, which
// is written off after a year without repayment.
// Buyers have paid for a cargo of a firm that closed while it was at sea. Unpaid
// wages come first, then the bank's advance. The owners keep the rest.
export function settleEstate(
  b: Base,
  f: Faction,
  name: string,
  x: Business,
  amount: number,
) {
  const wages = payWages(b, Math.min(amount, x.wageClaim ?? 0))
  if (wages) {
    x.writtenOffWages = Math.max(0, (x.writtenOffWages ?? 0) - wages)
    const left = x.wageClaim! - wages
    x.wageClaim = left > 1e-9 ? left : undefined
  }
  const bank = f.bank
  const loan = bank && cargoLoan(bank, b, name)
  const debt = loan ? Math.min(amount - wages, loan.balance) : 0
  if (loan && debt > 0) {
    loan.balance -= debt
    audit?.settle(loan, debt, false)
    bank!.cash += debt
    bank!.loans -= debt
    x.advanced = loan.balance > 1e-9 ? loan.balance : undefined
  }
  const rest = amount - wages - debt
  if (rest > 0) payOwners(b, x, rest)
  if (!hasCargo(b, factoryItems(name))) x.wageClaim = undefined
}
// Only accepted deliveries earn receipts. After wages, use the cash still
// available to retire principal at the dispatch port, even on a busy line.
export function repayCargo(
  b: Base,
  f: Faction,
  name: string,
  cash: Business,
  received: number,
  forecast?: CargoForecast['repay'],
) {
  const bank = f.bank,
    x = b.businesses?.[name]
  if (
    !bank ||
    !x?.advanced ||
    !(received > 0) ||
    cash.arrears ||
    !(cash.reserves > 0)
  )
    return
  const loan = cargoLoan(bank, b, name)
  if (!loan) return
  const paid = forecast?.(x, received, loan.balance, cash.reserves) ??
    Math.min(received, loan.balance, cash.reserves)
  cash.reserves -= paid
  loan.balance -= paid
  if (paid) audit?.settle(loan, paid, false)
  bank.cash += paid
  bank.loans -= paid
  x.advanced = loan.balance > 1e-9 ? loan.balance : undefined
  if (cash !== x)
    cash.advanced = Math.max(0, (cash.advanced ?? 0) - paid) || undefined
}

function collectCargo(
  b: Base | undefined,
  x: Business | undefined,
  l: Loan,
  bank: Bank,
  plan: () => ReturnType<typeof paymentPlan>,
  payments?: ReturnType<typeof prepareRepayments>,
) {
  if (!b || !x || b.status === 'abandoned') return false
  // The bank waits for the cargoes of a closed firm.
  if (x.state === '閉鎖' && !hasCargo(b, factoryItems(l.name))) return false
  let short
  if (payments) short = payments.cargo(l, x, bank)
  else {
    const interest = l.balance * l.rate * quarter
    const paid = Math.min(Math.max(0, x.reserves), interest)
    x.reserves -= paid
    bank.cash += paid
    short = paid + 1e-9 < interest
  }
  // A lower forecast reduces unused credit. It is not a missed payment.
  // Allow an invoice still covered by goods to settle on arrival.
  l.missed =
    short &&
    l.balance > collateral(b, l.name, bank.rate, plan().get(b)).limit + 1e-9
      ? l.missed + 1
      : 0
  if (l.missed < 4) return true
  x.advanced = undefined
  return false
}

export function creditMonth(w: World) {
  if ((w.day - START_DAY) % 90 !== 0) return
  const countries = Object.values(w.factions)
  const active = countries.filter((f) => !f.mergedInto)
  for (const f of countries) {
    const bank = (f.bank ??= openBank())
    bank.foreign = bank.investment = bank.writeOff = bank.returns = 0
  }
  for (const f of countries) {
    // A failed bank may have written off its last loan and still owe
    // deposits or wholesale funding, offset by negative equity.
    const bank = f.bank!
    if (
      f.mergedInto &&
      (bank.cash ||
        bank.book.length ||
        bank.deposits ||
        bank.funding ||
        bank.equity ||
        bank.loans)
    ) {
      const to = successor(w, f.id).bank!,
        from = f.bank!
      to.cash += from.cash
      to.deposits += from.deposits
      to.equity += from.equity
      to.funding = (to.funding ?? 0) + (from.funding ?? 0)
      to.book.push(...from.book)
      to.loans += from.loans
      f.bank = openBank()
    }
  }
  // Only an unpaid cargo coupon requires an assessment of the remaining
  // collateral. Servicing loans changes money, not the shipping schedule.
  let schedule: ReturnType<typeof paymentPlan> | undefined
  const plan = () => (schedule ??= paymentPlan(w))
  const savers: Record<string, Savers> = Object.create(null)
  const live = wasm?.world
  const repayments = live && prepareRepayments(live, w, active)
  const accounts = new Map<string, Set<string>>()
  for (const f of active) {
    service(w, f, plan, accounts, repayments)
    savers[f.id] = { total: 0, entries: [], funds: [], holders: [], shares: 0 }
  }
  if (live) clearBanks(live, active, (f, crisis) => transition(w, f, crisis))
  for (const b of baseIndex(w).all) {
    if (b.merchantCredit) {
      if (
        b.merchantCredit.owner !== b.ownerId ||
        b.merchantCredit.repaid < 1e-8
      )
        b.merchantCredit = undefined
      else b.merchantCredit.repaid *= 0.75
    }
    depreciate(b)
  }
  for (const sites of productionAreas(w)) {
    const pool = savers[sites[0].ownerId]
    if (pool) regionalSavings(sites, pool)
  }
  paySubscriptions(w, active, savers, active.length !== countries.length)
  // Mergers and write-offs are complete. Mortgages and recovery loans now
  // only append, so each site can consult its own part of the book.
  withLoanIndex(() => financeSites(w, savers, accounts))
}

function financeSites(
  w: World,
  savers: Record<string, Savers>,
  accounts: Map<string, Set<string>>,
) {
  const live = wasm?.world
  // Rank regions by profitable sales and export demand. A second round
  // starts only once each solvent region has seen the domestic credit pool.
  const sites = []
  for (const b of baseIndex(w).all) {
    if (!savers[b.ownerId] || b.status === 'abandoned') continue
    const funded = accounts.get(b.id) ?? new Set<string>()
    const owner = w.factions[b.ownerId]
    const book = owner.bank!.book
    const prior = book.length
    workout(w, b)
    for (let i = prior; i < book.length; i++) funded.add(book[i].name)
    const borrowed = buildHomes(b, owner, homeCredit(b, owner))
    if (borrowed) borrowForHomes(b, owner, borrowed)
    if (b.unmanned || !b.population || !b.plant || b.blockade) continue
    if (live) {
      sites.push({ b, rank: 0, funded, done: false })
      continue
    }
    let profit = 0,
      revenue = 0
    const shops = workplaces(b.businesses)
    for (let j = 0; j < shops.length; j++) {
      const x = shops[j].shop
      if (x.state === '閉鎖') continue
      profit += x.earningsTrend ?? x.profit
      revenue += x.turnoverTrend ?? x.revenue ?? 0
    }
    const rank =
      (profit + (0.1 * (b.accounts?.exports ?? 0) * 30) / YEAR) /
        Math.max(1, revenue) -
      b.unrest / 500 -
      b.damage
    sites.push({ b, rank, funded, done: false })
  }
  if (live) rankSites(live, sites, savers)
  else sites.sort((a, b) => b.rank - a.rank)
  // A single quarterly envelope, after bank subscriptions and emergency savings.
  if (!live)
    for (const pool of Object.values(savers))
      for (const fund of pool.funds)
        for (const entry of fund.members) {
          const g = entry.g
          entry.free = Math.max(
            0,
            Math.min(
              0.01 * g.savings,
              g.savings - Math.max(2 * g.spent, g.reserveTarget ?? 0),
            ),
          )
          fund.free += entry.free
        }
  for (let round = 0; round < 4; round++) {
    const projects = []
    for (const site of sites) {
      if (site.done) continue
      const project = proposal(w, site.b, site.funded)
      if (project) projects.push(project)
      else site.done = true
    }
    const financed = new Set<Proposal>()
    for (const { project, sponsor } of investmentBids(w, projects, savers)) {
      if (financed.has(project) || sponsor.free < project.amount * 0.2) continue
      if (commitExpansion(w, project, sponsor)) financed.add(project)
    }
    // An unsubscribed proposal must not block a smaller self-financed
    // expansion at the same site. Exclusions last only this quarter.
    for (const project of projects) {
      if (!financed.has(project) && !commitExpansion(w, project))
        project.funded.add(project.target)
    }
    if (!projects.length) break
  }
}

function investmentBids(
  w: World,
  projects: Proposal[],
  savers: Record<string, Savers>,
) {
  if (wasm?.world) return rankBids(wasm.world, w, projects, savers)
  const bids = []
  for (const project of projects) {
    const { b, f, amount, yieldRate } = project
    if (yieldRate <= b.damage) continue
    for (const id in savers) {
      const home = w.factions[id]
      if (home.bank!.crisis) continue
      let risk = b.damage
      if (id !== f.id) {
        const trust = w.relations[relationKey(id, f.id)] ?? 0
        // marketAccess already checks both directions of every war.
        if (trust < 20 || marketAccess(w, id, f.id) === '全面禁輸') continue
        risk += Math.max(
          0,
          0.06 + (100 - trust) / 400 - home.values.trade / 1000,
        )
      }
      const local = yieldRate - risk
      if (!(local > 0)) continue
      const remote = local - 0.035
      const stake = amount * 0.2
      for (const sponsor of savers[id].funds) {
        if (sponsor.free < stake) continue
        const score = w.bases[sponsor.site].bodyId === b.bodyId ? local : remote
        if (score > 0) bids.push({ project, sponsor, score })
      }
    }
  }
  return bids.sort(
    (a, b) => b.score - a.score || b.sponsor.free - a.sponsor.free,
  )
}
