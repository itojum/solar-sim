import type { Household } from './households'
import type { liveWorld } from '../wasm/live'
import { allowed, withdraw, feeRecipient, type Company } from './companies'
import { releaseBranch } from './branchFinance'
import { cooperativeOwner, postCash } from './branchCash'
import { trustBook } from './companyTrust'
import { refreshCapacity, type Lot, type Workshop } from './plots'
import { corporateRate } from './tax'
import { openReports, type Reports } from './companyReports'
import type { Base, Business, World } from './types'

type Run = ReturnType<typeof liveWorld>['run']
const capacity = 4096

// Rule 53 accumulates in acquisition order, before any branch can exit.
function reportInputs(
  run: Run,
  w: World,
  f: Company,
  report: Reports,
  captured: boolean,
) {
  const interest = f.interest ?? 0
  const latest = report.flows.at(-1)
  const input = [
    captured ? (latest?.[0] ?? 0) : 0,
    0,
    0,
    0,
    captured ? report.workers : 0,
    0,
    corporateRate,
    interest,
    report.interest,
    f.capital,
    f.cash,
  ]
  const sectors: Record<string, { sales: number; operating: number }> =
    Object.create(null)
  if (!captured)
    for (const r of f.branches) {
      const b = w.bases[r.base],
        p = b?.plots?.[r.name],
        x = b?.businesses?.[r.name]
      if (!p || !x || p.last !== w.day) continue
      const l = p.lots.find((q) => q.owner === f.id)
      if (!l) continue
      if (input.length + 12 > capacity) {
        const carry = run(53, input, 9)
        input.length = 11
        for (let i = 0; i < 6; i++) input[i] = carry[i]
      }
      const e = l.employer
      input.push(
        l.sales,
        l.result,
        l.weight ?? l.units,
        l.stopped ? 0 : p.active,
        Number(!!e),
        x.profit,
        e?.workers ?? x.workers ?? 0,
        Number(e?.workers != null),
        Number(r.name === f.specialty),
        Number(r.name === '受託研究' || r.name === '研究所'),
        e?.cost ?? x.cost ?? 0,
        Number(e?.cost != null),
      )
      const s = (sectors[r.name] ??= { sales: 0, operating: 0 })
      s.sales += l.sales
      s.operating += l.result
    }
  return { input, sectors }
}

function saveReport(
  w: World,
  f: Company,
  report: Reports,
  sectors: ReturnType<typeof reportInputs>['sectors'],
  result: Float64Array,
) {
  report.day = w.day
  report.workers = result[4]
  report.specialtySales = result[5]
  report.flows.push([
    result[0],
    result[1],
    result[7],
    result[3],
    sectors,
    result[2],
    result[6],
    0,
  ])
  if (report.flows.length > 12) report.flows.shift()
  report.interest = f.interest ?? 0
}

export function reportCompany(
  run: Run,
  w: World,
  f: Company,
  report: Reports,
  captured: boolean,
) {
  const { input, sectors } = reportInputs(run, w, f, report, captured)
  const result = run(53, input, 9)
  if (!captured) saveReport(w, f, report, sectors, result)
  return result[8]
}

function funds(input: number[], x?: Business) {
  input.push(
    x?.reserves ?? 0,
    x?.payroll ?? 0,
    x?.capacity ?? 0,
    x?.customerFunds ?? 0,
    x?.merchantDue ?? 0,
    x?.advanced ?? 0,
    x?.float ?? 0,
    Number(!!(x?.arrears || x?.wageClaim || x?.subsidy || x?.state === '閉鎖')),
  )
}

// Exit settles other books before the next branch can draw on the parent.
// Include the potential exit as the last row, then restart with updated cash.
export function settleBranches(run: Run, w: World, f: Company) {
  let index = f.branches.length - 1
  while (index >= 0) {
    const { batch, input } = branchInputs(w, f, index, f.lastIncome ?? 0)
    if (!batch.length) {
      f.cash += releaseBranch(w, f.id, f.branches[index], 0)
      f.branches.splice(index--, 1)
      continue
    }
    const out = run(54, input, 7 + 9 * batch.length)
    applyBranches(w, f, index, batch, out)
    index -= batch.length
  }
}

