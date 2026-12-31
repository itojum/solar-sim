import { decisionRow } from './firmDecisions'
import * as jobFields from './workplaceColumns'
import { regionalBooks } from './regionalBooks'
import { bindLoan, releaseLoan, loanRow, loanNumber, setLoanNumber, loanBalance, newLoan, setLoanBalance } from './loanLedger'
import { branchRow } from './branchLedger'
import { defineTable } from '../storage/soa'
import * as branchFacts from './branchFacts'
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
import { workplaceRange, workplaces, workplaceStateAt } from './workplaces'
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
import { factoryFor, factoryItems } from './factories'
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
function appendLoan(bank: Bank, loan: Loan) {
  const line = regionalBooks && !wasm?.world ? newLoan(bank, loan) : loan
  bank.book.push(line)
  return line
}

// IDs are book positions + 1, valid only in an append-only scope.
// Zero ends a chain. Balance slots are independent of these temporary IDs.
const loanLinks = defineTable({ site: Uint32Array, firm: Uint32Array, cell: Uint32Array })
type LoanColumns = ReturnType<typeof bindLoan>['columns']
type Chain = { first: number; last: number }
type Firm = Chain & { cargo: number; debt: number | undefined }
type Site = Chain & { merchant: number; firms: Map<string, Firm> }
type Branches = {
  book: Loan[]
  read: number
  links: ReturnType<typeof loanLinks.allocate>
  columns?: LoanColumns
  sites: Map<string, Site>
}
// In TS monthly progression the only destructive book edit is service().
// Keep links across batches and months until it actually removes a line.
// Plain, standalone callers may freely replace rows between batches.
const resident = new WeakMap<Bank, Branches>()
export type LoanBatch = Map<Bank, Branches>
let branches: LoanBatch | undefined
let payments: ReturnType<typeof paymentPlan> | undefined
export function withLoanIndex<T>(
  run: () => T,
  w?: World,
  batch: LoanBatch = new Map(),
) {
  const prior = payments
  payments = w && paymentPlan(w)
  const previous = branches
  branches = batch
  try {
    return run()
  } finally {
    payments = prior
    branches = previous
  }
}

function loanIndex(bank: Bank) {
  const book = bank.book
  if (!branches || !book.length) return
  let index = branches.get(bank)
  if (!index && regionalBooks && !wasm?.world) {
    index = resident.get(bank)
    if (index) branches.set(bank, index)
  }
  const migrate = regionalBooks && !wasm?.world
  if (!index || index.book !== book || index.read > book.length || !!index.columns !== !!migrate) {
    index = {
      book,
      read: 0,
      sites: new Map(),
      // ID zero is reserved. Allow new lines during clearing without
      // copying the link columns on the very first append.
      links: loanLinks.allocate(book.length + 1 + Math.max(8, book.length >>> 3)),
    }
    branches.set(bank, index)
    if (regionalBooks && !wasm?.world) resident.set(bank, index)
  }
  if (index.read === book.length) return index
  if (book.length >= index.links.page.capacity)
    index.links = loanLinks.grow(index.links, 2 * book.length)
  const links = index.links.columns
  while (index.read < book.length) {
    const loan = book[index.read]
    const id = ++index.read
    let site = index.sites.get(loan.base)
    if (!site) {
      site = { first: id, last: id, merchant: 0, firms: new Map() }
      index.sites.set(loan.base, site)
    } else {
      links.site[site.last] = id
      site.last = id
    }
    if (loan.merchant !== undefined && !site.merchant) site.merchant = id
    let firm = site.firms.get(loan.name)
    if (!firm) {
      firm = { first: id, last: id, cargo: 0, debt: migrate ? 0 : undefined }
      site.firms.set(loan.name, firm)
    } else {
      links.firm[firm.last] = id
      firm.last = id
    }
    if (migrate) {
      // Append in the same order as a lazy rebuild. A changed balance
      // leaves the total dirty until a customer requests it.
      const row = bindLoan(bank, loan, firm)
      index.columns ??= row.columns
      links.cell[id] = row.id
      if (firm.debt !== undefined && countsForClient(loan)) {
        const balance = row.columns.balance[row.id]
        if (balance > 0) firm.debt += balance
      }
    }
    if (loan.cargo && !loan.pit && !firm.cargo) firm.cargo = id
  }
  return index
}

// Outside a batch there is no index to maintain. Use the same predicate
// on the book, including the site and name checks, in either path.
function findLoan(bank: Bank, base: string, match: (loan: Loan) => boolean) {
  const index = loanIndex(bank)
  if (!index) return bank.book.find(match)
  const next = index.links.columns.site
  for (let id = index.sites.get(base)?.first; id; id = next[id]) {
    const loan = bank.book[id - 1]
    if (match(loan)) return loan
  }
}

function* firmLoans(bank: Bank, base: string, name: string) {
  const index = loanIndex(bank)
  if (!index) {
    for (const loan of bank.book)
      if (loan.base === base && loan.name === name) yield loan
    return
  }
  const next = index.links.columns.firm
  for (
    let id = index.sites.get(base)?.firms.get(name)?.first;
    id;
    id = next[id]
  )
    yield bank.book[id - 1]
}

// A market desk lasts one clearing. Keep the location, never the quoted
// amount. A missing loan can be opened at any time, so never cache a miss.
export type PurchaseDesk = {
  merchantLine?: { book: Loan[]; at: number; loan: Loan; row: ReturnType<typeof bindLoan> }
}

export function merchantLoan(bank: Bank, base: string, desk?: PurchaseDesk) {
  const line = desk?.merchantLine
  if (line) {
    if (
      line.book === bank.book && line.book[line.at] === line.loan &&
      line.loan.base === base && line.row.id >= 0
    ) return line.loan
    desk.merchantLine = undefined
  }
  const index = loanIndex(bank)
  if (index) {
    const id = index.sites.get(base)?.merchant
    if (!id) return
    const loan = bank.book[id - 1]
    if (desk && index.columns)
      desk.merchantLine = { book: bank.book, at: id - 1, loan, row: loanRow(loan)! }
    return loan
  }
  for (const l of bank.book)
    if (l.base === base && l.merchant !== undefined) return l
}

function countsForClient(loan: Loan) {
  return !(loan.operator || loan.branch || loan.company || loan.home)
}

