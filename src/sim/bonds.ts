import { engine } from '../wasm/engine'
import { workplaces } from './workplaces'
import { baseIndex } from './baseIndex'
import { clamp, record, YEAR } from './core'
import type { Base, Faction, World } from './types'
import type { Budget } from './budget'

// The monthly ledger is in internal Cr. Rates are annual fractions. A single
// auction cohort contains the exact principal subscribed by each investor.
const period = 30 / YEAR
export const term = 1080
type Lot = { due: number; rate: number; claims: Record<string, number> }
// A subscriber can own dozens of monthly issues. Resolve the payment
// address once per issuer, but look up the actual recipient at payment.
type Holder = { key: string; id: string; name: string; slot: number }
type Registry = Map<string, Holder>
const registries = new WeakMap<Faction, Registry>()

function holder(registry: Registry, key: string) {
  let row = registry.get(key)
  if (!row) {
    const slash = key.indexOf('/', 2)
    row = {
      key,
      id: key.slice(2, slash),
      name: key.slice(slash + 1),
      slot: registry.size,
    }
    registry.set(key, row)
  }
  return row
}

// The same groups and businesses bid every month. Reuse only the
// registry address, not a bid, a balance or the recipient of a coupon.
type Addresses = {
  registry: Registry
  site: string
  households: Holder[]
  businesses: Map<string, Holder>
}
const addresses = new WeakMap<Base, Addresses>()
function addressesFor(b: Base, registry: Registry) {
  let current = addresses.get(b)
  if (!current || current.registry !== registry || current.site !== b.id) {
    current = { registry, site: b.id, households: [], businesses: new Map() }
    addresses.set(b, current)
  }
  return current
}

function householdAddress(local: Addresses, i: number) {
  return (local.households[i] ??= holder(local.registry, 'H/' + local.site + '/' + i))
}
function businessAddress(local: Addresses, name: string) {
  let owner = local.businesses.get(name)
  if (!owner) {
    owner = holder(local.registry, 'C/' + local.site + '/' + name)
    local.businesses.set(name, owner)
  }
  return owner
}

// A lot's subscribers and principal are fixed at issue until a haircut.
// Preserve claim order for rounding. Rebuild for a new issuer after a merger.
type Subscribers = {
  registry: Registry
  rows: Holder[]
  amounts: Float64Array
  slots?: Float64Array
}
const subscribers = new WeakMap<Lot['claims'], Subscribers>()
function holders(lot: Lot, registry: Registry) {
  const saved = subscribers.get(lot.claims)
  if (saved?.registry === registry) return saved
  const keys = Object.keys(lot.claims)
  const rows: Holder[] = []
  const amounts = new Float64Array(keys.length)
  for (let i = 0; i < keys.length; i++) {
    rows.push(holder(registry, keys[i]))
    amounts[i] = lot.claims[keys[i]]
  }
  const entries: Subscribers = { registry, rows, amounts }
  subscribers.set(lot.claims, entries)
  return entries
}
type Sector = [number, number, number] // households, enterprises, financial institutions
export type Treasury = {
  lots: Lot[]
  cash: number
  escrow: number
  premium: number
  rate: number
  baseRate: number
  inflation: number
  deflator: number
  incomeRate: number
  scar: number
  policy: string
  receipts: number
  principal: Sector
  purchases: Sector
  coupons: Sector
  redeemed: Sector
  losses: Sector
  maturity: number
  issued: number
  refinanced: number
  missed: number
  shortfall: number
  paid: number
  advance: number
  stimulus: number
}
const vector = (): Sector => [0, 0, 0]
const sector = (key: string) => (key === 'bank' ? 2 : key[0] === 'H' ? 0 : 1)
const sum = (row: Sector) => row[0] + row[1] + row[2]

// Preserve the principal on legacy saves. Do not credit anyone with cash
// when recognizing an existing liability as a fixed-rate instrument.
function opening(last: Budget | undefined, day: number): Lot[] {
  const lots = last?.finance?.lots ?? []
  const debt = last?.debt ?? 0
  if (!debt) return []
  const ledger = last?.finance
  if (
    ledger &&
    Math.abs(sum(ledger.principal) - debt) <= 1e-9 * Math.max(debt, 1)
  )
    return lots
  return [{ due: day + term, rate: 0.024, claims: { bank: debt } }]
}