function branchInputs(w: World, f: Company, index: number, income: number) {
  const batch: { b: Base; p: Workshop; l: Lot; x?: Business }[] = []
  const input: number[] = []
  input.push(f.cash, f.received, income, Number(!!(f.overdue || f.defaulted)))
  for (let i = index; i >= 0 && input.length + 38 <= capacity; i--) {
    const r = f.branches[i],
      b = w.bases[r.base],
      p = b?.plots?.[r.name],
      x = b?.businesses?.[r.name]
    const l = p?.lots.find((q) => q.owner === f.id)
    if (!l || !p) break
    const current = !!x && p.last === w.day
    const valid =
      current &&
      x.state !== '閉鎖' &&
      allowed(w, f, b) &&
      !w.factions[f.country]?.mergedInto
    const staff = l.employer ?? x
    const essential =
      p.item === 0 || p.item === 2 || p.item === 3 || p.item === 28
    batch.push({ b, p, l, x })
    input.push(
      Number(current),
      Number(valid),
      Number(!!l.stopped),
      l.result,
      l.units,
      r.due ?? 0,
      r.working ?? 0,
      r.finance?.next ?? 0,
      r.finance?.held ?? 0,
      Number(!!r.defaulted),
      Number(!!(r.finance?.missed || l.operating?.missed)),
      Number(!!(l.employer?.arrears ?? x?.arrears)),
      r.losses,
      r.cost,
      x?.profit ?? 0,
      Number(!!l.employer),
      p.sharedBridge ?? 0,
      Number(!!staff?.arrears),
      staff?.disbursed ?? 0,
      Number(
        !!(
          essential &&
          b.plant &&
          b.plant.stock[p.item] < 0.25 * b.plant.target[p.item]
        ),
      ),
      l.made,
      l.sales,
    )
    funds(input, x)
    funds(input, staff)
    if (r.defaulted || r.losses >= 11 || !current) break
  }
  return { batch, input }
}

function applyBranches(
  w: World,
  f: Company,
  index: number,
  batch: ReturnType<typeof branchInputs>['batch'],
  out: Float64Array,
) {
  f.cash = out[0]
  f.received = out[1]
  f.lastIncome = out[2]
  if (out[3]) {
    const t = trustBook(f)
    t.unpaid += out[4]
    t.paid += out[5]
    t.supplied += out[6]
  }
  let j = 7
  for (const { b, p, x, l } of batch) {
    const r = f.branches[index]
    if (out[j]) {
      postCash(x!, -out[j + 1], l)
      r.due = out[j + 2]
      if (out[j + 3] !== (r.working ?? 0)) r.working = out[j + 3]
      if (r.finance) r.finance.held = out[j + 4]
    }
    r.remitted = out[j + 5]
    r.losses = out[j + 6]
    if (out[j + 7]) withdraw(w, f, index, b, p, l, out[j + 8])
    else {
      l.stopped = r.losses >= 6
      refreshCapacity(p, x)
    }
    index--
    j += 9
  }
}

export function finishCompany(run: Run, f: Company, quarter: boolean) {
  const t = quarter ? trustBook(f) : undefined
  const [amount, score] = run(
    55,
    [
      f.cash,
      f.debt ?? 0,
      f.capital,
      f.branches.length,
      t?.score ?? 50,
      t?.unpaid ?? 0,
      t?.paid ?? 0,
      t?.relief ?? 0,
      t?.supplied ?? 0,
      t?.missed ?? 0,
      t?.fulfilled ?? 0,
    ],
    2,
  )
  if (t) resetTrust(f, score)
  return amount
}

// 12 months × 4 metrics per company. Never split the peer population
// into separate comparison groups merely to fit the Wasm scratch buffer.
export function rateGroup(run: Run, group: Company[]) {
  const limit = Math.floor((capacity - 6) / 48)
  const totals = [0, 0, 0, 0]
  const results: { key: number; largest: number; score: number }[] = []
  const passes = group.length <= limit ? [0] : [1, 2]
  for (const mode of passes) {
    for (let first = 0; first < group.length; first += limit) {
      const end = Math.min(first + limit, group.length)
      const input = [mode, group.length, ...totals]
      for (let i = first; i < end; i++) {
        for (const month of group[i].samples!) input.push(...month)
      }
      const output = run(57, input, mode === 1 ? 4 : 4 + 4 * (end - first))
      if (mode === 1) {
        for (let i = 0; i < 4; i++) totals[i] = output[i]
      } else {
        for (let i = 4; i < output.length; i += 4) {
          results.push({
            key: output[i],
            largest: output[i + 1],
            score: output[i + 2],
          })
        }
      }
    }
  }
  return results
}

function emergencyGroups(b: Base, shop?: Business) {
  if (
    !b.households ||
    b.unmanned ||
    b.status === 'abandoned' ||
    !shop ||
    shop.arrears
  )
    return
  if (b.damage >= 0.25 || b.stock.food < 0.25 * b.reserves.food)
    return b.households.groups
}

function transfer(groups: Household[], payments: Float64Array) {
  for (let i = 0; i < groups.length; i++) {
    const payment = payments[i]
    if (payment < 0) continue
    const g = groups[i]
    g.savings += payment
    g.companyTransfer = (g.companyTransfer ?? 0) + payment
  }
}

function applyAid(f: Company, aid: number, evidence: number) {
  if (aid > 0) trustBook(f).relief += evidence
  f.cash -= aid
  f.lastIncome! -= aid
  f.relief = (f.relief ?? 0) + aid
}