// A reservation only queries active service customers. Skip other firms and
// do not allocate a second map of their debts. Changed balances invalidate
// their firm, then its total is rebuilt in book order (never by subtraction).
export function clientDebt(bank: Bank | undefined, base: string) {
  if (!bank?.book.length) return
  const index = regionalBooks && !wasm?.world && loanIndex(bank)
  if (!index) return businessDebt(bank, base)
  const site = index.sites.get(base)
  if (!site) return
  return {
    get(name: string) {
      const firm = site.firms.get(name)
      if (!firm) return
      if (firm.debt === undefined) {
        const { firm: next, cell } = index.links.columns
        const balances = index.columns!.balance
        let total = 0
        for (let id = firm.first; id; id = next[id]) {
          const loan = index.book[id - 1]
          if (!countsForClient(loan)) continue
          const balance = balances[cell[id]]
          if (balance > 0) total += balance
        }
        firm.debt = total
      }
      return firm.debt || undefined
    },
  }
}

export function businessDebt(bank: Bank | undefined, base: string) {
  if (!bank?.book.length) return
  const balances = new Map<string, number>()
  const index = loanIndex(bank)
  const links = index?.links.columns
  const next = links?.site
  const amounts = index?.columns?.balance
  let id = index ? index.sites.get(base)?.first : 1
  while (id && id <= bank.book.length) {
    const at = id
    const loan = bank.book[id - 1]
    id = next ? next[id] : id + 1
    if (
      (!next && loan.base !== base) ||
      loan.operator ||
      loan.branch ||
      loan.company ||
      loan.home
    )
      continue
    const balance = amounts ? amounts[links!.cell[at]] : loanBalance(loan)
    if (balance > 0)
      balances.set(loan.name, (balances.get(loan.name) ?? 0) + balance)
  }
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
  const gap = Math.min(
    idleFunds(f),
    Math.max(0, amount - Math.max(0, bank.cash - 0.22 * bank.deposits)),
  )
  if (gap > 0) {
    pool(f)!.cash -= gap
    bank.cash += gap
    bank.funding = (bank.funding ?? 0) + gap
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
export type Savers = { entries: Member[]; funds: Saver[]; total: number }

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

function payParticipants(w: World, owner: Faction, loan: Loan, amount: number, stake: number) {
  const pay = (id: string | undefined, value: number) => {
    const source = id && w.bases[id]
    const b =
      source && source.ownerId === owner.id && source.households
        ? source
        : w.bases[owner.capitalId]
    const g = b?.households?.groups[loan.group ?? 1]
    if (!g || b.ownerId !== owner.id) return 0
    g.savings += value
    g.capitalIncome = (g.capitalIncome ?? 0) + value
    return value
  }
  if (!loan.participants) return pay(loan.site, amount)
  let paid = 0
  for (const id in loan.participants)
    paid += pay(id, amount * (loan.participants[id] / stake))
  return paid
}

// Subscription eligibility follows residence, but funds already purchased
// still belong to migrants, including passengers between ports.
export type Holder = Pick<Household, 'savings' | 'fundUnits' | 'capitalIncome'>
function paySubscriptions(
  w: World,
  active: Faction[],
  savers: Record<string, Savers>,
) {
  const holders: Record<string, Holder[]> = {}
  const aboard: { holder: Holder; purse: number[]; group: number }[] = []
  function register(g: Holder) {
    const units = g.fundUnits
    if (!units) return
    for (const id of Object.keys(units)) {
      if (!w.factions[id]?.mergedInto) continue
      const next = successor(w, id).id
      units[next] = (units[next] ?? 0) + units[id]
      delete units[id]
    }
    for (const id in units) if (units[id]) (holders[id] ??= []).push(g)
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
  if (wasm?.world) subscribeFunds(wasm.world, active, savers, holders)
  else
    for (const f of active) subscriptions(f, savers[f.id], holders[f.id] ?? [])
  for (const { holder, purse, group } of aboard) purse[group] += holder.savings
}

function subscriptions(f: Faction, savers: Savers, holders: Holder[]) {
  const bank = f.bank!
  if (!savers.entries.length && !holders.length) return
  const spare = Math.max(0, bank.cash - 0.25 * bank.deposits)
  const release = Math.min(spare * 0.25, bank.deposits)
  const dividend = Math.min(
    spare - release,
    Math.max(0, bank.equity - Math.max(bank.deposits * 0.25, bank.loans * 0.2)),
  )
  let shares = 0
  for (const g of holders) shares += g.fundUnits?.[f.id] ?? 0
  if (shares > 0) {
    bank.cash -= release + dividend
    bank.deposits -= release
    bank.equity -= dividend
    for (const g of holders) {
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
  for (const { g, free } of savers.entries) {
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
  const balance = loanBalance(l)
  const interest = balance * loanNumber(l, 'rate') * quarter
  const due =
    interest +
    Math.min(balance, (loanNumber(l, 'principal') / (mortgageYears * 4)) * (1 + loanNumber(l, 'missed')))
  const paid = Math.min(free, due)
  if (paid > 0)
    for (const g of groups) {
      const surplus = Math.max(0, g.savings - 2 * g.spent)
      g.savings -= (surplus * paid) / free
      g.capitalIncome =
        (g.capitalIncome ?? 0) - (surplus * Math.min(interest, paid)) / free
    }
  setLoanBalance(l, balance - Math.max(0, paid - interest))
  bank.cash += paid
  setLoanNumber(l, 'missed', paid + 1e-9 < due ? loanNumber(l, 'missed') + 1 : 0)
  return loanNumber(l, 'missed') < 4
}

// One quarterly payment on an operating business loan. Neither a deferral
// nor a refinance transfers new cash or recognizes future profits as assets.
function serviceFirm(x: Business, l: Loan, bank: Bank, columns: LoanColumns | undefined, id: number) {
  const missed = columns ? columns.missed[id] : l.missed
  const rate = columns ? columns.rate[id] : l.rate
  let balance = columns ? columns.balance[id] : l.balance
  const term = l.term ?? (l.bridge ? 4 : 16)
  const interest = balance * rate * quarter
  const instalment = (columns ? columns.principal[id] : l.principal) / term
  const overdue = l.overdue ?? instalment * missed
  const due = Math.min(balance, instalment + overdue)
  // The monthly close has already deducted disbursed wages from reserves.
  const unpaid = Math.max(0, (jobFields.payroll(x) ?? 0) - (jobFields.disbursed(x) ?? 0))
  const protectedCash = unpaid + (x.customerFunds ?? 0) + (x.merchantDue ?? 0)
  const liquid = x.arrears ? 0 : Math.max(0, x.reserves - protectedCash)
  const buffer = (branchFacts.capacity(x) ?? 0) * 0.12
  // Normally preserve the operating buffer. Release half for debt service
  // and review all unencumbered cash before declaring a loss.
  const free = Math.min(liquid, Math.max(0, x.reserves - buffer * 0.5))
  const available = missed >= 3 ? liquid : free
  const paid = Math.min(available, interest)
  const principal = Math.min(available - paid, due)
  x.reserves -= paid + principal
  bank.cash += paid + principal
  balance -= principal
  setLoanBalance(l, balance)
  l.overdue = Math.max(0, due - principal)
  if (paid + 1e-9 >= interest && l.overdue <= 1e-9) {
    setLoanNumber(l, 'missed', 0)
    l.overdue = 0
  } else {
    const earnings = Math.min(
      branchFacts.profit(x),
      branchFacts.earningsTrend(x) ?? branchFacts.profit(x),
    )
    const viable =
      !x.arrears && !x.badDebt && earnings > 0 && paid + 1e-9 >= interest
    if (viable && !l.graceUsed && !missed) {
      // Move the unpaid instalment to the end of the schedule once.
      l.graceUsed = true
      l.overdue = 0
    } else if (
      viable &&
      !l.refinanced &&
      3 * earnings >= interest + balance / (term + 4)
    ) {
      // Re-amortize only remaining principal, retaining the contract rate.
      setLoanNumber(l, 'principal', balance)
      l.term = term + 4
      l.refinanced = true
      l.graceUsed = true
      l.overdue = 0
      setLoanNumber(l, 'missed', 0)
    } else setLoanNumber(l, 'missed', missed + 1)
  }
  // Shareholders still receive only cash above the full operating buffer.
  return x.arrears
    ? 0
    : Math.max(0, x.reserves - Math.max(buffer, protectedCash))
}

// All of one company's loans at a bank share its existing single-firm limit.
function companyRoom(f: Faction, c: Company) {
  const bank = f.bank!
  let exposure = 0
  for (const l of bank.book)
    if (
      l.company === c.id ||
      l.branch?.owner === c.id ||
      l.operator?.owner === c.id
    )
      exposure += loanBalance(l)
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
  const loan: Loan = {
    ...contract(b, bank, '支店 ' + c.id + ' ' + r.name, amount),
    branch: { owner: c.id, activity: r.name },
    term: 16,
  }
  lend(f, amount)
  appendLoan(bank, loan)
  r.finance = {
    lender: f.id,
    balance: amount,
    next: amount / 16 + amount * loanNumber(loan, 'rate') * quarter,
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
  appendLoan(bank, {
    ...contract(w.bases[c.home], bank, '本社 ' + c.id, amount),
    company: c.id,
    term: 12,
  })
  c.cash += amount
  c.debt = amount
  c.drawn = (c.drawn ?? 0) + amount
  return true
}
function serviceCompany(w: World, bank: Bank, l: Loan) {
  const c = w.companies?.[l.company!]
  if (!c) {
    bank.writeOff += loanBalance(l)
    setLoanBalance(l, 0)
    return
  }
  const interest = c.closed ? 0 : loanBalance(l) * loanNumber(l, 'rate') * quarter
  const due = c.closed
    ? loanBalance(l)
    : Math.min(loanBalance(l), loanNumber(l, 'principal') / l.term! + (l.overdue ?? 0))
  const charge = Math.min(c.cash, interest)
  const repaid = Math.min(due, c.cash - charge)
  c.cash -= charge + repaid
  bank.cash += charge + repaid
  setLoanBalance(l, loanBalance(l) - repaid)
  l.overdue = due - repaid
  setLoanNumber(l, 'missed', l.overdue > 1e-9 || charge + 1e-9 < interest ? loanNumber(l, 'missed') + 1 : 0)
  c.interest = (c.interest ?? 0) + charge
  if ((c.closed || loanNumber(l, 'missed') >= 4) && loanBalance(l) > 0) {
    bank.writeOff += loanBalance(l)
    c.defaulted = loanBalance(l)
    l.overdue = 0
    setLoanBalance(l, 0)
  }
  c.debt = loanBalance(l)
  c.overdue = l.overdue
}
function service(
  w: World,
  f: Faction,
  plan: ReturnType<typeof paymentPlan>,
  payments?: ReturnType<typeof prepareRepayments>,
) {
  const bank = f.bank!
  const capital = bank.equity
  let count = 0
  bank.loans = 0
  const migrate = regionalBooks && !payments
  // Use the indexed prefix in book order. Newly appended and acquired
  // contracts join this bank's columns during this same pass.
  const prior = migrate ? resident.get(bank) : undefined
  const index = prior?.book === bank.book && prior.read <= bank.book.length ? prior : undefined
  const cells = index?.links.columns.cell
  const indexed = index?.read ?? 0
  const table = index?.columns
  for (let pos = 0; pos < bank.book.length; pos++) {
    const l = bank.book[pos]
    const row = pos < indexed ? undefined : migrate ? bindLoan(bank, l) : loanRow(l)
    const columns = table ?? row?.columns
    const id = pos < indexed ? cells![pos + 1] : row?.id ?? -1
    const b = w.bases[l.base],
      x = b?.businesses?.[l.name]
    const age = columns ? ++columns.age[id] : ++l.age
    if (l.operator || l.branch || l.company) {
      if (l.operator) serviceOperator(w, bank, l, payments)
      else if (l.branch) collectBranch(w, bank, l, quarter, payments)
      else if (payments) payments.company(l, bank)
      else serviceCompany(w, bank, l)
      const balance = columns ? columns.balance[id] : l.balance
      if (balance > 0) {
        bank.loans += balance
        bank.book[count++] = l
      } else releaseLoan(l)
      continue
    }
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
              setLoanBalance(l, loanBalance(l) - draw.amount)
            } else {
              protectedBalance += draw.amount
              l.imports[keep++] = draw
            }
          }
          l.imports.length = keep
        }
        if (loanBalance(l) - protectedBalance > 1e-8) {
          if (setLoanNumber(l, 'missed', loanNumber(l, 'missed') + 1) >= 4 || !b || b.status === 'abandoned') {
            if (b) b.merchantCredit = undefined
            bank.writeOff += loanBalance(l) - protectedBalance
            setLoanBalance(l, protectedBalance)
            setLoanNumber(l, 'missed', 0)
          }
        } else setLoanNumber(l, 'missed', 0)
      }
      const balance = columns ? columns.balance[id] : l.balance
      if (balance > 0) {
        bank.loans += balance
        bank.book[count++] = l
      } else releaseLoan(l)
      continue
    }
    if (l.home) {
      if (!(payments ? payments.mortgage(l, bank) : repayHomes(b, l, bank))) {
        const sale = auctionHomes(b, loanBalance(l))
        bank.cash += sale
        bank.writeOff += loanBalance(l) - sale
        releaseLoan(l)
      } else if (loanBalance(l) > 1e-9) {
        bank.loans += loanBalance(l)
        bank.book[count++] = l
      } else releaseLoan(l)
      continue
    }
    if (l.cargo) {
      if (!collectCargo(b, x, l, bank, b && plan.get(b), payments)) {
        bank.writeOff += loanBalance(l)
        audit?.settle(l, loanBalance(l), true)
        releaseLoan(l)
      } else if (loanBalance(l) > 1e-9) {
        bank.loans += loanBalance(l)
        bank.book[count++] = l
      } else releaseLoan(l)
      continue
    }
    // Repayment starts when the factory opens.
    if (
      b &&
      b.status !== 'abandoned' &&
      b.factoryProjects?.some((project) => project.name === l.name)
    ) {
      bank.loans += loanBalance(l)
      bank.book[count++] = l
      continue
    }
    if (!x || b.status === 'abandoned' || jobFields.stateCode(x) === jobFields.closedState) {
      bank.writeOff += loanBalance(l)
      releaseLoan(l)
      continue
    }
    const surplus = payments
      ? payments.firm(x, l, bank)
      : serviceFirm(x, l, bank, columns, id)
    const balance = columns ? columns.balance[id] : l.balance
    if ((columns ? columns.missed[id] : l.missed) >= 4) {
      bank.writeOff += balance
      if (l.pit && x.pit) {
        const left = Math.max(0, 1 - balance / Math.max(1e-9, x.pit.value))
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
      setLoanBalance(l, 0)
      releaseLoan(l)
      if (!l.bridge && !l.pit)
        x.expansion = Math.max(
          b && x.pit?.pooled ? Math.min(x.expansion ?? 0, pitShare(b, x)) : 0,
          (x.expansion ?? 0) - extension,
        )
      x.reason = l.bridge ? '運転資金の返済不能' : '返済不能で増設設備を償却'
      continue
    }
    bank.loans += balance
    let stake = columns ? columns.stake[id] : l.stake
    // Household participation receives a finite profit share, never
    // guaranteed redemption. It is outside the domestic bank balance sheet.
    if (l.foreign && stake > 0) {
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
          stake * 0.09,
          Math.max(0, branchFacts.profit(x)) * 0.025,
        )
        const distributed = payParticipants(w, owner, l, amount, stake)
        x.reserves -= distributed
        owner.bank!.returns += distributed
      }
      if (age >= 20) stake = setLoanNumber(l, 'stake', 0)
      else if (owner.id !== b.ownerId) owner.bank!.foreign += stake
    }
    if (balance > 0 || stake > 0) bank.book[count++] = l
    else releaseLoan(l)
  }
  if (count !== bank.book.length) {
    // A subsequent loan can restore the old length before the next query.
    resident.delete(bank)
    branches?.delete(bank)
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
  const trend = branchFacts.earningsTrend(x)
  const firm = decisionRow(x)
  if (
    findLoan(
      bank,
      b.id,
      (l) => l.base === b.id && l.name === name && loanNumber(l, 'missed') > 0,
    )
  )
    return 0
  if (
    x.badDebt ||
    x.arrears ||
    (firm ? firm.columns.losses[firm.id] : branchFacts.losses(x)) ||
    !((firm ? firm.columns.profit[firm.id] : branchFacts.profit(x)) > 0) ||
    !(trend && trend > 0)
  )
    return 0
  return (
    Math.min(branchFacts.turnoverTrend(x) ?? 0, 3 * trend, bank.equity * 0.25) *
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
        name = r.name
      if (
        !b ||
        !splitGoods(b, name) ||
        b.plots![name].lots.length < 2 ||
        b.blockade ||
        b.unmanned ||
        b.status === 'abandoned'
      )
        continue
      const p = b.plots![name],
        x = b.businesses?.[name],
        f = w.factions[b.ownerId],
        bank = f?.bank
      if (
        visited.has(p) ||
        !bank ||
        f.mergedInto ||
        bank.crisis ||
        !x ||
        jobFields.stateCode(x) === jobFields.closedState ||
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
        appendLoan(bank, {
          ...contract(
            b,
            bank,
            '運転 ' + (l.owner || '組合') + ' ' + name,
            paid,
          ),
          operator: { owner: l.owner, activity: name },
          term: 4,
          rate: bank.rate + 0.02,
        })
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
  const firmRevenue = branchFacts.revenue(x)
  if (
    !bank ||
    splitGoods(b, name) ||
    b.blockade ||
    !firmRevenue ||
    firmRevenue < 0.72 * (branchFacts.cost(x) ?? 0)
  )
    return
  const amount = Math.min(
    claim,
    0.4 * firmRevenue,
    firmLimit(f),
    bank.crisis ? crisisLimit(bank, b, name, x) : Infinity,
  )
  if (
    amount < 0.5 * claim ||
    findLoan(
      bank,
      b.id,
      (l) => !l.cargo && !l.pit && l.base === b.id && l.name === name,
    )
  )
    return
  lend(f, amount)
  x.reserves += amount
  appendLoan(bank, {
    name,
    base: b.id,
    principal: amount,
    balance: amount,
    rate: bank.rate + 0.02,
    age: 0,
    missed: 0,
    stake: 0,
    bridge: true,
  })
  x.reason = x.arrears
    ? '未払給与のため運転資金を調達'
    : '在庫増による給与不足を融資で補填'
}

// Snapshot both checks in one pass. A cargo or pit loan can be delinquent
// without being the ordinary working-capital line of this workplace.
export function inventoryDebt(bank: Bank, b: Base, name: string) {
  let missed = false
  let ordinary = false
  for (const l of firmLoans(bank, b.id, name)) {
    if (loanNumber(l, 'missed') > 0) missed = true
    if (!l.cargo && !l.pit) ordinary = true
  }
  return { missed, ordinary, split: !!splitGoods(b, name) }
}

// Goods already produced can tie up the wages of an otherwise profitable
// shift. Use the same credit check before the closing as for overdue wages.
export function coverInventoryPayroll(b: Base, f: Faction) {
  if (!f.bank || b.unmanned || b.blockade) return
  const rows = workplaces(b.businesses)
  const range = workplaceRange(rows)
  for (let j = 0; j < rows.length; j++) {
    const { name, shop: x } = rows[j]
    if (name === '商社') continue // Uses the port cash account and purchase loan.
    const firm = decisionRow(x)
    const payroll = firm ? firm.columns.payroll[firm.id] : jobFields.payroll(x)
    if (
      !payroll ||
      x.arrears ||
      workplaceStateAt(rows, j, range) === jobFields.closedState ||
      !(x.stockChange && x.stockChange > 0)
    )
      continue
    const profit = firm ? firm.columns.profit[firm.id] : branchFacts.profit(x)
    if (!(profit > 0)) continue
    const need =
      x.stockChange -
      x.reserves -
      (profit - corporateTax(profit)) -
      (x.subsidy ?? 0)
    if (need > 0)
      bridgePayroll(borrower(b, name), f, name, x, Math.min(need, payroll))
  }
}

// Working-capital credit has a shorter term than equipment finance. After a
// year of wage defaults unsecured claims face liquidation or reorganisation.
export function workout(w: World, b: Base) {
  if (b.status === 'abandoned') return
  const f = w.factions[b.ownerId]
  const rows = workplaces(b.businesses)
  const range = workplaceRange(rows)
  for (let j = 0; j < rows.length; j++) {
    const { name, shop: x } = rows[j]
    if (workplaceStateAt(rows, j, range) === jobFields.closedState) {
      if (x.arrears) dischargeWages(b, x)
      if (
        name === '商社' ||
        x.turnaround?.kind === '破産清算' ||
        (name === b.facilities[3]?.type && (farmTrial(b) ?? 0) > 0)
      )
        reviewBusiness(w, b, name, x)
      continue
    }
    if (
      x.liquidationDeferred !== undefined &&
      !x.arrears &&
      !branchFacts.losses(x)
    )
      x.liquidationDeferred = undefined
    if (x.arrears) {
      const age = x.delinquent ?? 0
      if (age < 12) {
        if (age && name !== '商社') bridgePayroll(b, f, name, x, x.arrears)
        continue
      }
    } else if (branchFacts.losses(x) < 24 || x.reserves > 0) continue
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
    bestEarnings = 0,
    amount = 0
  const rows = workplaces(b.businesses)
  const range = workplaceRange(rows)
  for (let j = 0; j < rows.length; j++) {
    const { name, shop: x } = rows[j]
    if (name === '商社') continue // Uses the port cash account and purchase loan.
    const state = workplaceStateAt(rows, j, range)
    if (
      !x ||
      state === jobFields.closedState ||
      state === jobFields.pausedState ||
      x.rate < 0.65 ||
      x.arrears ||
      funded.has(name)
    )
      continue
    const row = branchRow(x)
    const firmCapacity = row ? branchFacts.capacityAt(row) : x.capacity
    if (!firmCapacity) continue
    // An isolated bad month need not cancel a viable project.
    const profit = row ? row.columns.profit[row.id] : x.profit
    const earnings = row ? branchFacts.earningsTrendAt(row) : x.earningsTrend
    const expected =
      0.4 * profit +
      0.6 * (earnings ?? profit) -
      (x.subsidy ?? 0)
    if (expected <= 0) continue
    const revenue = (row ? branchFacts.revenueAt(row) : x.revenue) ?? 0
    const trend = row ? branchFacts.turnoverTrendAt(row) : x.turnoverTrend
    const growth = clamp(revenue / Math.max(1e-9, trend ?? revenue) - 1, 1)
    const cost = firmCapacity * (0.1875 + 0.125 * (x.expansion ?? 0))
    const principal = cost * 0.45
    if (room < principal) continue
    const gap = Math.max(0, cost * 0.55 + 0.2 * firmCapacity - x.reserves)
    if (gap > cost * 0.2 || p.stock[material] < cost / p.price[material])
      continue

    const market = b.serviceMarket?.[name as Service]
    const office = name === 'オフィス' ? b.businessOffice : undefined
    if (market || office) {
      const unmet = market
        ? Math.max(0, market.orders - market.served) * market.price +
          Math.min(
            0.15 * revenue,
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
        bestEarnings = expected
        amount = cost
      }
      continue
    }
    for (const i of factoryItems(name)) {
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
        bestEarnings = expected
        amount = cost
      }
    }
  }
  if (!target) return
  // Participation expires after twenty quarters without principal repayment.
  // A household can earn at most 9% of its stake or 2.5% of profit per quarter.
  const payout = Math.min(0.09, (0.025 * bestEarnings) / (0.2 * amount))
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
  const expansionLoan: Loan = {
    name: target,
    base: b.id,
    principal,
    balance: principal,
    rate: bank.rate,
    missed: 0,
    age: 0,
    stake: NaN,
    foreign,
    site: sponsor?.site,
    participants,
    group: sponsor?.index,
  }
  setLoanNumber(expansionLoan, 'stake', stake)
  appendLoan(bank, expansionLoan)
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

// One running loan per borrower at a site. New instalments add to it.
function advance(f: Faction, find: (l: Loan) => boolean, fresh: Loan) {
  return draw(f, findLoan(f.bank!, fresh.base, find), fresh)
}

function draw(f: Faction, old: Loan | undefined, fresh: Loan) {
  const bank = f.bank!
  if (!old) {
    lend(f, loanBalance(fresh))
    return appendLoan(bank, fresh)
  }
  if (wasm?.world) {
    const r = wasm.world.run(
      11,
      [
        bank.cash,
        bank.deposits,
        bank.loans,
        bank.funding ?? 0,
        idleFunds(f),
        loanBalance(fresh),
        loanNumber(old, 'rate'),
        loanBalance(old),
        old.term ?? 16,
        loanNumber(fresh, 'rate'),
        fresh.term ?? 0,
      ],
      8,
    )
    applyFunding(f, r)
    setLoanNumber(old, 'rate', r[6])
    setLoanBalance(old, r[4])
    if (fresh.term) old.term = r[7]
    setLoanNumber(old, 'principal', r[5])
    return old
  }
  return extendLine(f, old, loanBalance(fresh), loanNumber(fresh, 'rate'), fresh.term, loanRow(old))
}

// A repeated draw needs no temporary contract.
function extendLine(
  f: Faction, old: Loan, added: number, offeredRate: number,
  term: number | undefined, row: ReturnType<typeof loanRow>,
) {
  lend(f, added)
  const balance = row ? row.columns.balance[row.id] : old.balance
  const rate = row ? row.columns.rate[row.id] : old.rate
  const total = balance + added
  const blended = (rate * balance + offeredRate * added) / total
  if (row) {
    row.columns.rate[row.id] = blended
    row.columns.principal[row.id] = total
  } else {
    old.rate = blended
    old.principal = total
  }
  setLoanBalance(old, total, row)
  if (term) old.term = Math.max(old.term ?? 16, term)
  return old
}

const contract = (b: Base, bank: Bank, name: string, amount: number): Loan => ({
  name,
  base: b.id,
  principal: amount,
  balance: amount,
  rate: bank.rate,
  missed: 0,
  stake: 0,
  age: 0,
})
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
  for (const l of firmLoans(bank, b.id, name)) {
    const balance = loanBalance(l)
    if (!balance) continue
    if (l.bridge || loanNumber(l, 'missed') || l.overdue) return decline
    exposure += balance
    available -= balance * loanNumber(l, 'rate') * quarter
    // Cargo is repaid on delivery, not out of quarterly earnings.
    if (!l.cargo) available -= Math.min(balance, loanNumber(l, 'principal') / (l.term ?? 16))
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
      appendLoan(bank, {
        ...contract(b, bank, name, paid),
        bridge: true,
        term,
        rate,
      })
    },
  }
}

// One revolving line per port. A voyage falling due cannot call another
// voyage's principal. Only unpaid amounts after arrival age into default.
export function purchaseRoom(f: Faction, b: Base, importing = false, desk?: PurchaseDesk) {
  const bank = f.bank
  if (!bank || b.blockade) return 0
  if (wasm?.world) return quote(wasm.world, f, b, importing ? 2 : 1)[0]
  const old = merchantLoan(bank, b.id, desk)
  return purchaseLimit(f, b, bank, old, importing, desk?.merchantLine?.row ?? (old && loanRow(old)))
}

function purchaseLimit(
  f: Faction,
  b: Base,
  bank: Bank,
  old: Loan | undefined,
  importing: boolean,
  row: ReturnType<typeof loanRow>,
) {
  let balance = 0
  if (old) {
    if ((row ? row.columns.missed[row.id] : old.missed) || old.imports?.[0]?.late) return 0
    balance = row ? row.columns.balance[row.id] : old.balance
  }
  const credit = b.merchantCredit
  let cap = bank.equity * 0.25
  // Allow a small starter line. Beyond that require turnover to cover
  // outstanding imports over the quarter following delivery.
  if (importing && b.office?.last) {
    const sales = Math.max(0, b.office.last.sales)
    let outstanding = 0
    if (old?.imports) for (const d of old.imports) outstanding += d.amount
    cap = Math.min(
      cap,
      balance - outstanding + Math.max(cap * 0.02, 1.5 * sales),
    )
  }
  if (bank.crisis) {
    if (
      !credit ||
      credit.owner !== b.ownerId ||
      (old && balance - old.merchant! > 1e-8)
    )
      return 0
    cap = Math.min(cap, credit.repaid) * (1 - bank.stress)
  }
  return Math.max(
    0,
    Math.min(lendingRoom(f) * (1 - bank.stress), cap - balance),
  )
}
export function financePurchase(
  f: Faction,
  b: Base,
  amount: number,
  importDue?: number,
  confirm?: () => boolean,
  desk?: PurchaseDesk,
) {
  if (!(amount > 0)) return true
  const bank = f.bank
  if (!bank || b.blockade) return false
  if (wasm?.world)
    return reservePurchase(wasm.world, f, b, amount, importDue, confirm)
  const old = merchantLoan(bank, b.id, desk)
  const row = desk?.merchantLine?.row ?? (old && loanRow(old))
  if (amount > purchaseLimit(f, b, bank, old, importDue !== undefined, row))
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
  return postPurchase(bank, b, old, row, amount, importDue)
}

function postPurchase(
  bank: Bank,
  b: Base,
  old: Loan | undefined,
  row: ReturnType<typeof loanRow>,
  amount: number,
  importDue?: number,
) {
  let loan: Loan = old ?? {
    ...contract(b, bank, '港の商社', amount),
    merchant: 0,
  }
  if (old) {
    if (row) {
      setLoanBalance(loan, row.columns.balance[row.id] + amount, row)
      row.columns.principal[row.id] += amount
    } else {
      loan.balance += amount
      loan.principal += amount
    }
  } else loan = appendLoan(bank, loan)
  if (importDue === undefined)
    loan.merchant! += amount
  else {
    const draws = (loan.imports ??= [])
    const draw = draws.find((d) => d.due === importDue)
    if (draw) draw.amount += amount
    else {
      draws.push({ due: importDue, amount })
      draws.sort((a, b) => a.due - b.due)
    }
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
  loan.merchant = Math.max(0, loan.merchant! - principal)
  const available = Math.max(0, receipt, b.merchants ?? 0)
  const row = loanRow(loan)
  let balance = row ? row.columns.balance[row.id] : loan.balance
  const paid = Math.min(available, Math.max(0, balance - loan.merchant))
  const fee = Math.min(interest, available - paid)
  b.merchants = (b.merchants ?? 0) - paid - fee
  bank.cash += paid + fee
  bank.loans -= paid
  balance -= paid
  setLoanBalance(loan, balance, row)
  if (balance === 0) loan.imports = undefined
  if (loan.imports?.length && paid > 0) {
    // Pay delivered export principal first, then earliest import maturity.
    let excess =
      loan.merchant +
      loan.imports.reduce((sum, d) => sum + d.amount, 0) -
      balance
    while (excess > 0 && loan.imports.length) {
      const draw = loan.imports[0]
      const used = Math.min(excess, draw.amount)
      draw.amount -= used
      excess -= used
      if (!draw.amount) loan.imports.shift()
    }
  }
  if (paid > 0 && !(row ? row.columns.missed[row.id] : loan.missed) && balance - loan.merchant <= 1e-8) {
    if (b.merchantCredit?.owner !== b.ownerId)
      b.merchantCredit = { owner: b.ownerId, repaid: 0 }
    b.merchantCredit.repaid += paid
  }
  if (
    balance -
      loan.merchant -
      (loan.imports?.reduce((s, d) => s + d.amount, 0) ?? 0) <=
    1e-8
  )
    setLoanNumber(loan, 'missed', 0)
}

export function settlePurchaseLoan(
  w: World,
  b: Base,
  seller: string,
  draws: { borrowed: number; day: number; rate: number }[],
  receipt: number,
) {
  if (wasm?.world) {
    if (!draws.length) return
    const original = w.factions[seller].bank
    const bank = original && merchantLoan(original, b.id)
      ? original : successor(w, seller).bank
    const loan = bank && merchantLoan(bank, b.id)
    if (bank && loan)
      collectMerchant(wasm.world, b, bank, loan, 0, 0, receipt, w.day, draws)
    return
  }
  let principal = 0,
    interest = 0
  for (const draw of draws) {
    principal += draw.borrowed
    interest += (draw.borrowed * draw.rate * (w.day - draw.day)) / YEAR
  }
  // One receipt serves all principal before paying any interest.
  if (!principal) return
  const original = w.factions[seller].bank
  const bank =
    original && merchantLoan(original, b.id)
      ? original
      : successor(w, seller).bank
  if (bank) collectPurchase(b, bank, principal, interest, receipt)
}

// What residents may still borrow. Interest and repayment together may take
// a tenth of their income.
export function homeCredit(b: Base, f: Faction) {
  const bank = f.bank
  if (!bank || bank.crisis) return 0
  const old = findLoan(bank, b.id, (l) => !!l.home && l.base === b.id)
  if (loanNumber(old, 'missed')) return 0
  let income = 0
  for (const g of b.households?.groups ?? [])
    income += Math.max(0, g.wages + g.support + g.benefits + g.dividends)
  const limit =
    (0.1 * income * YEAR) / 30 / (bank.rate + 1 / mortgageYears) -
    (old ? loanBalance(old) : 0)
  return Math.max(
    0,
    Math.min(
      limit,
      housingCredit(b, old ? loanBalance(old) : 0),
      lendingRoom(f) * (1 - bank.stress),
    ),
  )
}
export function borrowForHomes(b: Base, f: Faction, amount: number) {
  advance(f, (l) => !!l.home && l.base === b.id, {
    ...contract(b, f.bank!, homeLoan, amount),
    home: true,
  })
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
    (!x ||
      jobFields.stateCode(x) === jobFields.closedState ||
      x.arrears ||
      !((branchFacts.earningsTrend(x) ?? 0) > 0))
  )
    return 0
  let outstanding = 0
  for (const l of firmLoans(bank, b.id, name)) {
    if (l.home || l.cargo || l.pit) continue
    if (l.bridge || loanNumber(l, 'missed')) return 0
    outstanding += loanBalance(l)
  }
  return Math.max(0, (quotedLimit ?? firmLimit(f) * (1 - bank.stress)) - outstanding)
}
const ownPit = (b: Base, name: string) => (l: Loan) =>
  !!l.pit && l.base === b.id && l.name === name
export function pitCredit(b: Base, f: Faction, name: string) {
  const bank = f.bank
  if (!bank || bank.crisis) return 0
  const old = findLoan(bank, b.id, ownPit(b, name))
  if (loanNumber(old, 'missed')) return 0
  return Math.max(0, firmLimit(f) * (1 - bank.stress) - (old ? loanBalance(old) : 0))
}
export function borrowForPit(
  b: Base,
  f: Faction,
  name: string,
  amount: number,
) {
  advance(f, ownPit(b, name), {
    ...contract(b, f.bank!, name, amount),
    term: 40,
    pit: true,
  })
}
export function borrowForProject(
  b: Base,
  f: Faction,
  name: string,
  amount: number,
  // Buildings and heavy equipment are financed over ten years.
  term: number | undefined = 40,
) {
  advance(
    f,
    (l) => !l.home && !l.cargo && !l.pit && l.base === b.id && l.name === name,
    {
      ...contract(b, f.bank!, name, amount),
      term,
    },
  )
}

// A buyer on another body pays when the ship arrives, months after the maker
// has paid its workers. Banks advance part of the invoice meanwhile. Called
// before each closing: receipts first bring the debt back to its cover, then
// a firm short of cash for wages and materials may draw what is still free.
// Goods in the port that merchants have ordered count too, at a lower rate.
const cargoCover = 0.7
const quayCover = 0.5
// One unsecured line per workplace, shared by all its products. Use only
// settled turnover, never the quoted value of a prospective shipment.
export function turnoverLimit(x: Business) {
  const monthly = branchFacts.turnoverTrend(x) ?? 0
  if (
    !(monthly > 0) ||
    jobFields.stateCode(x) === jobFields.closedState ||
    x.badDebt ||
    branchFacts.losses(x) >= 9 ||
    (x.delinquent ?? 0) >= 3
  )
    return 0
  const months =
    (branchFacts.earningsTrend(x) ?? 0) > 0 && branchFacts.losses(x) < 3 ? 3 : 1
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
) {
  const p = b.plant,
    held = b.enterpriseStock?.quantity
  let cover = 0
  let exporting = false
  let confirmed = false
  for (const i of factoryItems(name)) {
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
  const x = b.businesses?.[name]
  const line = exporting && x && !splitGoods(b, name) ? turnoverLimit(x) : 0
  const limit = cover + line
  if (confirmed || !line || !x) return { limit, available: limit }
  // An inquiry has no due date. Scale only new unsecured advances,
  // leaving existing principal and the quarterly default test unchanged.
  const wageMonths = (x.arrears ?? 0) / Math.max(1e-9, jobFields.payroll(x) ?? 0)
  return {
    limit,
    available:
      cover +
      Math.min(line, (branchFacts.turnoverTrend(x) ?? 0) * 1.5) /
        (1 + wageMonths),
  }
}
// Draw before production against dated invoices and active supply agreements.
// Reassess the remaining gap each month, never add another full runway.
export function fundUntilPayment(b: Base, f: Faction) {
  const port = payments?.get(b),
    p = b.plant
  if (!port || !p || !f.bank || b.blockade || b.unmanned) return
  for (const [i, row] of port) {
    const name = factoryFor(i)
    if (!name) continue
    const x = b.businesses?.[name]
    const state = jobFields.stateCode(x)
    if (
      !x ||
      !x.rate ||
      (state !== jobFields.runningState && state !== jobFields.reducedState) ||
      b.enterpriseStock?.paid?.[i]
    )
      continue
    if (row.waiting ? !turnoverLimit(x) : !row.ordered && !cargoShare(b, i))
      continue
    let cost = 0
    for (const [input, qty] of processRecipe(b, i)) cost += qty * p.price[input]
    const planned = Math.max(p.made[i], row.ordered)
    const periods = Math.max(1, Math.ceil(row.days / 30))
    advanceCargo(b, f, name, x, cost * planned, periods)
  }
}

function cargoLoan(bank: Bank, b: Base, name: string) {
  const index = loanIndex(bank)
  if (index) {
    const id = index.sites.get(b.id)?.firms.get(name)?.cargo
    return id ? bank.book[id - 1] : undefined
  }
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
      return !!findLoan(
        bank,
        b.id,
        (l) => l.base === b.id && l.name === name && loanNumber(l, 'missed') > 0,
      )
    },
  }
}

export function advanceCargo(
  b: Base,
  f: Faction,
  name: string,
  x: Business,
  materials: number,
  periods = 1,
) {
  const bank = f.bank
  if (!bank) return
  const { limit, available } = collateral(b, name, bank.rate)
  if (!(limit > 0) && !x.advanced) return
  const old = cargoLoan(bank, b, name)
  const row = old && loanRow(old)
  let balance = row ? row.columns.balance[row.id] : (old?.balance ?? 0)
  const payroll = jobFields.payroll(x) ?? 0
  if (old && balance > limit) {
    // Recover excess principal only after current and overdue wages.
    const paid = Math.min(
      balance - limit,
      Math.max(
        0,
        x.reserves -
          payroll -
          (x.arrears ?? 0) -
          (x.customerFunds ?? 0),
      ),
    )
    x.reserves -= paid
    balance -= paid
    setLoanBalance(old, balance, row)
    if (paid) audit?.settle(old, paid, false)
    bank.cash += paid
    bank.loans -= paid
  }
  const need =
    periods * (payroll + materials) +
    (x.arrears ?? 0) -
    Math.max(0, x.reserves)
  if (need > 0 && !b.blockade && !(row ? row.columns.missed[row.id] : old?.missed) && jobFields.stateCode(x) !== jobFields.closedState) {
    let emergency = Infinity
    if (bank.crisis) {
      const port = payments?.get(b)
      let confirmed = 0
      for (const i of factoryItems(name)) {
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
      const loan = old && !wasm?.world
        ? extendLine(f, old, amount, bank.rate, undefined, row)
        : draw(f, old, { ...contract(b, bank, name, amount), cargo: true })
      audit?.draw(loan, b, name, amount, payments?.get(b))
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
  const debt = loan ? Math.min(amount - wages, loanBalance(loan)) : 0
  if (loan && debt > 0) {
    setLoanBalance(loan, loanBalance(loan) - debt)
    audit?.settle(loan, debt, false)
    bank!.cash += debt
    bank!.loans -= debt
    x.advanced = loanBalance(loan) > 1e-9 ? loanBalance(loan) : undefined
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
  const paid = Math.min(received, loanBalance(loan), cash.reserves)
  cash.reserves -= paid
  setLoanBalance(loan, loanBalance(loan) - paid)
  if (paid) audit?.settle(loan, paid, false)
  bank.cash += paid
  bank.loans -= paid
  x.advanced = loanBalance(loan) > 1e-9 ? loanBalance(loan) : undefined
  if (cash !== x)
    cash.advanced = Math.max(0, (cash.advanced ?? 0) - paid) || undefined
}

function collectCargo(
  b: Base | undefined,
  x: Business | undefined,
  l: Loan,
  bank: Bank,
  port: Map<number, Payment> | undefined,
  payments?: ReturnType<typeof prepareRepayments>,
) {
  if (!b || !x || b.status === 'abandoned') return false
  // The bank waits for the cargoes of a closed firm.
  if (jobFields.stateCode(x) === jobFields.closedState && !hasCargo(b, factoryItems(l.name))) return false
  let short
  if (payments) short = payments.cargo(l, x, bank)
  else {
    const interest = loanBalance(l) * loanNumber(l, 'rate') * quarter
    const paid = Math.min(Math.max(0, x.reserves), interest)
    x.reserves -= paid
    bank.cash += paid
    short = paid + 1e-9 < interest
  }
  // A lower forecast reduces unused credit. It is not a missed payment.
  // Allow an invoice still covered by goods to settle on arrival.
  setLoanNumber(l, 'missed', short && loanBalance(l) > collateral(b, l.name, bank.rate, port).limit + 1e-9
      ? loanNumber(l, 'missed') + 1
      : 0)
  if (loanNumber(l, 'missed') < 4) return true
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
  const plan = paymentPlan(w)
  const savers: Record<string, Savers> = {}
  const live = wasm?.world
  const repayments = live && prepareRepayments(live, w, active)
  for (const f of active) {
    service(w, f, plan, repayments)
    savers[f.id] = { total: 0, entries: [], funds: [] }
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
  paySubscriptions(w, active, savers)
  // Mergers and write-offs are complete. Mortgages and recovery loans now
  // only append, so each site can consult its own part of the book.
  withLoanIndex(() => financeSites(w, active, savers))
}

function financeSites(w: World, active: Faction[], savers: Record<string, Savers>) {
  const live = wasm?.world
  // Index existing commitments once per quarter instead of scanning every
  // loan for every potential project in each round.
  const accounts = new Map<string, Set<string>>()
  for (const f of active)
    for (const loan of f.bank!.book) {
      let set = accounts.get(loan.base)
      if (!set) accounts.set(loan.base, (set = new Set()))
      set.add(loan.name)
    }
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
    const rows = workplaces(b.businesses)
    const range = workplaceRange(rows)
    for (let i = 0; i < rows.length; i++) {
      if (workplaceStateAt(rows, i, range) === jobFields.closedState) continue
      const x = rows[i].shop
      const row = branchRow(x)
      if (row) {
        profit += branchFacts.earningsTrendAt(row) ?? row.columns.profit[row.id]
        revenue += branchFacts.turnoverTrendAt(row) ?? branchFacts.revenueAt(row) ?? 0
      } else {
        profit += x.earningsTrend ?? x.profit
        revenue += x.turnoverTrend ?? x.revenue ?? 0
      }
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
      for (const sponsor of savers[id].funds) {
        if (sponsor.free < amount * 0.2) continue
        const score =
          yieldRate -
          risk -
          (w.bases[sponsor.site].bodyId === b.bodyId ? 0 : 0.035)
        if (score > 0) bids.push({ project, sponsor, score })
      }
    }
  }
  return bids.sort(
    (a, b) => b.score - a.score || b.sponsor.free - a.sponsor.free,
  )
}