// Legacy withdrawals and a takeover can change the investor's country.
// Lot ownership follows the site, not the issuer. Claims whose holder no
// longer exists are held in escrow and are never recycled into new bids.
function credit(sites: Map<string, Base>, owner: Holder, amount: number, book: Treasury) {
  const { key, id, name } = owner
  if (key === 'bank') {
    book.cash += amount
    return
  }
  const b = sites.get(id)
  if (b && b.status !== 'abandoned') {
    if (key[0] === 'H') {
      const h = b.households?.groups[Number(name)]
      if (h) {
        h.savings += amount
        return h
      }
    } else {
      const x = b.businesses?.[name]
      if (x && x.state !== '閉鎖') {
        x.reserves += amount
        return
      }
    }
  }
  book.escrow += amount
}

type Claim = {
  owner: Holder
  held: number
  maturing: number
  coupon: number
  bid: number
}
// A budget has one outstanding auction per issuer. Only these temporary
// rows are recycled. Published lots and independently opened auctions
// must keep their own data.
type AuctionDesk = {
  investors: Claim[]
  claims: (Claim | undefined)[]
}
const desks = new WeakMap<Faction, AuctionDesk>()
export function budgetDesk(f: Faction) {
  let desk = desks.get(f)
  if (!desk) desks.set(f, (desk = { investors: [], claims: [] }))
  return desk
}

