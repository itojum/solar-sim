import { reviewGroups } from './companyGroups'
import * as branchFacts from './branchFacts'
import { acquireBusinesses, annualReview } from './reorganizationWasm'
import { leavePlot, purchase } from './companyRightsWasm'
import { engine } from '../wasm/engine'
import { closeEnterprises } from './enterpriseWasm'
import { divideCompany } from './companyDivision'
import { closeTrust, observeEmployer, type Trust } from './companyTrust'
import { shareProfit } from './companySharing'
import { valuesOf, type CompanyValues, type Management } from './companyValues'
import { exitOperator } from './operatorCredit'
import { remitBranch, releaseBranch, type FacilityLoan } from './branchFinance'
import { reviewSuccession } from './succession'
import { enter, founder, managementFee, smallestScale, typicalSales } from './entry'
import { captureResults, type Reports } from './companyReports'
import { registerIdentity, type Identity } from './companyNames'
import { liquidateOrbitalShares } from './orbitalAccess'
import { surrender } from './sales'
import { growCompanies, type MonthlySample, type Stake } from './companyGrowth'
import { record, START_DAY } from './core'
import { investable } from './investmentCash'
import { refreshCapacity, splitLot, type Lot, type Workshop } from './plots'
import { marketAccess } from './tradeAccess'
import {
  availableCash,
  cooperativeOwner,
  inheritBranch,
  postCash,
} from './branchCash'
import { foundingUnits, plotsText, tradable } from './plotRecords'
import type { Base, World } from './types'

export type BranchRight = {
  finance?: FacilityLoan
  working?: number
  remitted?: number
  defaulted?: number
  base: string
  name: string
  cost: number
  losses: number
  due?: number
}
export type Company = {
  trust?: Trust
  relief?: number
  values?: CompanyValues
  management?: Management
  parentCompany?: string
  group?: { parent: string; since: number; equity: boolean } | null
  successor?: string
  identity?: Identity
  reports?: Reports
  id: string
  home: string
  country: string
  specialty: string
  founded?: number
  debt?: number
  overdue?: number
  defaulted?: number
  drawn?: number
  interest?: number
  cash: number
  capital: number
  orbitPaid?: number
  orbitReceived?: number
  orbitEstate?: number
  invested: number
  received: number
  fees: number
  score?: number
  reason?: string
  samples?: MonthlySample[]
  stake?: Stake
  lastIncome?: number
  extensions?: number
  minorities?: number
  distributed?: number
  purchases: number
  awards?: number
  fulfilled?: number
  breaches?: number
  closed?: number
  branches: BranchRight[]
  history: { day: number; text: string }[]
}
export function note(w: World, f: Company, b: Base, text: string) {
  f.history.push({ day: w.day, text: b.name + ' ' + text })
  if (f.history.length > 12) f.history.shift()
  record(
    w,
    'development',
    (f.identity?.name ?? f.specialty + '社') + 'が' + b.name + 'で' + text,
    [f.country, b.id],
    b.bodyId,
  )
}
export function allowed(w: World, f: Company, b: Base) {
  const access = marketAccess(w, f.country, b.ownerId)
  return (
    !b.blockade &&
    access !== '全面禁輸' &&
    access !== '経済制裁' &&
    b.status !== 'abandoned' &&
    b.status !== 'evacuating'
  )
}
export function buyPlots(
  w: World,
  f: Company,
  b: Base,
  name: string,
  units: number,
) {
  if (engine?.world) return !!purchase(engine.world, w, b, name, units, f)
  const p = b.plots?.[name],
    x = b.businesses?.[name]
  if (
    !p ||
    !x ||
    !allowed(w, f, b) ||
    f.closed ||
    p.last !== w.day ||
    !p.streak ||
    p.pledged ||
    !tradable(units)
  )
    return false
  const price = (p.book * units) / 10
  if (
    !(price > 0 && f.cash >= price) ||
    (p.lots.find((l) => !l.owner)?.units ?? 0) <= units ||
    !splitLot(p, '', f.id, units)
  )
    return false
  f.cash -= price
  postCash(x, price, cooperativeOwner(p))
  f.invested += price
  f.purchases++
  let branch = f.branches.find((r) => r.base === b.id && r.name === name)
  if (!branch) {
    branch = { base: b.id, name, cost: 0, losses: 0 }
    f.branches.push(branch)
  }
  branch.cost += price
  note(w, f, b, name + 'の' + plotsText(units) + 'を取得')
  return true
}
export function spinOff(w: World, b: Base, name: string, units = 3) {
  if (engine?.world) return purchase(engine.world, w, b, name, units)
  const p = b.plots?.[name],
    x = b.businesses?.[name]
  if (
    !x ||
    !p ||
    p.streak < 12 ||
    p.pledged ||
    !founder(p) ||
    !w.factions[b.ownerId]?.budget
  )
    return
  const capital = p.book * (foundingUnits(units) / 10)
  if (!(
    capital > 0 &&
    investable(x) >= capital &&
    branchFacts.profit(x) * 60 > capital
  ))
    return
  if (
    p.lots.length > 1 &&
    (units > 2 || availableCash(x, p.lots[0], p) < capital)
  )
    return
  const id = 'co' + (w.nextCompany ?? 0)
  const f: Company = {
    id,
    country: b.ownerId,
    home: b.id,
    specialty: name,
    cash: capital,
    capital,
    invested: 0,
    received: 0,
    fees: 0,
    purchases: 0,
    branches: [],
    history: [],
    founded: w.day,
  }
  valuesOf(w.seed, f)
  registerIdentity(w, f)
  if (!buyPlots(w, f, b, name, units)) return
  postCash(x, -capital, cooperativeOwner(p))
  p.track = undefined
  ;(w.companies ??= {})[id] = f
  w.nextCompany = (w.nextCompany ?? 0) + 1
  return f
}
export function withdraw(
  w: World,
  f: Company,
  i: number,
  b: Base,
  p: Workshop,
  l: Lot,
  proceeds: number,
) {
  if (engine?.world) return leavePlot(engine.world, w, f, i, b, p, l, proceeds)
  const r = f.branches[i], x = b.businesses?.[r.name]
  if (x) postCash(x, -proceeds, l)
  const residual = releaseBranch(
    w,
    f.id,
    r,
    exitOperator(w, b, r.name, p, l, proceeds),
  )
  f.cash += residual
  f.received += residual
  inheritBranch(p, l)
  surrender(b, p, f.id)
  splitLot(p, f.id, '', l.units)
  f.branches.splice(i, 1)
  note(w, f, b, r.name + 'から撤退し組合へ返還')
}

