import type { liveWorld } from '../wasm/live'
import { allowed, withdraw, type Company } from './companies'
import { releaseBranch } from './branchFinance'
import { postCash } from './branchCash'
import { trustBook } from './companyTrust'
import { refreshCapacity, type Lot, type Workshop } from './plots'
import { corporateRate } from './tax'
import type { MonthlySample } from './companyGrowth'
import type { Reports } from './companyReports'
import type { Base, Business, World } from './types'

type Run = ReturnType<typeof liveWorld>['run']
const capacity = 4096

// Rule 53 accumulates in acquisition order, before any branch can exit.
export function reportCompany(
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
  const result = run(53, input, 9)
  if (!captured) {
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
    report.interest = interest
  }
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
  const batch: { b: Base; p: Workshop; l: Lot; x?: Business }[] = []
  const input: number[] = []
  let index = f.branches.length - 1
  while (index >= 0) {
    batch.length = input.length = 0
    input.push(
      f.cash,
      f.received,
      f.lastIncome ?? 0,
      Number(!!(f.overdue || f.defaulted)),
    )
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
    if (!batch.length) {
      f.cash += releaseBranch(w, f.id, f.branches[index], 0)
      f.branches.splice(index--, 1)
      continue
    }
    const out = run(54, input, 7 + 9 * batch.length)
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
  if (t) {
    t.score = score
    t.paid = t.unpaid = t.relief = t.supplied = t.fulfilled = t.missed = 0
  }
  return amount
}

export function sampleCompany(run: Run, w: World, f: Company) {
  const input = [
    0,
    0,
    0,
    0,
    0,
    f.cash,
    f.debt ?? 0,
    f.capital,
    f.lastIncome ?? 0,
  ]
  for (const r of f.branches) {
    if (r.name !== f.specialty) continue
    if (input.length + 6 > capacity) {
      const carry = run(56, input, 10)
      input.length = 9
      for (let i = 0; i < 5; i++) input[i] = carry[i]
    }
    const b = w.bases[r.base],
      p = b?.plots?.[r.name],
      x = b?.businesses?.[r.name]
    const l = p?.lots.find((v) => v.owner === f.id)
    if (!p || !l || !x || l.stopped || !b.plant || !allowed(w, f, b)) {
      input.push(0, 0, 0, 0, 0, 0)
      continue
    }
    input.push(l.result, l.sales, Number(!(l.employer?.arrears ?? x.arrears)))
    if (p.item < 0) {
      const m = b.serviceMarket?.[r.name as keyof typeof b.serviceMarket]
      input.push(m?.served ?? 0, m?.orders ?? 0, 1)
    } else input.push(b.plant.made[p.item], b.plant.plan?.[p.item] ?? 0, 0)
  }
  const out = run(56, input, 10)
  const sample: MonthlySample = [out[5], out[6], out[7], out[8]]
  return { sample, dividend: out[9] }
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