type Auction = ReturnType<typeof openAuction>
export function openAuction(
  w: World,
  f: Faction,
  homes: Base[],
  trend: number,
  receipts: number,
  unemployment: number,
  war: boolean,
  rate: number,
  desk?: AuctionDesk,
  openingDebt?: OpeningDebt,
) {
  const last = f.budget,
    previous = last?.finance
  const prior = last?.debt ?? 0,
    leverage = prior / Math.max(1, trend)
  const real = f.accounts?.real ?? 0,
    nominal = f.accounts?.gdp ?? 0
  const live = engine?.world
  function terms() {
    if (live)
      return live.run(
        39,
        [
          prior,
          trend,
          real,
          nominal,
          +!!previous,
          previous?.deflator ?? 1,
          previous?.inflation ?? 0,
          previous?.scar ?? 0,
          unemployment,
          last?.balance ?? 0,
          +war,
          last?.stress ?? 0,
        ],
        6,
      )
    const deflator =
      real > 0 && nominal > 0 ? nominal / real : (previous?.deflator ?? 1)
    const inflation = previous
      ? 0.85 * previous.inflation +
        0.15 * clamp((deflator / previous.deflator - 1) / period, 0.12, -0.08)
      : 0.015
    const baseRate = clamp(
      0.014 + 0.42 * inflation - 0.021 * unemployment,
      0.06,
      0.004,
    )
    const scar = (previous?.scar ?? 0) * 0.975
    const premium = clamp(
      0.001 +
        0.006 * leverage ** 2 +
        0.022 * Math.max(0, leverage - 1) +
        Math.min(
          0.03,
          0.15 *
            Math.max(0, -(last?.balance ?? 0) / Math.max(1, trend) - 0.035),
        ) +
        (war ? 0.009 : 0) +
        scar +
        0.003 * (last?.stress ?? 0),
      0.18,
    )
    const confidence = clamp(
      1 -
        3.5 * premium -
        0.38 * Math.max(0, leverage - 1) -
        0.04 * (last?.stress ?? 0),
      1,
    )
    return [deflator, inflation, baseRate, scar, premium, confidence]
  }
  const [deflator, inflation, baseRate, scar, premium, confidence] = terms()
  const book: Treasury = {
    lots: [],
    cash: previous?.cash ?? Math.max(0, trend * 0.95 - prior),
    escrow: NaN,
    rate: baseRate + premium,
    baseRate,
    premium,
    deflator,
    inflation,
    scar,
    incomeRate: rate,
    receipts,
    policy: '平常',
    principal: vector(),
    purchases: vector(),
    coupons: vector(),
    redeemed: vector(),
    losses: vector(),
    maturity: NaN,
    issued: NaN,
    refinanced: NaN,
    missed: NaN,
    shortfall: NaN,
    paid: NaN,
    advance: NaN,
    stimulus: NaN,
  }
  book.escrow = previous?.escrow ?? 0
  // Keep the entire settlement in fractional units from the first issue.
  book.maturity = book.issued = book.refinanced = book.missed = 0
  book.shortfall = book.paid = book.advance = book.stimulus = 0
  let registry = registries.get(f)
  if (!registry) registries.set(f, (registry = new Map()))
  const investors = desk?.investors ?? []
  let count = 0
  // An issuer's registry only grows. A holder's slot is permanent within
  // it, even when a lot matures or a bidder sits out a month. The index
  // is private to this auction. Preserve first-seen order for settlement.
  const claims = desk?.claims ?? new Array<Claim | undefined>(registry.size)
  if (desk) claims.fill(undefined)
  function register(owner: Holder) {
    const a = (investors[count++] ??= {
      owner, held: NaN, maturing: NaN, coupon: NaN, bid: NaN,
    })
    a.owner = owner
    a.held = a.maturing = a.coupon = a.bid = 0
    claims[owner.slot] = a
    return a
  }
  function account(owner: Holder) {
    return claims[owner.slot] ?? register(owner)
  }
  let interest = 0
  if (openingDebt) {
    // Existing claims come first, then the bank and this month's new
    // bidders. Keep the actual recipients and bidding cash live until now.
    const { owners, data, start, order } = openingDebt
    book.lots = openingDebt.remaining
    book.maturity = openingDebt.maturity
    interest = openingDebt.interest
    for (let j = 0; j < owners.length && data[order + j] >= 0; j++) {
      const slot = data[order + j]
      const a = register(owners[slot])
      const at = start + 4 * slot
      a.maturing = data[at + 1]
      a.coupon = data[at + 2]
      a.held = data[at + 3]
    }
  } else for (const lot of opening(last, w.day)) {
    const mature = lot.due <= w.day
    if (!mature) book.lots.push(lot)
    const { rows, amounts } = holders(lot, registry)
    for (let i = 0; i < rows.length; i++) {
      const owner = rows[i]
      const a = claims[owner.slot] ?? register(owner)
      const amount = amounts[i]
      const annual = amount * lot.rate
      a.held += amount
      a.coupon += annual * period
      interest += annual
      if (mature) {
        a.maturing += amount
        book.maturity += amount
      }
    }
  }
  // The financial sector starts with an independent pool of liquid assets.
  // It can only reinvest principal and coupons actually received thereafter.
  const appeal = clamp(0.65 + 14 * book.rate, 1.25, 0.6) * confidence
  const bank = account(holder(registry, 'bank'))
  let bids = 0
  const pending: Claim[] = []
  const rows = [book.rate, confidence, trend, 0]
  const flush = () => {
    if (!live || !pending.length) return
    rows[3] = bids
    const result = live.run(40, rows, pending.length + 1)
    bids = result[0]
    for (let i = 0; i < pending.length; i++) pending[i].bid = result[i + 1]
    pending.length = 0
    rows.length = 4
  }
  function bid(a: Claim, cash: number, kind: number) {
    if (live) {
      if (rows.length + 3 > 4096) flush()
      rows.push(cash, a.held, kind)
      pending.push(a)
      return
    }
    if (kind === 2) a.bid = Math.min(Math.max(0, cash), trend * 0.012 * appeal)
    else if (kind === 0)
      a.bid = Math.min(
        cash,
        Math.max(0, Math.min(cash * 0.035, 0.25 * cash - a.held * 0.75)) *
          appeal,
      )
    else
      a.bid = Math.min(
        cash,
        Math.max(0, Math.min(cash * 0.025, 0.15 * cash - a.held * 0.85)) *
          appeal,
      )
    bids += a.bid
  }
  bid(bank, book.cash, 2)
  for (const b of homes) {
    const local = addressesFor(b, registry)
    const groups = b.households?.groups
    if (groups)
      for (let i = 0; i < groups.length; i++) {
        const cash = groups[i].savings
        if (!(cash > 0)) continue
        bid(account(householdAddress(local, i)), cash, 0)
      }
    for (const { name, shop: x } of workplaces(b.businesses)) {
      if (
        x.state === '閉鎖' ||
        x.state === '休止' ||
        x.profit <= 0 ||
        x.arrears
      )
        continue
      const cash = x.reserves - (x.payroll ?? 0) * 2
      if (!(cash > 0)) continue
      bid(account(businessAddress(local, name)), cash, 1)
    }
  }
  flush()
  investors.length = count
  return { book, investors, interest, confidence, bids }
}

