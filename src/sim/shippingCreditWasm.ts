import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import { merchantLoan, type Bank } from './credit'
import { START_DAY, YEAR } from './core'
import type { Base, Faction, World } from './types'

type Live = ReturnType<typeof liveWorld>
type Loan = Bank['book'][number]
type Debts = NonNullable<World['external']>['debts'][string]

// Port in shippingCredit.zig. Principal and maturity rows are sent separately:
// two books with the same total may have different first payment dates.
export function purchaseInput(
  f: Faction,
  b: Base,
  old: Loan | undefined,
  mode: number,
  amount = 0,
  arrival = 0,
  day = 0,
  legacy = false,
  debts?: Debts,
  match?: (d: Debts[number]) => boolean,
) {
  const bank = f.bank,
    x = b.businesses?.商社,
    credit = b.merchantCredit,
    office = b.office?.last,
    pool = f.budget?.finance
  const rows = [
    bank?.cash ?? 0,
    bank?.deposits ?? 0,
    0,
    bank?.equity ?? 0,
    bank?.loans ?? 0,
    bank?.stress ?? 0,
    +!!(old?.missed || old?.imports?.[0]?.late),
    old?.balance ?? 0,
    old?.merchant ?? 0,
    +(mode !== 1 && !!office),
    office?.sales ?? 0,
    0,
    +!!bank?.crisis,
    +(credit?.owner === b.ownerId),
    credit?.repaid ?? 0,
    bank?.funding ?? 0,
    old?.principal ?? 0,
    pool?.cash ?? 0,
    f.budget?.trend ?? 0,
    +!!pool,
    b.merchants ?? 0,
    x?.reserves ?? 0,
    jobFields.payroll(x) ?? 0,
    x?.arrears ?? 0,
    day,
    +(jobFields.state(x) === '閉鎖'),
    +legacy,
    +(!bank || !!b.blockade),
    old?.imports?.length ?? 0,
    debts?.length ?? 0,
    amount,
    arrival,
    mode,
    START_DAY,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ]
  if (old?.imports) for (const d of old.imports) rows.push(d.due, d.amount)
  if (debts)
    for (const d of debts)
      rows.push(d.due, d.balance, +(d.kind === 'loan'), +!!match?.(d))
  return rows
}

// Ground sales and shipping both retain the full list of import maturities.
// Never substitute an equal principal total for an unchanged repayment book.
export const portWords = 52
export type GroundFunding = {
  opening: number[]
  reservation?: Float64Array
}
export function groundInput(w: World, b: Base) {
  const f = w.factions[b.ownerId]
  const old = f.bank && merchantLoan(f.bank, b.id)
  // Ground eligibility has already excluded legacy and overdue invoices.
  return purchaseInput(f, b, old, 0, 0, 0, w.day)
}
export function currentGroundTerms(w: World, b: Base, opening: number[]) {
  const live = groundInput(w, b)
  return (
    live.length === opening.length && live.every((x, i) => x === opening[i])
  )
}

const cache = new WeakMap<
  Base,
  { live: Live; args: number[]; result: Float64Array }
>()
export function quote(
  live: Live,
  f: Faction,
  b: Base,
  mode: number,
  w?: World,
  legacy = false,
) {
  const old = f.bank && merchantLoan(f.bank, b.id)
  const args = purchaseInput(
    f,
    b,
    old,
    mode,
    0,
    0,
    w?.day,
    legacy,
    w?.external?.debts[b.id],
  )
  const prior = cache.get(b)
  if (
    prior?.live === live &&
    prior.args.length === args.length &&
    prior.args.every((x, i) => args[i] === x)
  )
    return prior.result
  const result = live.ledger(220, args.length, (d) => d.set(args)).slice(46, 50)
  cache.set(b, { live, args, result })
  return result
}

