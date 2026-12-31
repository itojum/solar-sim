import * as jobFields from './workplaceColumns'
import { allowed, note, type Company, type BranchRight } from './companies'
import { companyBudget } from './companyCapital'
import { registerIdentity } from './companyNames'
import { valuesOf } from './companyValues'
import { managementFee } from './entry'
import { shareOf } from './plots'
import type { World, Base } from './types'

export function headquartersLimit(b: Base) {
  return b.population >= 10_000_000 ? 4 : b.population >= 1_000_000 ? 3 : 2
}

// Transfer a whole operating unit after settlement. No new capacity, sales,
// deposits or hires are booked. Non-transferable claims veto the transaction.
export function divideCompany(
  w: World,
  f: Company,
  counts: Record<string, number>,
  occupied: Set<string>,
) {
  const report = f.reports,
    last = report?.flows.at(-1)
  if (
    f.closed ||
    f.branches.length < 2 ||
    !report ||
    report.day !== w.day ||
    report.workers <= 100_000 ||
    !last ||
    !(last[2] > 0 && last[7]) ||
    f.debt ||
    f.stake ||
    w.day - (f.founded ?? w.day) < 5 * 360 ||
    Object.values(w.priority ?? {}).some((c) => c.company === f.id)
  )
    return
  const budget = companyBudget(f)
  if (!(budget > 0)) return
  let best = 0,
    choice: BranchRight | undefined
  for (const r of f.branches) {
    if (
      (r.base === f.home && r.name === f.specialty) ||
      occupied.has(r.base) ||
      r.finance ||
      r.defaulted ||
      r.due ||
      !(r.cost > 0 && r.cost <= f.invested) ||
      r.cost / 2 > budget
    )
      continue
    const b = w.bases[r.base]
    if (
      !b ||
      b.ownerId !== f.country ||
      !allowed(w, f, b) ||
      (counts[b.id] ?? 0) >= headquartersLimit(b)
    )
      continue
    const p = b.plots?.[r.name],
      x = b.businesses?.[r.name]
    const lot = p?.lots.find((l) => l.owner === f.id)
    const account = p?.accounts?.[f.id]
    if (
      !p ||
      p.last !== w.day ||
      p.streak < 24 ||
      p.pledged ||
      p.sharedBridge ||
      !lot ||
      lot.operating ||
      lot.stopped ||
      !(lot.sales > 0 && lot.result > 0) ||
      !x ||
      jobFields.state(x) === '閉鎖' ||
      x.arrears ||
      lot.employer?.arrears ||
      x.customerFunds ||
      x.advanced ||
      x.merchantDue ||
      x.subsidy ||
      account?.afloat ||
      account?.arrived
    )
      continue
    const workers = jobFields.workers(lot.employer) ?? (jobFields.workers(x) ?? 0) * shareOf(p, lot)
    if (!(workers > 0 && workers < report.workers && lot.sales < last[0]))
      continue
    const fee = managementFee(1.5 * r.cost, lot.sales, workers)
    if ((lot.result - fee) * 60 <= 1.5 * r.cost) continue
    const saving =
      last[7] -
      fee -
      managementFee(f.capital, last[0] - lot.sales, report.workers - workers)
    if (saving > best) {
      best = saving
      choice = r
    }
  }
  if (!choice) return
  return splitCompany(w, f, counts, occupied, choice)
}
export function splitCompany(
  w: World,
  f: Company,
  counts: Record<string, number>,
  occupied: Set<string>,
  r: BranchRight,
  plan?: { capital: number; cash: number; remaining: number; invested: number },
) {
  const b = w.bases[r.base],
    p = b.plots![r.name]
  const id = 'co' + (w.nextCompany ?? 0)
  const child: Company = {
    id,
    parentCompany: f.id,
    home: b.id,
    specialty: r.name,
    country: f.country,
    founded: w.day,
    capital: plan?.capital ?? 1.5 * r.cost,
    cash: plan?.cash ?? r.cost / 2,
    invested: r.cost,
    branches: [r],
    history: [],
    received: 0,
    fees: 0,
    purchases: 0,
  }
  valuesOf(w.seed, child)
  registerIdentity(w, child)
  f.branches.splice(f.branches.indexOf(r), 1)
  f.cash = plan?.remaining ?? f.cash - child.cash
  f.invested = plan?.invested ?? f.invested - child.invested
  p.lots.find((l) => l.owner === f.id)!.owner = id
  if (p.accounts?.[f.id]) {
    p.accounts[id] = p.accounts[f.id]
    delete p.accounts[f.id]
  }
  ;(w.companies ??= {})[id] = child
  w.nextCompany = (w.nextCompany ?? 0) + 1
  counts[b.id] = (counts[b.id] ?? 0) + 1
  occupied.add(b.id)
  note(w, f, b, r.name + 'を' + child.identity!.name + 'として分社')
  note(w, child, b, (f.identity?.name ?? f.id) + 'から独立')
  return child
}