const restructuringThreshold = 12

export function clearAuction(
  w: World,
  f: Faction,
  auction: Auction,
  trend: number,
  revenue: number,
  subsidy: number,
  planned: number,
) {
  const { book, investors, interest, confidence, bids } = auction
  const old = f.budget
  const live = engine?.world
  const payments = live ? new Float64Array(investors.length * 6) : undefined
  let executed: number,
    reserves: number,
    fill = 0,
    rollover = 0,
    coupon = 0,
    repayment = 0
  if (live && payments) {
    const rows = [
      old?.reserves ?? 0,
      revenue,
      interest,
      trend,
      book.maturity,
      subsidy,
      planned,
      confidence,
      bids,
    ]
    const limit = Math.floor((4096 - 8) / 6)
    let first = 0
    do {
      rows.length = 9
      const end = Math.min(investors.length, first + limit)
      for (let i = first; i < end; i++) {
        const a = investors[i]
        rows.push(a.bid, a.maturing, a.coupon, a.held)
      }
      const out = live.run(41, rows, 8 + 6 * (end - first))
      book.refinanced = out[0]
      book.issued = out[1]
      book.shortfall = out[2]
      book.advance = out[3]
      book.paid = out[4]
      executed = out[5]
      reserves = out[6]
      book.missed = out[7]
      payments.set(out.subarray(8), 6 * first)
      first = end
    } while (first < investors.length)
    book.cash -= book.advance
  } else {
    const treasury = (old?.reserves ?? 0) + revenue * period
    const due = interest * period
    // Keep a modest cash buffer independently of gross debt. Never create
    // a financing crisis just because a target reserve was not reached.
    const buffer = Math.min(trend * 0.012, revenue * 0.1)
    const need = book.maturity + due + (subsidy + planned) * period - treasury
    const requested = Math.max(0, need + buffer)
    book.refinanced = Math.min(requested, book.maturity * confidence)
    const borrowed = Math.min(requested - book.refinanced, bids)
    book.issued = borrowed + book.refinanced
    book.shortfall = Math.max(0, need - book.issued)
    rollover = book.maturity ? book.refinanced / book.maturity : 0
    fill = bids ? borrowed / bids : 0
    // The enterprise ledger has already distributed subsidies this month.
    // A shortage here is an explicit treasury overdraft, not a bond sale.
    let cash = treasury + borrowed - subsidy * period
    if (cash < 0) {
      book.advance = -cash
      book.cash += cash
      cash = 0
    }
    book.paid = Math.min(cash, due)
    cash -= book.paid
    const principalDue = book.maturity - book.refinanced
    const repaid = Math.min(principalDue, cash)
    cash -= repaid
    executed = Math.min(planned, cash / period)
    reserves = Math.max(0, cash - executed * period)
    repayment = book.maturity ? repaid / book.maturity : 0
    coupon = due ? book.paid / due : 0
    book.missed = due - book.paid + (principalDue - repaid) + book.advance
  }
  const sites = baseIndex(w).byId
  const sales: Lot = { due: w.day + term, rate: book.rate, claims: {} }
  // Only the twelfth consecutive stressed month can change principal.
  // In normal months households can post it alongside the coupon.
  const householdClaims: {
    group: import('./households').Household
    principal: number
  }[] | undefined = (old?.stress ?? 0) + 1 >= restructuringThreshold ? [] : undefined
  const overdue: Lot = { due: w.day + 30, rate: 0, claims: {} }
  for (let j = 0; j < investors.length; j++) {
    const a = investors[j],
      key = a.owner.key,
      i = sector(key)
    const at = j * 6
    const buy = payments ? payments[at] : a.bid * fill,
      roll = payments ? payments[at + 1] : a.maturing * rollover,
      pay = payments ? payments[at + 2] : a.coupon * coupon,
      redeem = payments ? payments[at + 3] : a.maturing * repayment
    let late: number, principal: number
    if (payments) {
      late = payments[at + 4]
      principal = payments[at + 5]
    } else {
      const arrears =
        Math.max(0, a.coupon - pay) + Math.max(0, a.maturing - roll - redeem)
      late = arrears > 1e-12 * Math.max(1, a.held) ? arrears : 0
      principal = a.held - a.maturing + buy + roll + late
    }
    if (buy || roll) sales.claims[key] = buy + roll
    if (late) overdue.claims[key] = late
    book.principal[i] += principal
    book.purchases[i] += buy + roll
    book.coupons[i] += pay
    book.redeemed[i] += redeem
    const flow = pay + redeem - buy
    if (flow || i === 0) {
      const group = credit(sites, a.owner, flow, book)
      if (group) {
        group.capitalIncome = (group.capitalIncome ?? 0) + pay
        if (householdClaims) householdClaims.push({ group, principal })
        else group.bonds = (group.bonds ?? 0) + principal
      }
    }
  }
  if (book.advance) {
    overdue.claims.bank = (overdue.claims.bank ?? 0) + book.advance
    book.principal[2] += book.advance
  }

  if (book.issued > 0) book.lots.push(sales)
  if (Object.keys(overdue.claims).length) book.lots.push(overdue)
  let debt = sum(book.principal)
  const spending = executed + subsidy + interest
  const failed = book.missed > 1e-10 * Math.max(1, trend)
  const stressed = failed || (debt > 2.5 * trend && spending > revenue)
  let stress = stressed ? (old?.stress ?? 0) + 1 : 0
  const location = w.bases[f.capitalId]?.bodyId
  if (stress === 1 && failed)
    record(
      w,
      'crisis',
      f.name + 'で国債の引受不足が発生し、政府の支払いが延滞',
      [f.id],
      location,
    )
  let writeOff = 0,
    keep = 1
  if (stress >= restructuringThreshold && debt > 0) {
    const target = Math.min(debt * 0.7, trend * 1.2)
    writeOff = debt - target
    keep = target / debt
    for (const lot of book.lots) {
      subscribers.delete(lot.claims)
      for (const key in lot.claims) lot.claims[key] *= keep
    }
    for (let i = 0; i < 3; i++) {
      book.losses[i] = book.principal[i] * (1 - keep)
      book.principal[i] *= keep
    }
    debt = target
    if (!debt) book.lots = []
    book.scar = 0.035
    stress = 0
    record(
      w,
      'crisis',
      f.name +
        'が債務を再編し、元本を' +
        Math.round(writeOff * (w.usdPerCr ?? 1)).toLocaleString('ja-JP') +
        ' Cr 減免',
      [f.id],
      location,
    )
  }
  if (householdClaims)
    for (const { group, principal } of householdClaims)
      group.bonds = (group.bonds ?? 0) + principal * keep
  return { debt, reserves, spending, executed, stress, writeOff }
}