function settleBranchesTS(w: World, f: Company) {
  for (let i = f.branches.length - 1; i >= 0; i--) {
    const r = f.branches[i],
      b = w.bases[r.base],
      p = b?.plots?.[r.name],
      x = b?.businesses?.[r.name]
    const l = p?.lots.find((v) => v.owner === f.id)
    if (!l || !p) {
      f.cash += releaseBranch(w, f.id, r, 0)
      f.branches.splice(i, 1)
      continue
    }
    const valid =
      p.last === w.day &&
      x &&
      x.state !== '閉鎖' &&
      allowed(w, f, b) &&
      !w.factions[f.country]?.mergedInto
    if (valid && !l.stopped) {
      const essential = p.item === 0 || p.item === 2 || p.item === 3 || p.item === 28
      observeEmployer(f, l, x, !!(essential && b.plant &&
        b.plant.stock[p.item] < 0.25 * b.plant.target[p.item]))
    }
    r.remitted = 0
    if (valid && (!l.stopped || l.result !== 0 || r.due)) {
      // Only move cash. Profit, corporate tax and sales were already booked locally.
      const due = (r.due ?? 0) + (l.result > 0 ? 0.5 * l.result : l.result)
      const payment =
        due > 0
          ? Math.min(availableCash(x, l, p), due)
          : -Math.min(f.cash + (r.working ?? 0), -due)
      r.due = due - payment
      postCash(x, -payment, l)
      // Service employers already keep a separate operating balance.
      const buffer = l.employer ? 0 : ((x.payroll ?? 0) * l.units) / 10
      const net = remitBranch(r, payment, buffer)
      r.remitted = Math.max(0, Math.min(net, payment))
      f.cash += net
      f.received += net
      f.lastIncome! += net
    }
    if (
      r.defaulted ||
      r.finance?.missed ||
      l.operating?.missed ||
      !valid ||
      l.result <= 0 ||
      (l.employer?.arrears ?? x?.arrears) ||
      f.cash <= 0 ||
      f.overdue ||
      f.defaulted
    )
      r.losses++
    else r.losses = 0
    if (r.defaulted || r.losses >= 12 || !x || p.last !== w.day) {
      const proceeds = valid
        ? Math.min(
            availableCash(x, l, p),
            Math.max(0, r.cost * 0.5 + (r.due ?? 0)),
          )
        : 0
      withdraw(w, f, i, b, p, l, proceeds)
    } else {
      // A solvent parent may restart a stopped line on the next profitable closing.
      if (
        l.stopped &&
        valid &&
        !r.finance?.missed &&
        !l.operating?.missed &&
        !f.defaulted &&
        !f.overdue &&
        branchFacts.profit(x) > 0 &&
        !(l.employer?.arrears ?? x.arrears) &&
        f.cash > 0
      )
        r.losses = 0
      l.stopped = r.losses >= 6
      refreshCapacity(p, x)
    }
  }
}
export function feeRecipient(w: World, f: Company) {
  const h = w.bases[f.home],
    origin = h?.businesses?.[f.specialty]
  const payable =
    origin &&
    h.status !== 'abandoned' &&
    origin.state !== '閉鎖' &&
    allowed(w, f, h)
  return payable ? origin : undefined
}