export function emergencyAid(
  run: Run,
  w: World,
  f: Company,
  base: number,
  total: number,
  publicGood: number,
) {
  const input = [base, total, publicGood, 0]
  const recipients: Household[] = []
  let evidence = 0
  function post() {
    if (!recipients.length) return
    const out = run(59, input, 2 + recipients.length)
    transfer(recipients, out.subarray(2))
    input[3] = out[0]
    evidence = out[1]
    input.length = 4
    recipients.length = 0
  }
  for (const r of f.branches) {
    if (!r.remitted) continue
    const b = w.bases[r.base]
    const l = b?.plots?.[r.name]?.lots.find((q) => q.owner === f.id)
    if (!l || l.stopped) continue
    const groups = emergencyGroups(b, l.employer ?? b.businesses?.[r.name])
    if (!groups?.length) continue
    if (input.length + 2 + groups.length > capacity) post()
    input.push(r.remitted, groups.length)
    for (const g of groups) {
      input.push(g.population)
      recipients.push(g)
    }
  }
  post()
  applyAid(f, input[3], evidence)
}

function resetTrust(f: Company, score: number) {
  const t = trustBook(f)
  t.score = score
  t.paid = t.unpaid = t.relief = t.supplied = t.fulfilled = t.missed = 0
}

// Only batch adjacent companies whose settlements cannot affect one another.
// Shared household postings commute with the calculation (population only)
// and are applied in company/branch order. Shared workshop cash and capacity
// must be posted before reading the next owner's ledger.
export function closingBatch(run: Run, w: World, quarter: boolean) {
  const shops = new Set<Business>()
  const input: number[] = []
  let expected = 0
  const pending: {
    f: Company
    origin?: Business
    sectors: ReturnType<typeof reportInputs>['sectors']
    batch: ReturnType<typeof branchInputs>['batch']
    recipients: (Household[] | undefined)[]
  }[] = []
  function flush() {
    if (!pending.length) return
    const out = run(58, input, expected)
    let j = 0
    for (const { f, origin, sectors, batch, recipients } of pending) {
      const n = batch.length
      const report = f.reports!
      saveReport(w, f, report, sectors, out.subarray(j, j + 9))
      const fee = out[j + 8]
      const latest = report.flows.at(-1)!
      latest[7] = fee
      latest[2] -= fee
      const coop =
        origin && cooperativeOwner(w.bases[f.home].plots?.[f.specialty])
      if (origin) {
        postCash(origin, fee, coop)
        f.fees += fee
      }
      j += 9
      applyBranches(w, f, n - 1, batch, out.subarray(j, j + 7 + 9 * n))
      j += 7 + 9 * n
      if (out[j]) {
        for (let i = 0; i < n; i++) {
          const groups = recipients[i]
          if (groups)
            transfer(groups, out.subarray(j + 5 + 4 * i, j + 9 + 4 * i))
        }
        applyAid(f, out[j + 1], out[j + 2])
      }
      if (origin) {
        const amount = out[j + 3]
        postCash(origin, amount, coop)
        f.cash -= amount
        f.distributed = (f.distributed ?? 0) + amount
      }
      if (quarter) resetTrust(f, out[j + 4])
      j += 5 + 4 * n
    }
    expected = pending.length = input.length = 0
    shops.clear()
  }

  function queue(f: Company) {
    const n = f.branches.length
    const size = 26 + 54 * n
    if (!n || size > capacity || f.reports?.day === w.day) return false
    const origin = feeRecipient(w, f)
    if (input.length + size > capacity || (origin && shops.has(origin))) flush()
    for (const r of f.branches) {
      const b = w.bases[r.base],
        x = b?.businesses?.[r.name]
      if (
        !x ||
        r.defaulted ||
        r.losses >= 11 ||
        b.plots?.[r.name]?.last !== w.day
      )
        return false
      if (shops.has(x)) flush()
    }
    const { batch, input: branches } = branchInputs(w, f, n - 1, 0)
    if (batch.length !== n) return false
    const recipients: (Household[] | undefined)[] = []
    let home = origin ? -1 : -2
    for (let i = 0; i < n; i++) {
      const { x, b, l } = batch[n - 1 - i]
      if (x === origin) home = n - 1 - i
      const groups = emergencyGroups(b, l.employer ?? x)
      if (groups && groups.length !== 4) return false
      recipients.push(groups)
    }
    if (origin) shops.add(origin)
    for (const { x } of batch) shops.add(x!)
    const report = openReports(w, f)
    const { sectors, input: lines } = reportInputs(run, w, f, report, false)
    const t = f.trust
    input.push(
      n,
      home,
      f.values!.publicGood,
      f.debt ?? 0,
      t?.score ?? 50,
      t?.unpaid ?? 0,
      t?.paid ?? 0,
      t?.relief ?? 0,
      t?.supplied ?? 0,
      t?.missed ?? 0,
      t?.fulfilled ?? 0,
      ...lines,
      ...branches,
    )
    for (const groups of recipients) {
      if (groups) for (const g of groups) input.push(g.population)
      else input.push(0, 0, 0, 0)
    }
    pending.push({ f, origin, sectors, batch, recipients })
    expected += 21 + 13 * n
    return true
  }
  return { queue, flush }
}