// When states unite, preserve both maturity schedules and individual claims.
export function mergeTreasuries(
  a: Budget,
  b: Budget,
  day: number,
): Treasury | undefined {
  const x = a.finance,
    y = b.finance
  if (!x && !y) return
  const basis = x ?? y!
  const out = { ...basis, lots: [...opening(a, day), ...opening(b, day)] }
  if (x && y) {
    const weight = a.trend / Math.max(1e-12, a.trend + b.trend)
    for (const k of [
      'premium',
      'baseRate',
      'rate',
      'inflation',
      'deflator',
      'incomeRate',
    ] as const)
      out[k] = weight * x[k] + (1 - weight) * y[k]
    for (const k of [
      'cash',
      'escrow',
      'receipts',
      'maturity',
      'issued',
      'refinanced',
      'missed',
      'shortfall',
      'paid',
      'advance',
      'stimulus',
    ] as const)
      out[k] = x[k] + y[k]
    for (const k of ['coupons', 'redeemed', 'purchases', 'losses'] as const)
      out[k] = [x[k][0] + y[k][0], x[k][1] + y[k][1], x[k][2] + y[k][2]]
    out.scar = Math.max(x.scar, y.scar)
  }
  out.principal = vector()
  for (const lot of out.lots)
    for (const key in lot.claims) out.principal[sector(key)] += lot.claims[key]
  return out
}