function settle(w: World, f: Company, sales: number) {
  const h = w.bases[f.home], origin = feeRecipient(w, f)
  const payable = !!origin
  const fee = Math.max(0, Math.min(f.cash, managementFee(f.capital, sales, f.reports?.workers)))
  f.lastIncome = 0
  if (payable) {
    f.cash -= fee
    postCash(origin, fee, cooperativeOwner(h.plots?.[f.specialty]))
    f.fees += fee
    f.lastIncome -= fee
  }
  settleBranchesTS(w, f)
  if (!f.branches.length) liquidateOrbitalShares(w, f)
  else shareProfit(w, f, payable ? fee : 0)
  // Return excess cash to the founding cooperative, not to the treasury.
  // If the creditor disappears the liquidation balance stays on the book.
  if (payable) {
    const amount = Math.max(
      0,
      f.cash - (f.debt ?? 0) - (f.branches.length ? 2 * f.capital : 0),
    )
    postCash(origin, amount, cooperativeOwner(h.plots?.[f.specialty]))
    f.cash -= amount
    f.distributed = (f.distributed ?? 0) + amount
  }
  if (!f.branches.length) {
    f.closed = w.day
    note(w, f, h, '清算')
  }
  return payable ? fee : 0
}
export function closeCompanies(w: World) {
  if (w.companyDay === w.day) return
  w.companyDay = w.day
  const live: Company[] = []
  const counts: Record<string, number> = {}
  if (engine?.world) closeEnterprises(engine.world, w, live, counts)
  else for (const id in w.companies) {
    const f = w.companies[id]
    if (f.closed) continue
    valuesOf(w.seed, f)
    captureResults(w, f)
    const latest = f.reports?.flows.at(-1)
    const fee = settle(w, f, latest?.[0] ?? 0)
    if ((w.day - START_DAY) % 90 === 0) closeTrust(f)
    if (latest) {
      latest[7] = fee
      latest[2] -= fee
    }
    if (!f.closed) {
      live.push(f)
      counts[f.home] = (counts[f.home] ?? 0) + 1
    } else {
      delete f.samples
      delete f.score
    }
  }
  growCompanies(w, live)
  const age = w.day - START_DAY
  if (age % 90 === 0) reviewGroups(w, live, age % 360 === 0)
  if (engine?.world) {
    if (age % 90 === 0) acquireBusinesses(engine.world, w, live)
    if (age % 360 === 0) annualReview(engine.world, w, live, counts)
    return
  }
  if ((w.day - START_DAY) % 90 === 0) reviewSuccession(w, live)
  const annual = (w.day - START_DAY) % 360 === 0
  if (!annual) return
  const occupied = new Set<string>()
  let market = 0
  for (const f of Object.values(w.factions))
    if (!f.mergedInto) market += Math.max(0, f.accounts?.gdp ?? 0)
  const monthly = (market * 30) / 365.2425
  const typical = typicalSales(live, w.day)
  const represented = new Set(
    live.filter((c) => !c.closed).map((c) => c.country),
  )
  for (const id in w.bases) {
    const count = counts[id] ?? 0
    const b = w.bases[id]
    const country = w.factions[b.ownerId]
    const local = ((country?.accounts?.gdp ?? 0) * 30) / 365.2425
    const minimum =
      !represented.has(b.ownerId) && local > 0
        ? Math.min(monthly * 0.002, local * 0.001)
        : Math.min(
            monthly * (count ? 0.006 : 0.003),
            local > 0 ? local * (count ? 0.02 : 0.01) : Infinity,
          )
    const scale = Math.max(typical, smallestScale(monthly, local))
    if (enter(w, b, minimum, scale)) {
      represented.add(b.ownerId)
      occupied.add(id)
    }
  }
  for (const f of live) divideCompany(w, f, counts, occupied)
}