export function reservePurchase(
  live: Live,
  f: Faction,
  b: Base,
  amount: number,
  due?: number,
  confirm?: () => boolean,
  importing?: { w: World; legacy: boolean },
) {
  const old = f.bank && merchantLoan(f.bank, b.id)
  const mode = importing ? 0 : due === undefined ? 1 : 2
  const w = importing?.w
  const input = purchaseInput(
    f,
    b,
    old,
    mode,
    amount,
    due,
    w?.day,
    importing?.legacy,
    w?.external?.debts[b.id],
  )
  const result = live.ledger(221, input.length, (d) => d.set(input))
  return commitPurchase(f, b, old, result, confirm)
}

// Authorize both legs against the same bank. A nested dispatch may reuse the
// entire Wasm ledger, so retain the first posting before running the second.
export function commitPurchase(
  f: Faction,
  b: Base,
  old: Loan | undefined,
  result: Float64Array,
  confirm?: () => boolean,
  shipment = false,
) {
  if (!result[37]) return false
  const d = confirm ? result.slice(0, 52) : result
  const bank = f.bank,
    amount = d[36],
    before = b.merchants ?? 0
  if (amount > 0 && bank) {
    const { cash, loans, funding } = bank,
      pool = f.budget?.finance,
      prior = pool?.cash
    bank.cash = d[38]
    bank.loans = d[39]
    if (d[41] > 0) {
      pool!.cash = d[17]
      bank.funding = d[40]
    }
    if (confirm && !confirm()) {
      Object.assign(bank, { cash, loans, funding })
      if (pool && prior !== undefined) pool.cash = prior
      return false
    }
    const loan: Loan = old ?? {
      name: '港の商社',
      base: b.id,
      principal: d[44],
      balance: d[43],
      rate: bank.rate,
      missed: 0,
      stake: 0,
      age: 0,
      merchant: 0,
    }
    if (!old) bank.book.push(loan)
    loan.balance = d[43]
    loan.principal = d[44]
    loan.merchant = d[45]
    if (d[32] !== 1) {
      const draws = (loan.imports ??= [])
      if (d[50] >= 0) draws[d[50]].amount = d[51]
      else {
        draws.push({ due: d[34], amount: d[51] })
        draws.sort((a, b) => a.due - b.due)
      }
    }
  } else if (confirm && !confirm()) return false
  if (d[35]) b.businesses!.商社.reserves = d[21]
  // A successful counterparty may already have posted the buyer's deposit.
  if (!shipment && d[32] === 0 && (d[35] || amount > 0 || d[20] !== before))
    b.merchants = confirm ? d[20] + ((b.merchants ?? 0) - before) : d[20]
  return true
}

export function collectMerchant(
  live: Live,
  b: Base,
  bank: Bank,
  loan: Loan,
  principal: number,
  interest: number,
  receipt: number,
  day = 0,
  draws?: { borrowed: number; rate: number; day: number }[],
) {
  const imports = loan.imports
  const prior =
    b.merchantCredit?.owner === b.ownerId ? b.merchantCredit.repaid : 0
  const n = imports?.length ?? 0
  const d = live.ledger(224, 17 + n + 3 * (draws?.length ?? 0), (x) => {
    x.set([
      b.merchants ?? 0,
      bank.cash,
      bank.loans,
      loan.merchant!,
      loan.balance,
      loan.missed,
      prior,
      principal,
      interest,
      receipt,
      day,
      YEAR,
      n,
      draws?.length ?? 0,
      0,
      0,
      0,
    ])
    let i = 17
    if (imports) for (const bill of imports) x[i++] = bill.amount
    if (draws)
      for (const lot of draws) {
        x[i++] = lot.borrowed
        x[i++] = lot.rate
        x[i++] = lot.day
      }
  })
  if (!d[16]) return
  b.merchants = d[0]
  bank.cash = d[1]
  bank.loans = d[2]
  loan.merchant = d[3]
  loan.balance = d[4]
  loan.missed = d[5]
  if (d[14]) b.merchantCredit = { owner: b.ownerId, repaid: d[6] }
  if (!loan.balance) loan.imports = undefined
  else if (imports) {
    for (let i = 0; i < imports.length; i++) imports[i].amount = d[17 + i]
    if (d[15]) imports.splice(0, d[15])
  }
}