// Preserve the registry across closings, but use a dense local index in
// this month's ledger. Issue order and the order of bids are independent.
export function fiscalIssue(w: World, f: Faction, homes: Base[]) {
  let registry = registries.get(f)
  if (!registry) registries.set(f, (registry = new Map()))
  const positions: number[] = []
  const owners: Holder[] = []
  const remaining: Lot[] = []
  const lots: { rate: number; mature: boolean; entries: Subscribers }[] = []
  const requests: number[] = []
  let words = 0
  function add(owner: Holder) {
    const prior = positions[owner.slot]
    if (prior !== undefined) return prior
    positions[owner.slot] = owners.length
    return owners.push(owner) - 1
  }
  for (const lot of opening(f.budget, w.day)) {
    const mature = lot.due <= w.day
    if (!mature) remaining.push(lot)
    const entries = holders(lot, registry)
    lots.push({ rate: lot.rate, mature, entries })
    words += 3 + 2 * entries.rows.length
    for (const owner of entries.rows) add(owner)
  }
  requests.push(add(holder(registry, 'bank')), 0)
  for (const b of homes) {
    const local = addressesFor(b, registry)
    const groups = b.households?.groups
    if (groups)
      for (let i = 0; i < groups.length; i++) {
        const cash = groups[i].savings
        if (cash > 0)
          requests.push(add(householdAddress(local, i)), cash)
      }
    for (const { name, shop: x } of workplaces(b.businesses)) {
      if (
        x.state === '閉鎖' ||
        x.state === '休止' ||
        x.profit <= 0 ||
        x.arrears
      )
        continue
      const cash = x.reserves - (x.payroll ?? 0) * 2
      if (cash > 0)
        requests.push(add(businessAddress(local, name)), cash)
    }
  }
  return { owners, positions, remaining, lots, requests, words }
}

type Issue = ReturnType<typeof fiscalIssue>

type OpeningDebt = {
  owners: Holder[]
  remaining: Lot[]
  data: Float64Array
  start: number
  order: number
  maturity: number
  interest: number
}

// A registry's slots correspond to Map insertion order. Pack each fixed
// cohort once and let Zig resolve every investor's first appearance in the
// outstanding lots. Bidders without outstanding claims still come last.
const addressesBySlot = new WeakMap<Registry, Holder[]>()
export function prepareDebt(w: World, f: Faction) {
  const lots = opening(f.budget, w.day)
  if (!lots.length) return
  let registry = registries.get(f)
  if (!registry) registries.set(f, (registry = new Map()))
  const entries: Subscribers[] = []
  const remaining: Lot[] = []
  let words = 0
  for (const lot of lots) {
    if (lot.due > w.day) remaining.push(lot)
    const book = holders(lot, registry)
    if (!book.slots) {
      const pairs = (book.slots = new Float64Array(book.rows.length * 2))
      for (let i = 0; i < book.rows.length; i++) {
        pairs[2 * i] = book.rows[i].slot
        pairs[2 * i + 1] = book.amounts[i]
      }
    }
    entries.push(book)
    words += 3 + book.slots.length
  }
  let slots = addressesBySlot.get(registry)
  if (!slots || slots.length !== registry.size)
    addressesBySlot.set(registry, (slots = Array.from(registry.values())))
  const owners = slots
  if (!owners.length) return
  const count = owners.length
  let data: Float64Array
  let start = 0
  function write(raw: Float64Array, offset: number) {
    data = raw
    start = offset
    let k = start + 5 * count
    for (let j = 0; j < entries.length; j++) {
      const book = entries[j]
      data[k++] = lots[j].rate
      data[k++] = +(lots[j].due <= w.day)
      data[k++] = book.rows.length
      data.set(book.slots!, k)
      k += book.slots!.length
    }
  }
  function read(interest: number, maturity: number): OpeningDebt | undefined {
    // A haircut invalidates subscribers. A merger can replace the issuer,
    // preserve the amounts and still require different payment addresses.
    const current = opening(f.budget, w.day)
    if (current.length !== entries.length || registry !== registries.get(f)) return
    let k = start + 5 * count
    for (let i = 0; i < current.length; i++) {
      const lot = current[i]
      if (lot !== lots[i] || lot.rate !== data[k] || +(lot.due <= w.day) !== data[k + 1] ||
          subscribers.get(lot.claims) !== entries[i]) return
      k += 3 + entries[i].slots!.length
    }
    return { owners, remaining, data, start, order: start + 4 * count, interest, maturity }
  }
  return { words, count, write, read }
}

export function enterClaims(issue: Issue, d: Float64Array, k: number) {
  for (const owner of issue.owners) d[k++] = sector(owner.key)
  d.set(issue.requests, k)
  return k + issue.requests.length
}

export function enterLots(issue: Issue, d: Float64Array, k: number) {
  for (const { rate, mature, entries } of issue.lots) {
    d[k++] = rate
    d[k++] = Number(mature)
    d[k++] = entries.rows.length
    for (let i = 0; i < entries.rows.length; i++) {
      d[k++] = issue.positions[entries.rows[i].slot]
      d[k++] = entries.amounts[i]
    }
  }
  return k
}

export function postIssue(
  w: World,
  f: Faction,
  issue: Issue,
  book: Treasury,
  data: Float64Array,
  k: number,
  failed: boolean,
  writeOff: number,
  keep: number,
  debt: number,
) {
  const sites = baseIndex(w).byId
  const sales: Lot = { due: w.day + term, rate: book.rate, claims: {} }
  const overdue: Lot = { due: w.day + 30, rate: 0, claims: {} }
  for (const owner of issue.owners) {
    const key = owner.key
    const purchase = data[k],
      flow = data[k + 1],
      coupon = data[k + 2],
      late = data[k + 4],
      principal = data[k + 5]
    if (purchase) sales.claims[key] = purchase
    if (late) overdue.claims[key] = late
    // Bank cash has already funded pensions in the ledger. Other accounts
    // can receive coupons from several issuers, in national settlement order.
    if (key !== 'bank' && (flow || key[0] === 'H')) {
      const h = credit(sites, owner, flow, book)
      if (h) {
        h.capitalIncome = (h.capitalIncome ?? 0) + coupon
        h.bonds = (h.bonds ?? 0) + principal * keep
      }
    }
    k += 6
  }
  if (book.advance)
    overdue.claims.bank = (overdue.claims.bank ?? 0) + book.advance
  if (book.issued > 0) book.lots.push(sales)
  if (Object.keys(overdue.claims).length) book.lots.push(overdue)
  const location = w.bases[f.capitalId]?.bodyId
  if (failed)
    record(
      w,
      'crisis',
      f.name + 'で国債の引受不足が発生し、政府の支払いが延滞',
      [f.id],
      location,
    )
  if (writeOff) {
    for (const lot of book.lots) {
      subscribers.delete(lot.claims)
      for (const key in lot.claims) lot.claims[key] *= keep
    }
    if (!debt) book.lots = []
    record(
      w,
      'crisis',
      f.name +
        'が債務を再編し、元本を' +
        Math.round(writeOff * (w.usdPerCr ?? 1)).toLocaleString('ja-JP') +
        ' Cr 減免',
      [f.id],
      location,
    )
  }
}
